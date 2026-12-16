#!/usr/bin/env python3
"""Copy only public application source into bundle resources; no data/keys/cache."""
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SOURCES = {
    'backend': ('server.py', 'notify_service.py', 'live_speech.py'),
    'cli': ('voice-notify.py', 'skydive-voice'),
    'frontend': ('index.html', 'styles.css', 'sv.svg', 'app.js', 'pickers.mjs',
                 'i18n.mjs', 'realtime.mjs', 'captions.mjs', 'mock.mjs', 'notifications.mjs'),
}
FILES = {name: ROOT / 'src' / folder / name
         for folder, names in SOURCES.items() for name in names}


def stage_resources(target: Path):
    target.mkdir(parents=True, exist_ok=True)
    for path in target.iterdir():
        if path.name not in FILES or path.is_symlink() or not path.is_file():
            raise SystemExit('Unexpected generated resource; refusing to delete or package it')
    for name, source in FILES.items():
        shutil.copyfile(source, target / name)
    (target/'skydive-voice').chmod(0o755)


def prepare():
    stage_resources(ROOT / 'desktop-resources/voice')
    subprocess.run(['/usr/bin/swift', '-module-cache-path', '.build/swift-cache',
                    'scripts/icons.swift'], cwd=ROOT, check=True)
    subprocess.run(['/usr/bin/iconutil', '-c', 'icns', 'src/desktop/icons/icon.iconset'],
                   cwd=ROOT, check=True)
    print(f'Prepared {len(FILES)} allowlisted resources and SV icons.')


if __name__ == '__main__':
    prepare()
