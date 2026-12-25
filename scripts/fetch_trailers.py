#!/usr/bin/env python3
"""Collect the trailers Wikidata links to a film and save data/trailers-wikidata.json.

    python3 -I scripts/fetch_trailers.py

Matched on the IMDb id. A video is kept only if YouTube says it can be embedded
and it is named as a trailer or teaser. match_trailers.py prefers these to search
results. Stdlib only.
"""
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = 'movie-site-build/1.0'
TRAILER = re.compile(r'trailer|teaser', re.I)
REJECT = re.compile(r'fan[ -]?made|fan[ -]trailer|concept|parody|reaction|review|honest trailer|recut|re-cut', re.I)
VIDEO_ID = re.compile(r'[A-Za-z0-9_-]{11}')


def get(url, data=None, headers=None, tries=5):
    """JSON from url, or an int status for a definite refusal."""
    for attempt in range(tries):
        req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404):
                return e.code
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError):
            pass
        time.sleep(2 ** attempt)
    raise SystemExit('gave up on %s' % url.split('?')[0])


def wikidata(ids):
    out = {}
    for i in range(0, len(ids), 300):
        values = ' '.join('"%s"' % x for x in ids[i:i + 300])
        query = 'SELECT ?i ?yt WHERE { VALUES ?i {%s} ?f wdt:P345 ?i; wdt:P1651 ?yt }' % values
        body = urllib.parse.urlencode({'query': query, 'format': 'json'}).encode()
        res = get('https://query.wikidata.org/sparql', data=body,
                  headers={'Accept': 'application/sparql-results+json'})
        for row in res['results']['bindings']:
            out.setdefault(row['i']['value'], set()).add(row['yt']['value'])
        time.sleep(1)
    return {i: sorted(v) for i, v in out.items()}


def embeddable_title(video_id, seen):
    if video_id not in seen:
        url = 'https://www.youtube.com/oembed?' + urllib.parse.urlencode(
            {'url': 'https://www.youtube.com/watch?v=' + video_id, 'format': 'json'})
        res = get(url)
        seen[video_id] = None if isinstance(res, int) else res.get('title', '')
    return seen[video_id]


def main():
    with open(os.path.join(ROOT, 'site', 'data', 'films.json'), encoding='utf-8') as fh:
        ids = [f['id'] for f in json.load(fh)['films']]
    links = wikidata(ids)
    seen = {}

    def pick(imdb_id):
        for video_id in links.get(imdb_id, []):
            if not VIDEO_ID.fullmatch(video_id):
                continue
            title = embeddable_title(video_id, seen)
            if title and TRAILER.search(title) and not REJECT.search(title):
                return imdb_id, video_id
        return imdb_id, None

    with ThreadPoolExecutor(8) as pool:
        trailers = {i: v for i, v in pool.map(pick, ids) if v}
    with open(os.path.join(ROOT, 'data', 'trailers-wikidata.json'), 'w', encoding='utf-8') as fh:
        json.dump(trailers, fh, separators=(',', ':'), sort_keys=True)
    print('%d of %d films have a hand-linked trailer' % (len(trailers), len(ids)))


if __name__ == '__main__':
    main()
