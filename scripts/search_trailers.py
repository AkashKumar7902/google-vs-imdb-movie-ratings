#!/usr/bin/env python3
"""Search YouTube once per film and keep the raw results, most voted films first.

    python3 search_trailers.py <films.json> <out.jsonl> [queries.json]

With queries.json ({id: [query, ...]}) only those films are searched, with those
words, for a second pass over the films that had no match.

Needs yt-dlp. One line per film: {"id", "q", "r": [[video, title, seconds,
channel, verified, views], ...]}. Films already in the output are skipped, so it
can be stopped and run again. It gives up if YouTube starts refusing.
"""
import json
import random
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from yt_dlp import YoutubeDL

local = threading.local()
lock = threading.Lock()
failures = 0
stop = threading.Event()


class Quiet:
    def debug(self, m): pass
    def warning(self, m): pass
    def error(self, m): pass


def search(query):
    if not hasattr(local, 'y'):
        local.y = YoutubeDL({'extract_flat': True, 'skip_download': True, 'quiet': True,
                             'logger': Quiet(), 'socket_timeout': 30})
    info = local.y.extract_info('ytsearch10:' + query, download=False)
    return [[e.get('id'), e.get('title'), e.get('duration'), e.get('channel'),
             bool(e.get('channel_is_verified')), e.get('view_count')]
            for e in info.get('entries') or []]


def main():
    films = json.load(open(sys.argv[1], encoding='utf-8'))['films']
    try:
        with open(sys.argv[2], encoding='utf-8') as fh:
            done = {json.loads(line)['id'] for line in fh if line.strip()}
    except FileNotFoundError:
        done = set()
    asked = json.load(open(sys.argv[3], encoding='utf-8')) if len(sys.argv) > 3 else None
    todo = sorted((f for f in films if f['id'] not in done and (asked is None or f['id'] in asked)),
                  key=lambda f: -(f['iv'] or 0))
    out = open(sys.argv[2], 'a', encoding='utf-8')
    count = 0

    def one(f):
        global failures
        nonlocal count
        if stop.is_set():
            return
        queries = asked[f['id']] if asked else ['%s %d official trailer' % (f['t'], f['y'])]
        query = ' | '.join(queries)
        try:
            results = list({r[0]: r for q in queries for r in search(q)}.values())
        except Exception as e:
            with lock:
                failures += 1
                print('error', f['id'], str(e)[:200], flush=True)
                if failures >= 25:
                    stop.set()
            time.sleep(20)
            return
        with lock:
            failures = 0
            out.write(json.dumps({'id': f['id'], 'q': query, 'r': results}, ensure_ascii=False) + '\n')
            out.flush()
            count += 1
            if count % 250 == 0:
                print(time.strftime('%H:%M:%S'), count, 'of', len(todo), flush=True)
        time.sleep(random.uniform(0.2, 0.8))

    with ThreadPoolExecutor(3) as pool:
        list(pool.map(one, todo))
    print('STOPPED: repeated errors' if stop.is_set() else 'FINISHED', count, 'searched', flush=True)


if __name__ == '__main__':
    main()
