#!/usr/bin/env python3
"""Local notifications with optional connected speech. No auto-start or arbitrary execution."""
import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

# In the flat app bundle the launcher already adds the shared module directory.
CLI_DIR = Path(__file__).resolve().parent
if CLI_DIR.name == 'cli':
    sys.path.insert(0, str(CLI_DIR.parent / 'backend'))

from notify_service import send, default_runtime


def main():
    parser = argparse.ArgumentParser(description='Skydive Voice local notifications')
    parser.add_argument('--runtime-dir', type=Path, help='Private runtime directory, normally omit')
    parser.add_argument('--mock', action='store_true', help='Contact the separate offline Mock app runtime')
    sub = parser.add_subparsers(dest='op', required=True)
    sub.add_parser('status')
    sub.add_parser('list')
    show = sub.add_parser('show', help='Display text only; never synthesize')
    show.add_argument('--text', required=True)
    speak = sub.add_parser('speak', allow_abbrev=False, help='Speak text through the enabled desktop session')
    speak.add_argument('--question', action='store_true',
                       help='Deduplicate a required Codex question in the current thread')
    speak.add_argument('text')
    play = sub.add_parser('play', help='Play the pre-saved fixed audio slot, offline')
    play.add_argument('clip', choices=['complete'])
    args = parser.parse_args()
    request = {'op': args.op}
    if args.op in ('show', 'speak'):
        request['text'] = args.text
        if args.op == 'speak' and args.question:
            thread = os.environ.get('CODEX_THREAD_ID', '').strip()
            if not thread:
                print(json.dumps({'ok': False, 'code': 'missing_thread'}))
                return 1
            # Keep the thread identifier out of argv, the socket and the WebView.
            normalized = ' '.join(args.text.split())
            request['question_id'] = hashlib.sha256(
                (thread + '\0' + normalized).encode()).hexdigest()
    elif args.op == 'play':
        request['clip'] = args.clip
    try:
        result = send(request, args.runtime_dir or default_runtime(args.mock))
        if args.op == 'status' and result.get('question_dedup'):
            result['question_dedup'] = bool(os.environ.get('CODEX_THREAD_ID', '').strip())
    except (OSError, ValueError):
        result = {'ok': False, 'code': 'app_unavailable',
                  'hint': 'Start the app manually; check the private runtime directory. No request retried.'}
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get('ok') else 1


if __name__ == '__main__':
    raise SystemExit(main())
