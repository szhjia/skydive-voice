#!/usr/bin/env python3
"""Offline only. Uses installed cargo-tauri and cached crates; never installs tools."""
import argparse
import hashlib
import json
import pwd
import os
import subprocess
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parent.parent
DESKTOP = ROOT / 'src/desktop'


def seal_bundle(bundle, environment, runner=subprocess.run):
    """Create a complete local ad-hoc seal. '-' uses no identity, certificate or keychain."""
    runner(['/usr/bin/codesign','--force','--deep','--sign','-','--timestamp=none',str(bundle)],
           env=environment,check=True)
    # A successful build/copy or one successful launch is insufficient.
    runner(['/usr/bin/codesign','--verify','--deep','--strict',str(bundle)],
           env=environment,check=True)


def dev_command(cli, no_watch=False):
    # The shell already starts its own loopback server.
    config = {'productName': 'Skydive Voice Dev', 'identifier': 'com.szhjia.skydive-voice.dev'}
    command = [str(cli), 'dev', '--no-dev-server', '--config', json.dumps(config)]
    if no_watch:
        command.append('--no-watch')
    return command + ['--', '--offline']


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tauri', choices=('dev','build'), help='Start Tauri development or build the macOS app')
    parser.add_argument('--no-watch',action='store_true',help='Disable the Rust watcher for dev')
    parser.add_argument('--test',action='store_true',help='Run native Rust tests instead of bundling')
    parser.add_argument('--check',action='store_true',help='Type check instead of bundling')
    parser.add_argument('--mock-app',action='store_true',help='Build a separate app hardwired to offline mock mode')
    parser.add_argument('--sign', metavar='IDENTITY', help='Developer ID Application identity for release builds')
    args=parser.parse_args()
    dev=args.tauri=='dev'
    if dev and (args.sign or args.mock_app or args.test or args.check):
        parser.error('Development runs cannot be combined with packaging or test options')
    if args.no_watch and not dev:
        parser.error('--no-watch is only available with dev')
    if args.sign and (args.mock_app or args.test or args.check):
        parser.error('Signing requires a production bundle')
    home=Path(pwd.getpwuid(os.getuid()).pw_dir)
    cargo=home/'.cargo/bin/cargo'
    cli=home/'.cargo/bin/cargo-tauri'
    if not cargo.is_file() or not cli.is_file():
        raise SystemExit('Missing installed Rust/Cargo or Tauri CLI v2. Nothing installed; see README.md.')
    runpy.run_path(str(ROOT/'scripts/prepare-desktop.py'))['prepare']()
    # Resolve against installed source directories, not newer index entries whose archives
    # are absent. These are links to existing libraries, never downloads/installations.
    cache=ROOT/'.build/cargo-home';cache.mkdir(parents=True,exist_ok=True)
    vendor=ROOT/'.build/installed-sources';vendor.mkdir(parents=True,exist_ok=True)
    for source in sorted((home/'.cargo/registry/src').glob('*/*')):
        destination=vendor/source.name
        if not (source/'Cargo.toml').is_file() or (destination/'.cargo-checksum.json').is_file():
            continue
        destination.mkdir(exist_ok=True)
        checksums={}
        for item in source.iterdir():
            if item.name=='.cargo-checksum.json':continue
            link=destination/item.name
            if not link.exists():link.symlink_to(item,target_is_directory=item.is_dir())
        for item in source.rglob('*'):
            if item.is_file() and item.name!='.cargo-checksum.json':
                checksums[str(item.relative_to(source))]=hashlib.sha256(item.read_bytes()).hexdigest()
        # Snapshot integrity for the already installed source; no original cache writes.
        (destination/'.cargo-checksum.json').write_text(json.dumps({'files':checksums,'package':None}))
    configuration=('[source.crates-io]\nreplace-with = "installed-sources"\n'
                   '[source.installed-sources]\ndirectory = '+json.dumps(str(vendor))+'\n'
                   '[net]\noffline = true\n')
    (cache/'config.toml').write_text(configuration)
    env={'PATH':str(home/'.cargo/bin')+':/usr/bin:/bin:/usr/sbin:/sbin',
         'CARGO_HOME':str(cache),'RUSTUP_HOME':str(home/'.rustup'),
         'CARGO_TARGET_DIR':str(ROOT/'.build/target'),'CARGO_NET_OFFLINE':'true',
         'TMPDIR':'/private/tmp','LANG':'en_US.UTF-8'}
    if dev:
        env['HOME']=str(home)
        print('Starting Skydive Voice Dev...', flush=True)
        os.chdir(DESKTOP)
        os.execve(cli, dev_command(cli, args.no_watch), env)
    elif args.test or args.check:
        command=[str(cargo),'test' if args.test else 'check','--features','offline-mock','--offline','--manifest-path',str(DESKTOP/'Cargo.toml')]
    else:
        command=[str(cli),'build','--bundles','app','--no-sign','--ci']
        if args.mock_app:
            command += ['--debug','--features','offline-mock','--config',json.dumps({
                'productName':'Skydive Voice Mock','identifier':'com.szhjia.skydive-voice-mock'})]
        command += ['--','--offline']
    result=subprocess.run(command,cwd=DESKTOP,env=env)
    if result.returncode:
        print('Offline build stopped. No dependencies/tools were downloaded or installed.')
        return result.returncode
    if not args.test and not args.check:
        name='Skydive Voice Mock.app' if args.mock_app else 'Skydive Voice.app'
        bundle=ROOT/'.build/target'/('debug' if args.mock_app else 'release')/'bundle/macos'/name
        try:
            if args.sign:
                subprocess.run(['/usr/bin/codesign','--force','--options','runtime','--timestamp',
                                '--sign',args.sign,str(bundle)],check=True,env=env)
                subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(bundle)],check=True,env=env)
            else:
                seal_bundle(bundle,env)
        except subprocess.CalledProcessError:
            print('Bundle signature verification failed. This app must not be delivered.')
            return 1
        print('Verified bundle: '+str(bundle))
    return 0


if __name__=='__main__':
    raise SystemExit(main())
