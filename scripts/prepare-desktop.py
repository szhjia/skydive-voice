#!/usr/bin/env python3
"""Copy only public application source into bundle resources; no data/keys/cache."""
from pathlib import Path
import shutil
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent
FILES = ('server.py', 'notify_service.py', 'index.html', 'styles.css', 'app.js',
         'i18n.mjs', 'realtime.mjs', 'mock.mjs', 'notifications.mjs')


def prepare():
    target = ROOT / 'desktop-resources/voice'
    target.mkdir(parents=True, exist_ok=True)
    for path in target.iterdir():
        if path.name not in FILES:
            raise SystemExit('Unexpected generated resource; refusing to delete or package it')
    for name in FILES:
        shutil.copyfile(ROOT / name, target / name)
    # Simple original geometric icon, generated without an imaging dependency.
    width = 128
    rows = []
    for y in range(width):
        row = bytearray()
        for x in range(width):
            bar = any(abs(x-cx)<5 and abs(y-64)<height for cx,height in [(32,12),(48,25),(64,38),(80,25),(96,12)])
            row.extend((245,248,239,255) if bar else (39,83,62,255))
        rows.append(b'\0'+row)
    def chunk(kind, data):
        return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data))
    png=(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',width,width,8,6,0,0,0))
         +chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b''))
    icons=ROOT/'src-tauri/icons';icons.mkdir(exist_ok=True)
    (icons/'icon.png').write_bytes(png)
    print('Prepared 9 allowlisted resources and application icon; no data or credentials bundled.')


if __name__ == '__main__':
    prepare()
