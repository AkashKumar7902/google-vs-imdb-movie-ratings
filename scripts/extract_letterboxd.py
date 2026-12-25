#!/usr/bin/env python3
"""Cache the Letterboxd rating of every film on the site in data/letterboxd.json.

usage: python3 scripts/extract_letterboxd.py <films.parquet>     (needs pyarrow)

films.parquet is data/films.parquet of the dataset "Letterboxd Ratings (145M)" by
Titouan Mokrani, CC BY-NC 4.0:
https://huggingface.co/datasets/titouann/letterboxd-140M-movies-ratings-2026
Films are matched on the IMDb id. The rating is Letterboxd's own (out of 5), not
the mean of the ratings in the dataset:
  {tconst: [rating, number of ratings, page name on letterboxd.com]}
"""
import json
import os
import sys

import pyarrow.parquet as pq

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

with open(os.path.join(ROOT, 'site', 'data', 'films.json'), encoding='utf-8') as fh:
    ids = {f['id'] for f in json.load(fh)['films']}
with open(os.path.join(ROOT, 'data', 'bollywood.json'), encoding='utf-8') as fh:
    ids |= set(json.load(fh))
rows = pq.read_table(sys.argv[1], columns=[
    'imdb_id', 'letterboxd_rating', 'letterboxd_rating_count', 'film_slug']).to_pylist()

out = {}
for r in rows:
    tid = r['imdb_id']
    if tid not in ids or r['letterboxd_rating'] is None:
        continue
    if tid in out:
        sys.exit('two Letterboxd films carry %s' % tid)
    out[tid] = [round(r['letterboxd_rating'], 2), r['letterboxd_rating_count'], r['film_slug']]
with open(os.path.join(ROOT, 'data', 'letterboxd.json'), 'w', encoding='utf-8') as fh:
    json.dump(out, fh, sort_keys=True, separators=(',', ':'))
print('%d of %d films have a Letterboxd rating' % (len(out), len(ids)))
