#!/usr/bin/env python3
"""Check every poster URL and replace dead ones. Needs the network; run rarely.

usage: python3 -I scripts/fetch_posters.py <movie_reviews.db> <work dir> <out: posters.json>

1. Ask the MediaWiki API which poster files still exist and where (50 per request).
2. HEAD every URL the API does not confirm (gone, moved, /thumb/) and every
   replacement.
3. For dead or empty ones, take the film's current Wikipedia page image if it is
   a portrait poster.
Answers are cached in the work dir, so an interrupted run resumes.
Output: {imdb_id: {"p": url or "", "w": width, "h": height}}
"""
import http.client
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_data import WIKI_RENAMED

UA = 'movie-site-build/1.0'
API = 'https://en.wikipedia.org/w/api.php'

def api(params):
    data = urllib.parse.urlencode(dict(params, format='json', formatversion='2', maxlag='5')).encode()
    for _ in range(10):
        try:
            req = urllib.request.Request(API, data=data, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                j = json.load(r)
            if j.get('error', {}).get('code') == 'maxlag':
                time.sleep(5)
                continue
            time.sleep(1.0)
            return j
        except urllib.error.HTTPError as e:
            after = e.headers.get('Retry-After')
            time.sleep(int(after) + 1 if after and after.isdigit() else 30)
        except OSError:
            time.sleep(5)
    sys.exit('MediaWiki API did not answer')


def head(url):
    u = urllib.parse.urlsplit(url)
    path = urllib.parse.quote(u.path, safe="/%()!'*,;@+$-._~:=&")
    for _ in range(40):
        time.sleep(0.21)
        conn = http.client.HTTPSConnection(u.netloc, timeout=20)
        try:
            conn.request('HEAD', path, headers={'User-Agent': UA})
            r = conn.getresponse()
            r.read()
        except OSError:
            time.sleep(3)
            continue
        finally:
            conn.close()
        if r.status in (429, 503):
            after = r.headers.get('Retry-After')
            time.sleep(int(after) + 1 if after and after.isdigit() else 30)
            continue
        return r.status
    sys.exit('HEAD kept failing: ' + url)


def file_name(url):
    parts = url.split('/')
    return urllib.parse.unquote(parts[-2] if '/thumb/' in url else parts[-1])


def same_address(a, b):
    return urllib.parse.unquote(a) == urllib.parse.unquote(b)


def cached(path):
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    return {}


def save(path, value):
    with open(path + '.tmp', 'w', encoding='utf-8') as f:
        json.dump(value, f, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    os.replace(path + '.tmp', path)


def main():
    db, work, out_path = sys.argv[1:4]
    os.makedirs(work, exist_ok=True)
    con = sqlite3.connect('file:' + os.path.abspath(db) + '?mode=ro', uri=True)
    films = con.execute('SELECT imdb_id, thumbnail_url, thumbnail_width, thumbnail_height, '
                        'wiki_href FROM MovieReviews0 ORDER BY id').fetchall()
    con.close()

    info_path = os.path.join(work, 'fileinfo.json')
    info = cached(info_path)
    names = sorted({file_name(f[1]) for f in films if f[1]} - set(info))
    for i in range(0, len(names), 50):
        batch = names[i:i + 50]
        q = api({'action': 'query', 'prop': 'imageinfo', 'iiprop': 'url|size', 'iiurlwidth': '330',
                 'titles': '|'.join('File:' + n for n in batch)})['query']
        moved = {n['from']: n['to'] for n in q.get('normalized', [])}
        pages = {p['title']: p for p in q['pages']}
        for n in batch:
            ii = pages.get(moved.get('File:' + n, 'File:' + n), {}).get('imageinfo')
            info[n] = {'url': ii[0]['url'].split('?')[0],
                       'thumb': ii[0]['thumburl'].split('?')[0],
                       'w': ii[0]['thumbwidth'], 'h': ii[0]['thumbheight']} if ii else None
        save(info_path, info)

    heads_path = os.path.join(work, 'heads.json')
    heads = cached(heads_path)

    def status(url):
        if url not in heads:
            heads[url] = head(url)
            save(heads_path, heads)
        return heads[url]

    result, dead, moved_files = {}, [], 0
    for tid, url, w, h, href in films:
        if url:
            now = info[file_name(url)]
            # Same file, same address: the API's word is enough.
            if now and '/thumb/' not in url and same_address(url, now['url']):
                result[tid] = {'p': url, 'w': w, 'h': h}
                continue
            if status(url) == 200:
                result[tid] = {'p': url, 'w': w, 'h': h}
                continue
            # The file moved (e.g. between Commons and Wikipedia) or its
            # thumbnail size is no longer served: same picture, current address.
            if now and status(now['thumb']) == 200:
                result[tid] = {'p': now['thumb'], 'w': now['w'], 'h': now['h']}
                moved_files += 1
                continue
        dead.append((tid, url, href))

    page_path = os.path.join(work, 'pageimages.json')
    page = cached(page_path)
    titles = {}
    for tid, _, href in dead:
        if href and href != 'None':
            slug = WIKI_RENAMED.get(href, href).split('#')[0]
            if slug:
                titles[tid] = urllib.parse.unquote(slug)
    want = sorted(set(titles.values()) - set(page))
    for i in range(0, len(want), 50):
        batch = want[i:i + 50]
        q = api({'action': 'query', 'prop': 'pageimages', 'pilicense': 'any', 'piprop': 'original',
                 'pilimit': '50', 'redirects': '1', 'titles': '|'.join(batch)})['query']
        moved = {n['from']: n['to'] for n in q.get('normalized', [])}
        redirects = {n['from']: n['to'] for n in q.get('redirects', [])}
        pages = {p['title']: p for p in q['pages']}
        for t in batch:
            k = moved.get(t, t)
            o = pages.get(redirects.get(k, k), {}).get('original')
            page[t] = {'url': o['source'].split('?')[0], 'w': o['width'], 'h': o['height']} if o else None
        save(page_path, page)

    replaced = 0
    for tid, url, _ in dead:
        new = page.get(titles.get(tid))
        chosen = {'p': '', 'w': 0, 'h': 0}
        if new and new['h'] >= 1.1 * new['w'] and not new['url'].lower().endswith('.svg'):
            src, w, h = new['url'], new['w'], new['h']
            if w > 500 and '/commons/' in src:  # ask for a small rendition
                name = src.rsplit('/', 1)[1]
                src = src.replace('/commons/', '/commons/thumb/') + '/330px-' + name
                w, h = 330, round(330 * h / w)
            if status(src) == 200:
                chosen = {'p': src, 'w': w, 'h': h}
                replaced += 1
        result[tid] = chosen

    save(out_path, result)
    print('films', len(films), '| same file at a new address', moved_files,
          '| dead or empty', len(dead), '| replaced', replaced,
          '| without poster', sum(not v['p'] for v in result.values()),
          '| HEAD requests', len(heads))


if __name__ == '__main__':
    main()
