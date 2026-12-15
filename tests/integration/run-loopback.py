"""Serve the offline browser test with two local WebRTC peers."""
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'src/backend'))
import server

if __name__ == '__main__':
    # No production route or packaged resource exposes this fixture.
    server.STATIC['/mock.mjs'] = (HERE / 'webrtc-loopback.mjs', 'text/javascript; charset=utf-8')
    sys.argv = ['server.py', '--mock', '--port', '0']
    server.main()
