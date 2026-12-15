#!/usr/bin/env python3
"""Copy only public application source into bundle resources; no data/keys/cache."""
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent.parent
FILES = ('server.py', 'notify_service.py', 'live_speech.py', 'voice-notify.py', 'skydive-voice', 'index.html', 'styles.css', 'sv.svg', 'app.js', 'pickers.mjs',
         'i18n.mjs', 'realtime.mjs', 'mock.mjs', 'notifications.mjs')


def prepare():
    target = ROOT / 'desktop-resources/voice'
    target.mkdir(parents=True, exist_ok=True)
    for path in target.iterdir():
        if path.name not in FILES:
            raise SystemExit('Unexpected generated resource; refusing to delete or package it')
    for name in FILES:
        shutil.copyfile(ROOT / name, target / name)
    (target/'skydive-voice').chmod(0o755)
    subprocess.run(['/usr/bin/swift', '-module-cache-path', '.build/swift-cache',
                    'scripts/icons.swift'], cwd=ROOT, check=True)
    subprocess.run(['/usr/bin/iconutil', '-c', 'icns', 'src-tauri/icons/icon.iconset'],
                   cwd=ROOT, check=True)
    print(f'Prepared {len(FILES)} allowlisted resources and SV icons.')


if __name__ == '__main__':
    prepare()
