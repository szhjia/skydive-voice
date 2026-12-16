#!/usr/bin/env python3
"""Skydive Voice arm64 release stages. The default command is read-only."""
import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import runpy
import subprocess
import sys
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[4]
REPO = 'szhjia/skydive-voice'
APP = 'Skydive Voice.app'
IDENTIFIER = 'com.szhjia.skydive-voice'
PYTHON = '/usr/bin/python3'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, capture=False, cwd=ROOT):
    result = subprocess.run(args, cwd=cwd, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None


def read(*args):
    return run(*args, capture=True)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def version():
    desktop = ROOT / 'src/desktop'
    value = json.loads((ROOT / 'package.json').read_text())['version']
    require(re.fullmatch(r'\d+\.\d+\.\d+', value), 'Expected a stable x.y.z version')
    config = json.loads((desktop / 'tauri.conf.json').read_text())
    require(config['version'] == value and config['identifier'] == IDENTIFIER,
            'Check the Tauri version and identifier')
    for name in ('Cargo.toml', 'Cargo.lock'):
        entries = re.findall(r'^name = "skydive-voice"\nversion = "([^"]+)"',
                             (desktop / name).read_text(), re.M)
        require(entries == [value], f'Check {name} version')
    return value


def local_setting(name):
    value = os.environ.get(name)
    if value:
        return value
    path = ROOT / '.env.skydive-release'
    if not path.is_file():
        return ''
    require(not path.is_symlink(), 'Refusing a linked release configuration')
    settings = {}
    for line in path.read_text().splitlines():
        key, sep, value = line.partition('=')
        require(sep and key in ('SKYDIVE_TEAM_ID', 'NOTARY_KEYCHAIN_PROFILE')
                and key not in settings and value, 'Invalid local release configuration')
        settings[key] = value
    return settings.get(name, '')


def team_id():
    team = local_setting('SKYDIVE_TEAM_ID')
    require(re.fullmatch(r'[A-Z0-9]{10}', team), 'Set SKYDIVE_TEAM_ID to the expected Apple team')
    return team


def profile():
    name = local_setting('NOTARY_KEYCHAIN_PROFILE')
    require(name and name.isprintable() and not name.startswith('-'),
            'Set NOTARY_KEYCHAIN_PROFILE to a saved notarytool profile name')
    return name


def signing_identity():
    team = team_id()
    output = read('security', 'find-identity', '-v', '-p', 'codesigning')
    matches = re.findall(r'\b([A-Fa-f0-9]{40}) "Developer ID Application: .*? \('
                         + team + r'\)"', output)
    selected = os.environ.get('SKYDIVE_SIGN_IDENTITY')
    if selected:
        matches = [m for m in matches if m == selected]
    require(len(matches) == 1, 'Select one valid team certificate via SKYDIVE_SIGN_IDENTITY')
    return matches[0]


def inspect_app(app, ver, stapled=True, smoke=False):
    require(app.is_dir() and not app.is_symlink(), 'Expected an application directory')
    run('codesign', '--verify', '--strict', '--deep', app)
    info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
    require(info['CFBundleIdentifier'] == IDENTIFIER and
            info['CFBundleShortVersionString'] == info['CFBundleVersion'] == ver,
            'Bundle ID or version mismatch')
    details = subprocess.run(['codesign', '-dv', '--verbose=3', app], check=True,
                             capture_output=True, text=True).stderr
    for field in ('TeamIdentifier=' + team_id(), 'Authority=Developer ID Application:',
                  'Timestamp=', '(runtime)', 'Identifier=' + IDENTIFIER):
        require(field in details, 'Missing signing attribute ' + field)
    require(read('lipo', '-archs', app / 'Contents/MacOS/skydive-voice') == 'arm64',
            'Expected Apple Silicon')
    resources = app / 'Contents/Resources/voice'
    files = runpy.run_path(str(ROOT / 'scripts/prepare-desktop.py'))['FILES']
    require({p.name for p in resources.iterdir()} == set(files), 'Unexpected app resources')
    for name, path in files.items():
        item = resources / name
        require(not item.is_symlink() and digest(item) == digest(path), 'Resource mismatch ' + name)
    require(os.access(resources / 'skydive-voice', os.X_OK), 'CLI is not executable')
    if stapled:
        run('xcrun', 'stapler', 'validate', app)
        assessment = subprocess.run(['spctl', '--assess', '--type', 'execute', '-vv', app],
                                    check=True, text=True, capture_output=True)
        require('source=Notarized Developer ID' in assessment.stderr + assessment.stdout,
                'Gatekeeper did not confirm notarization')
    if smoke:
        sys.path.insert(0, str(ROOT / 'tests'))
        from integration.test_desktop import DesktopLifecycleTests
        DesktopLifecycleTests().check_runtime(resources)
    found = re.search(r'^CDHash=([a-f0-9]+)$', details, re.M)
    require(found, 'Missing code directory hash')
    return found.group(1)


def extract(archive, directory):
    run('ditto', '-x', '-k', archive, directory)
    require({p.name for p in directory.iterdir()} == {APP}, 'Unexpected archive layout')
    return directory / APP


def pack(app, archive):
    archive.parent.mkdir(parents=True, exist_ok=True)
    require(not archive.exists(), 'Archive already exists ' + str(archive))
    run('ditto', '-c', '-k', '--keepParent', '--sequesterRsrc', app, archive)


def check_pair(archive):
    checksum = archive.with_suffix('.zip.sha256')
    require(checksum.read_text() == digest(archive) + '  ' + archive.name + '\n',
            'Release checksum mismatch')


def verify_archive(archive, ver):
    check_pair(archive)
    with tempfile.TemporaryDirectory() as tmp:
        app = extract(archive, Path(tmp))
        cdhash = inspect_app(app, ver, smoke=True)
    print('Verified signed and stapled ZIP, Gatekeeper, resources and mock CLI',
          archive, digest(archive), cdhash)
    return cdhash


def notary(action, target, *options):
    return json.loads(read('xcrun', 'notarytool', action, target, '--keychain-profile',
                           profile(), '--output-format', 'json', *options))


def validate_log(log, job, sha, cdhash):
    require(log['jobId'] == job and log['status'] == 'Accepted' and log['sha256'] == sha,
            'Apple log does not match this accepted submission and archive')
    require(any(item['cdhash'] == cdhash and item['arch'] == 'arm64'
                for item in log['ticketContents']), 'Apple ticket does not cover this executable')


class Release:
    def __init__(self):
        self.ver = version()
        self.tag = 'v' + self.ver
        self.commit = read('git', 'rev-parse', 'HEAD')
        self.state = ROOT / 'dist/releases' / self.tag / self.commit
        name = f'Skydive-Voice-{self.ver}-macos-arm64.zip'
        self.input = self.state / 'submitted' / name
        self.output = self.state / name
        self.public = self.state / 'public' / name
        self.receipt = self.state / 'submission.json'

    def clean(self):
        require(read('git', 'rev-parse', '--show-toplevel') == str(ROOT), 'Wrong project root')
        require(not read('git', 'status', '--porcelain', '--untracked-files=all') and
                read('git', 'rev-parse', 'HEAD') == self.commit, 'Dirty or changed checkout')
        for options in ([], ['--push']):
            urls = read('git', 'remote', 'get-url', *options, '--all', 'origin').splitlines()
            require(len(urls) == 1 and urls[0].removesuffix('.git') in
                    ('git@github.com:' + REPO, 'https://github.com/' + REPO), 'Wrong origin')

    def inspect(self):
        print(self.tag, self.commit, read('git', 'status', '--short', '--branch'))
        print('Release directory', self.state)
        print('Signed ZIP', self.input.is_file(), 'Receipt', self.receipt.is_file(),
              'Final ZIP', self.output.is_file(), 'Downloaded ZIP', self.public.is_file())
        if self.receipt.is_file():
            job = json.loads(self.receipt.read_text()).get('id')
            print('Submission', job or 'unconfirmed, reconcile before retrying')
        else:
            for folder in (self.state.parent, ROOT / 'dist' / ('notary-' + self.tag)):
                for path in folder.glob('**/submission.json'):
                    print('Check prior submission before uploading', path)

    def build(self):
        self.clean()
        require(not self.input.exists() and not self.receipt.exists() and not self.output.exists(),
                'Resume existing release')
        identity = signing_identity()
        run(PYTHON, '-B', 'scripts/build-desktop.py', '--sign', identity)
        self.clean()
        app = ROOT / '.build/target/release/bundle/macos' / APP
        inspect_app(app, self.ver, stapled=False, smoke=True)
        pack(app, self.input)
        print('Signed', self.input, digest(self.input))

    def submit(self):
        self.clean()
        require(not self.receipt.exists(), 'Submission recorded. Use finish or reconcile the receipt.')
        name = profile()
        sha = digest(self.input)
        with tempfile.TemporaryDirectory() as tmp:
            cdhash = inspect_app(extract(self.input, Path(tmp)), self.ver, stapled=False, smoke=True)
        receipt = dict(sha256=sha, cdhash=cdhash, commit=self.commit, profile=name)
        # Claim the upload before contacting Apple. A timeout is not a failed submission.
        with self.receipt.open('x') as stream:
            json.dump(receipt, stream)
        result = notary('submit', self.input, '--no-wait')
        job = str(uuid.UUID(result['id']))
        print('Submission ID', job, flush=True)
        receipt['id'] = job
        temp = self.receipt.with_suffix('.tmp')
        temp.write_text(json.dumps(receipt))
        temp.replace(self.receipt)

    def finish(self):
        self.clean()
        receipt = json.loads(self.receipt.read_text())
        require('id' in receipt, 'Uncertain submission. Reconcile with notarytool history first.')
        require(receipt['commit'] == self.commit and receipt['profile'] == profile() and
                receipt['sha256'] == digest(self.input), 'Submission context changed')
        job = str(uuid.UUID(receipt['id']))
        result = notary('wait', job, '--timeout', '10m')
        require(result['id'] == job and result['status'] == 'Accepted',
                f"Apple reported {result.get('status')} for {job}. Inspect the notary log.")
        log = json.loads(read('xcrun', 'notarytool', 'log', job, '--keychain-profile', profile()))
        (self.state / 'apple-log.json').write_text(json.dumps(log, indent=2))
        validate_log(log, job, receipt['sha256'], receipt['cdhash'])
        if not self.output.exists():
            with tempfile.TemporaryDirectory(dir=self.state) as tmp:
                app = extract(self.input, Path(tmp))
                run('xcrun', 'stapler', 'staple', app)
                require(inspect_app(app, self.ver) == receipt['cdhash'], 'CDHash changed')
                packed = Path(tmp) / self.output.name
                pack(app, packed)
                packed.rename(self.output)
        checksum = self.output.with_suffix('.zip.sha256')
        if not checksum.exists():
            checksum.write_text(digest(self.output) + '  ' + self.output.name + '\n')
        self.verify()

    def verify(self):
        self.clean()
        receipt = json.loads(self.receipt.read_text())
        require(self.commit == receipt['commit'] and digest(self.input) == receipt['sha256'],
                'Release input or commit changed')
        validate_log(json.loads((self.state / 'apple-log.json').read_text()),
                     receipt['id'], receipt['sha256'], receipt['cdhash'])
        require(verify_archive(self.output, self.ver) == receipt['cdhash'], 'Release executable changed')

    def download(self):
        self.clean()
        ref = 'refs/tags/' + self.tag
        refs = {key: sha for sha, key in (line.split() for line in
                read('git', 'ls-remote', 'origin', ref, ref + '^{}').splitlines())}
        require(refs.get(ref + '^{}', refs.get(ref)) == self.commit,
                'Remote release tag does not match HEAD')
        release = json.loads(read('gh', 'api', f'repos/{REPO}/releases/tags/{self.tag}'))
        require(not release['draft'] and not release['prerelease'] and
                release['tag_name'] == self.tag, 'Expected a published stable release')
        assets = {item['name']: item for item in release['assets']}
        self.public.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=self.state) as tmp:
            for name in (self.output.name, self.output.name + '.sha256'):
                asset = assets[name]
                url = f'https://github.com/{REPO}/releases/download/{self.tag}/{name}'
                require(asset['browser_download_url'] == url and asset['state'] == 'uploaded',
                        'Unexpected GitHub attachment')
                dest = Path(tmp) / name
                run('curl', '-fsSL', '--proto', '=https', '--max-time', '120', url, '-o', dest)
                require('sha256:' + digest(dest) == asset['digest'], 'GitHub digest mismatch')
                if self.output.exists():
                    require(digest(dest) == digest(self.state / name), 'Published bytes differ')
            verify_archive(Path(tmp) / self.output.name, self.ver)
            for item in Path(tmp).iterdir():
                item.replace(self.public.parent / item.name)
        print(release['html_url'])

    def install(self):
        self.download()
        with tempfile.TemporaryDirectory() as tmp:
            source = extract(self.public, Path(tmp))
            inspect_app(source, self.ver)
            install_bundle(source, Path('/Applications') / APP, self.ver)


def exchange(left, right):
    swap = ctypes.CDLL(None, use_errno=True).renamex_np
    swap.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
    if swap(os.fsencode(left), os.fsencode(right), 2):  # Darwin RENAME_SWAP
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code))


def install_bundle(source, app, ver):
    require(not app.is_symlink(), 'Refusing a linked installation')
    existing = app.exists()
    if existing:
        run('codesign', '--verify', '--deep', '--strict',
            '-R=identifier "' + IDENTIFIER + '" and anchor apple generic and '
            'certificate leaf[subject.OU] = "' + team_id() + '"', app)
        old = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
        require(tuple(map(int, old['CFBundleShortVersionString'].split('.'))) <=
                tuple(map(int, ver.split('.'))), 'Refusing a downgrade')
        if subprocess.run(['diff', '-qr', source, app], stdout=subprocess.DEVNULL).returncode == 0:
            inspect_app(app, ver, smoke=True)
            print('The installed application already matches the release.')
            return
    # Only this unique staging folder can contain the previous installation.
    staging = Path(tempfile.mkdtemp(prefix='.skydive-voice-', dir=app.parent))
    candidate = staging / APP
    run('ditto', source, candidate)
    inspect_app(candidate, ver)
    run('diff', '-qr', source, candidate)
    if existing:
        exchange(candidate, app)
    else:
        candidate.rename(app)
    try:
        run('diff', '-qr', source, app)
        inspect_app(app, ver, smoke=True)
    except BaseException:
        if existing:
            exchange(candidate, app)
        else:
            app.rename(candidate)
        raise
    if existing:
        import shutil
        shutil.rmtree(candidate)
    staging.rmdir()
    print('Installed and verified', app, ver)


def main():
    actions = ('inspect', 'build', 'submit', 'finish', 'verify', 'download', 'install')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', nargs='?', choices=actions, default='inspect')
    parser.add_argument('--archive', type=Path, help='Check a local ZIP and sibling checksum with verify')
    args = parser.parse_args()
    os.umask(0o077)
    release = Release()
    if args.archive:
        require(args.stage == 'verify' and args.archive.name == release.output.name,
                'Use verify --archive with the expected release filename')
        verify_archive(args.archive.resolve(), release.ver)
    else:
        getattr(release, args.stage)()


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as exc:
        sys.exit(f'Release stopped. {Path(exc.cmd[0]).name} exited with status {exc.returncode}.')
    except (ValueError, KeyError, OSError) as exc:
        sys.exit(f'Release stopped. {exc}')
