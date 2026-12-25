#!/usr/bin/env python3
"""Collect the Bollywood films, 2000 to 2024, in data/bollywood.json.

usage: python3 scripts/fetch_bollywood.py <films.parquet> <dir with title.basics.tsv.gz
       and title.ratings.tsv.gz> <work dir>    (needs pyarrow and the network)

films.parquet is the dataset named in extract_letterboxd.py; the two IMDb files are
from https://datasets.imdbws.com/. A film is in when it
  - was made in India, and has a Letterboxd rating and an IMDb rating;
  - is in Hindi first of all, by Wikidata's original language, or by Letterboxd's
    where Wikidata has none (each is wrong about some films the other has right);
  - is a film of an hour or more, not a series, short or stand-up special.
Title, summary and poster come from the film's English Wikipedia page. Wikipedia
limits how fast it can be asked, so its answers are kept in the work dir and a run
that was stopped goes on from there.
"""
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import pyarrow.parquet as pq

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = 'movie-site-build/1.0'
FIRST, LAST = 2000, 2024
# With one of these beside it, Hindi is as likely the dub as the original.
SOUTH_AND_EAST = {'te', 'ta', 'ml', 'kn', 'bn', 'mr'}
CAST = 20  # names kept for each film


def ask(url, params, accept='application/json'):
    data = urllib.parse.urlencode(params).encode()
    for attempt in range(6):
        req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, 'Accept': accept})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            after = e.headers.get('Retry-After') or ''
            wait = int(after) + 1 if after.isdigit() else 2 ** attempt
            print('HTTP %d, waiting %d s' % (e.code, wait), flush=True)
            time.sleep(wait)
        except (OSError, ValueError):
            time.sleep(2 ** attempt)
    sys.exit('no answer from ' + url)


def wikidata(ids):
    out = {i: {'l': set(), 'page': ''} for i in ids}
    for n in range(0, len(ids), 300):
        query = '''SELECT ?i ?l ?page WHERE { VALUES ?i {%s} ?f wdt:P345 ?i.
          OPTIONAL { ?f wdt:P364/wdt:P218 ?l }
          OPTIONAL { ?page schema:about ?f; schema:isPartOf <https://en.wikipedia.org/> } }''' % (
            ' '.join('"%s"' % i for i in ids[n:n + 300]))
        res = ask('https://query.wikidata.org/sparql', {'query': query}, 'application/sparql-results+json')
        for row in res['results']['bindings']:
            o = out[row['i']['value']]
            if 'l' in row:
                o['l'].add(row['l']['value'])
            if 'page' in row:
                o['page'] = urllib.parse.unquote(row['page']['value'].split('/wiki/', 1)[1])
        time.sleep(1)
    return out


def wikipedia(pages, cache):
    """{page: [summary, poster url, width, height]}"""
    out = {}
    if os.path.exists(cache):
        with open(cache, encoding='utf-8') as fh:
            out = json.load(fh)
    pages = [p for p in pages if p not in out]
    for n in range(0, len(pages), 20):
        print('wikipedia: %d pages to go' % (len(pages) - n), flush=True)
        res = ask('https://en.wikipedia.org/w/api.php', {
            'action': 'query', 'format': 'json', 'formatversion': '2', 'redirects': '1',
            'titles': '|'.join(p.replace('_', ' ') for p in pages[n:n + 20]),
            'prop': 'extracts|pageimages', 'exintro': '1', 'explaintext': '1', 'exlimit': '20',
            'piprop': 'original', 'pilicense': 'any', 'pilimit': '20'})
        moved = {r['from']: r['to'] for r in res['query'].get('redirects', [])}
        found = {p['title']: p for p in res['query']['pages']}
        for page in pages[n:n + 20]:
            name = page.replace('_', ' ')
            p = found.get(moved.get(name, name), {})
            img = p.get('original') or {}
            # Posters are held by the English Wikipedia itself; a page image from
            # Commons is a photograph of somebody.
            poster = '/wikipedia/en/' in img.get('source', '')
            out[page] = [p.get('extract', '')] + (
                [img['source'].split('?')[0], img['width'], img['height']] if poster else ['', 0, 0])
        with open(cache, 'w', encoding='utf-8') as fh:
            json.dump(out, fh, ensure_ascii=False)
        time.sleep(4)
    return out


def tsv(folder, name, ids):
    with gzip.open(os.path.join(folder, name + '.tsv.gz'), 'rt', encoding='utf-8') as fh:
        return {line[:line.index('\t')]: line.rstrip('\n').split('\t')
                for line in fh if line[:line.index('\t')] in ids}


def main():
    rows = pq.read_table(sys.argv[1], columns=[
        'imdb_id', 'title', 'year', 'countries', 'languages', 'letterboxd_rating', 'actors', 'studios']).to_pylist()
    films = {r['imdb_id']: r for r in rows
             if r['imdb_id'] and r['letterboxd_rating'] is not None and FIRST <= (r['year'] or 0) <= LAST
             and 'India' in (r['countries'] or []) and 'hi' in (r['languages'] or [])}
    linked = wikidata(sorted(films))

    def hindi(i):
        said, first = linked[i]['l'], films[i]['languages'][0] == 'hi'
        return ('hi' in said and (first or not said & SOUTH_AND_EAST)) if said else first
    films = {i: r for i, r in films.items() if hindi(i)}

    basics = tsv(sys.argv[2], 'title.basics', films)
    ratings = tsv(sys.argv[2], 'title.ratings', films)
    films = {i: r for i, r in films.items()
             if i in ratings and i in basics and basics[i][1] in ('movie', 'tvMovie', 'video')
             and basics[i][7].isdigit() and int(basics[i][7]) >= 60}
    pages = wikipedia(sorted({linked[i]['page'] for i in films} - {''}),
                      os.path.join(sys.argv[3], 'wikipedia.json'))

    out = {}
    for i, r in sorted(films.items()):
        page = linked[i]['page']
        text, p, w, h = pages.get(page, ('', '', 0, 0))
        name = re.sub(r' \((?:\d{4} )?(?:\w+[ -]){0,2}film\)$', '', page.replace('_', ' '))
        out[i] = {
            't': name or re.sub(r' \(\d{4}\)$', '', r['title']), 'y': r['year'],
            'ir': float(ratings[i][1]), 'iv': int(ratings[i][2]),
            'rt': int(basics[i][7]), 'g': [g for g in basics[i][8].split(',') if g != '\\N'],
            'ot': basics[i][2],  # the name IMDb goes by, often an English one
            'c': [a['name'] for a in (r['actors'] or [])[:CAST]],
            's': [s['name'] for s in r['studios'] or []],
            'w': urllib.parse.quote(page, safe="/:()!',*@;$-._~"), 'x': text,
            'p': p, 'pw': w, 'ph': h,
        }
    with open(os.path.join(ROOT, 'data', 'bollywood.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    print('%d films, %d with a poster, %d with a summary' % (
        len(out), sum(bool(f['p']) for f in out.values()), sum(bool(f['x']) for f in out.values())))


if __name__ == '__main__':
    main()
