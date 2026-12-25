#!/usr/bin/env python3
"""Find a YouTube trailer for each film and save data/trailers.json.

    python3 -I scripts/fetch_trailers.py [--tmdb-key-file ~/.tmdb_key]

Candidates come from Wikidata (matched on the IMDb id) and, when a TMDB key is
given, from TMDB. A video is kept only if YouTube says it can be embedded and it
is named as a trailer or teaser. Films with no such video get no entry.
Stdlib only.
"""
import argparse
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
        query = ('SELECT ?i ?yt ?tm WHERE { VALUES ?i {%s} ?f wdt:P345 ?i. '
                 'OPTIONAL{?f wdt:P1651 ?yt} OPTIONAL{?f wdt:P4947 ?tm} }' % values)
        body = urllib.parse.urlencode({'query': query, 'format': 'json'}).encode()
        res = get('https://query.wikidata.org/sparql', data=body,
                  headers={'Accept': 'application/sparql-results+json'})
        for row in res['results']['bindings']:
            entry = out.setdefault(row['i']['value'], {'yt': [], 'tmdb': None})
            if 'yt' in row and row['yt']['value'] not in entry['yt']:
                entry['yt'].append(row['yt']['value'])
            if 'tm' in row:
                entry['tmdb'] = row['tm']['value']
        time.sleep(1)
    for entry in out.values():
        entry['yt'].sort()
    return out


def tmdb_videos(imdb_id, tmdb_id, key):
    """YouTube ids TMDB lists for a film, official trailers first."""
    auth = {'headers': {'Authorization': 'Bearer ' + key}} if len(key) > 40 else {}
    query = {} if auth else {'api_key': key}

    def call(path, **extra):
        q = urllib.parse.urlencode({**query, **extra})
        return get('https://api.themoviedb.org/3%s?%s' % (path, q), **auth)

    if not tmdb_id:
        found = call('/find/' + imdb_id, external_source='imdb_id')
        if isinstance(found, int) or not found.get('movie_results'):
            return []
        tmdb_id = found['movie_results'][0]['id']
    res = call('/movie/%s/videos' % tmdb_id)
    if res == 401:
        raise SystemExit('TMDB refused the key')
    if isinstance(res, int):
        return []
    videos = [v for v in res.get('results', [])
              if v.get('site') == 'YouTube' and v.get('type') in ('Trailer', 'Teaser')]
    videos.sort(key=lambda v: (v['type'] != 'Trailer', not v.get('official'), v.get('published_at', '')))
    return [v['key'] for v in videos[:4]]


def embeddable_title(video_id, seen):
    if video_id not in seen:
        url = 'https://www.youtube.com/oembed?' + urllib.parse.urlencode(
            {'url': 'https://www.youtube.com/watch?v=' + video_id, 'format': 'json'})
        res = get(url)
        seen[video_id] = None if isinstance(res, int) else res.get('title', '')
    return seen[video_id]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tmdb-key-file', help='file holding a TMDB API key or read token')
    args = ap.parse_args()
    key = ''
    if args.tmdb_key_file:
        with open(os.path.expanduser(args.tmdb_key_file), encoding='utf-8') as fh:
            key = fh.read().strip()

    with open(os.path.join(ROOT, 'site', 'data', 'films.json'), encoding='utf-8') as fh:
        ids = [f['id'] for f in json.load(fh)['films']]
    links = wikidata(ids)
    seen = {}

    def pick(imdb_id):
        entry = links.get(imdb_id, {'yt': [], 'tmdb': None})
        # TMDB says what kind of video it lists; Wikidata does not, so its
        # videos must call themselves a trailer in their own title.
        listed = tmdb_videos(imdb_id, entry['tmdb'], key) if key else []
        for video_id, known in [(v, True) for v in listed] + [(v, False) for v in entry['yt']]:
            if not VIDEO_ID.fullmatch(video_id):
                continue
            title = embeddable_title(video_id, seen)
            if title is None or REJECT.search(title):
                continue
            if known or TRAILER.search(title):
                return imdb_id, video_id, title
        return imdb_id, None, None

    with ThreadPoolExecutor(8) as pool:
        picked = list(pool.map(pick, ids))
    trailers = {i: v for i, v, _ in picked if v}
    with open(os.path.join(ROOT, 'data', 'trailers.json'), 'w', encoding='utf-8') as fh:
        json.dump(trailers, fh, separators=(',', ':'), sort_keys=True)
    os.makedirs(os.path.join(ROOT, 'research'), exist_ok=True)
    with open(os.path.join(ROOT, 'research', 'trailer-titles.json'), 'w', encoding='utf-8') as fh:
        json.dump({i: [v, t] for i, v, t in picked if v}, fh, ensure_ascii=False, indent=0)
    print('%d of %d films have a trailer (%d videos checked)' % (len(trailers), len(ids), len(seen)))


if __name__ == '__main__':
    main()
