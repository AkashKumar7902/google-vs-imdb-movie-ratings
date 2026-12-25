#!/usr/bin/env python3
"""Cache the IMDb records build_data.py needs from the public IMDb datasets.

usage: python3 -I scripts/extract_imdb.py <movie_reviews.db> <dir with title.basics.tsv
       and title.ratings.tsv> <out: imdb_titles.json>
Keeps every id in MovieReviews0 plus every film sharing a title with one of them:
  {tconst: [type, primaryTitle, originalTitle, startYear, runtime, genres, rating?, votes?]}
"""
import json
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_data import norm

db, tsv, out_path = sys.argv[1:4]
con = sqlite3.connect('file:' + os.path.abspath(db) + '?mode=ro', uri=True)
ids, titles = set(), set()
for tid, title in con.execute('SELECT imdb_id, title FROM MovieReviews0'):
    ids.add(tid)
    titles.add(norm(title))
con.close()

out = {}
with open(os.path.join(tsv, 'title.basics.tsv'), encoding='utf-8') as f:
    next(f)
    for line in f:
        p = line.rstrip('\n').split('\t')
        if len(p) < 9:
            continue
        tid, kind, primary, original, _, start, _, runtime, genres = p[:9]
        if tid in ids or (kind in ('movie', 'tvMovie', 'video')
                          and (norm(primary) in titles or norm(original) in titles)):
            out[tid] = [kind, primary, original, start, runtime, genres]
with open(os.path.join(tsv, 'title.ratings.tsv'), encoding='utf-8') as f:
    next(f)
    for line in f:
        tid, rating, votes = line.rstrip('\n').split('\t')
        if tid in out:
            out[tid] += [float(rating), int(votes)]
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
print(len(out), 'titles')
