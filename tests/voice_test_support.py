"""Shared paths and offline fixtures for Python tests."""
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'src/backend'))

KEY = "offline-test-only"
OFFER = "v=0\r\nFAKE-OFFLINE-SDP\r\n"
PUBLIC_ASSETS = ('index.html', 'styles.css', 'sv.svg', 'app.js', 'pickers.mjs',
                 'realtime.mjs', 'captions.mjs', 'mock.mjs', 'i18n.mjs', 'notifications.mjs')


def wav():
    data = b'\x00\x00' * 2400
    fmt = struct.pack('<IHHIIHH', 16, 1, 1, 24000, 48000, 2, 16)
    return (b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVEfmt ' + fmt
            + b'data' + struct.pack('<I', len(data)) + data)
