#!/usr/bin/env python3
"""Export data/movie_reviews.db to site/data/{films.json,about/<year>.json}.

Run: python3 -I scripts/build_data.py
Stdlib only, no network, same output for the same inputs. The database is opened
read-only. Cached inputs (see research/data-notes.md):
  data/imdb_titles.json     scripts/extract_imdb.py
  data/google_backfill.json rows whose rating came from a lookup without the year
  data/posters.json         scripts/fetch_posters.py
"""
import difflib
import json
import os
import re
import shutil
import sqlite3
import sys
import unicodedata
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.path.join(ROOT, 'data', 'movie_reviews.db')
OUT = os.path.join(ROOT, 'site', 'data')

# Rows whose IMDb id belongs to another film (sequel, earlier or unrelated title).
# Value: the tconst of the film the row is really about. Its rating, votes,
# genres and runtime are left empty; only the id is corrected.
WRONG_IMDB = {
    'tt0118655': 'tt0295178',  # Austin Powers in Goldmember -> had International Man of Mystery
    'tt0070518': 'tt0368794',  # I'm Not There -> had Pat Garrett & Billy the Kid
    'tt0112857': 'tt0313443',  # Out of Time -> had Devil in a Blue Dress
    'tt1568139': 'tt0365957',  # You Got Served -> had Beat the World
    'tt8750122': 'tt0437863',  # The Benchwarmers -> had Benchwarmers 2
    'tt4729560': 'tt0192255',  # The Little Vampire -> had the 2017 3D film
    'tt3558642': 'tt2089750',  # Nativity 2 -> had Nativity 3
    'tt3349578': 'tt1865573',  # Bad Kids Go to Hell -> had its sequel
}
# Whole row unusable: the Wikipedia page, summary and poster are a person's
# biography and the IMDb record is an unrelated film.
DROP = {'tt4158316'}  # Mike & Fred vs The Dead
# A re-issue (3D, IMAX, anniversary, revival) listed under its re-release year.
REISSUE_GAP = 12
# The Wikipedia summary is about a book or a stage show, not the film.
NOT_ABOUT_FILM = {'tt0303353', 'tt0247196', 'tt0375145'}
# Wikipedia pages that have moved since the export; the old name is now a
# disambiguation page or gone. Empty: no single current page, so no link.
WIKI_RENAMED = {
    'The_Great_Wall_(film)': 'The_Great_Wall_(2016_film)',
    'War_Machine_(film)': 'War_Machine_(2017_film)',
    'Arthur_and_the_Invisibles': 'Arthur_and_the_Minimoys',
    'Im_toten_Winkel': '',
    'Resident_Evil_(film)': 'Resident_Evil_(2002_film)',
    'Basic_(film)': 'Basic_(2003_film)',
    'Loser_(film)': 'Loser_(2000_film)',
    'The_Sweetest_Thing': 'The_Sweetest_Thing_(film)',
    'Ali_(film)': 'Ali_(2001_film)',
    'The_Great_Raid': 'The_Great_Raid_(film)',
    'The_Cat_in_the_Hat_(film)': 'The_Cat_in_the_Hat_(2003_film)',
    'Sonny_(film)': 'Sonny_(2002_film)',
    'Babel_(film)': 'Babel_(2006_film)',
    'Ink_(film)': 'Ink_(2009_film)',
    'An_American_Affair': 'An_American_Affair_(2008_film)',
    'Paul_(film)': 'Paul_(2011_film)',
    'Duplicity_(film)': 'Duplicity_(2009_film)',
    'Gigantic_(film)': 'Gigantic_(2008_film)',
    'A_Better_Life': 'A_Better_Life_(film)',
    'Babies_(film)': 'Babies_(2010_film)',
    'The_Promotion': 'The_Promotion_(film)',
    'Predators_(film)': 'Predators_(2010_film)',
    'Elysium_(film)': 'Elysium_(2013_film)',
    'Lawless_(film)': 'Lawless_(2012_film)',
    'The_House_of_the_Devil': 'The_House_of_the_Devil_(2009_film)',
    'Hush_(2016_film)': '',
    'Hacksaw_(film)': 'Hacksaw_(2020_film)',
    'No_Man%27s_Land_(2021_film)': '',
    'Itsy_Bitsy': 'Itsy_Bitsy_(film)',
    'Silk_Road_(film)': 'Silk_Road_(2021_film)',
    'A_Bit_of_Light': '',
    'Love_Again_(film)': 'Love_Again_(2023_film)',
    'Hell_House_LLC_II:_The_Abaddon_Hotel': 'Hell_House_LLC_(film_series)',
    'The_Favourite': 'The_Favourite_(2018_film)',
    'One_Way_(2022_film)': '',
    'Bros_(film)': 'Bros_(2022_film)',
    'The_Night_House': 'The_Night_House_(2020_film)',
    'Dead_Sea_(film)': '',
}
TITLE_FIX = {
    'Kites: The Remix (Kites)': 'Kites: The Remix',
    'The Boat That Rocked aka Pirate Radio': 'The Boat That Rocked',
}

NEAR = 0.03          # same title, same rating, counts this close = same lookup
MORE_VOTED = 3       # a same-titled film with this many times the IMDb votes
HEAVY_RATIO = 0.4    # Google ratings per IMDb vote; about the top 1% of this data
DOMINANT = 10        # a shared rating stays with a film this many times as voted
DOMINANT_MIN = 1000  # as every other holder, if it has at least this many votes

# Studio names that the source split on "/".
SPLIT_STUDIOS = [
    ['The Kennedy', 'Marshall Company'],
    ['Emmett', 'Furla', 'Oasis Films'],
    ['Emmett', 'Furla Films'],
    ['Emmett', 'Furla'],
    ['Furla', 'Oasis Films'],
    ['Baltimore', 'Spring Creek Pictures'],
    ['Roth', 'Kirschenbaum Films'],
    ['Parkes', 'MacDonald Productions'],
    ['Tollin', 'Robbins Productions'],
    ['Cruise', 'Wagner Productions'],
    ['K', 'O Paper Products'],
    ['K', 'W Productions'],
    ['ARM', 'Cinema 25'],
    ['Michaels', 'Goldwyn'],
    ['Sierra', 'Affinity'],
    ['Ten', 'Four Pictures'],
    ['Divide', 'Conquer'],
]
JOINED = {('Syfy', 'Films'): 'Syfy Films', ('Music', 'War and Love'): 'Music, War and Love'}
STUDIO_ALIAS = {
    'Lions Gate Films': 'Lionsgate',
    'Miramax Films': 'Miramax',
    'A24 Films': 'A24',
    'DreamWorks': 'DreamWorks Pictures',
    'STXfilms': 'STX Entertainment',
    'Fox Searchlight Pictures': 'Searchlight Pictures',
}
STUDIO_JUNK = {'', '.', 'Inc', 'Inc.', 'LLC', '\\N', '(As F.H.E. Pictures)'}

# A credit marker: everything up to the last one is writers or directors.
CREDIT = re.compile(
    r'screenwriter|screenplay|screnplay|acreenplay|\bwriters?\)|\(story|^story\)|'
    r'\(novel|^producer\)|^produced$|^written\)|^\(director|^cast:', re.I)
CAST_JUNK = re.compile(r'^(|\.|\(|\)|&|and|\[\w*\]|\(voice\)|\(?narrator\)|'
                       r'various child contestants on)$', re.I)


def norm(s):
    s = unicodedata.normalize('NFKD', s or '')
    s = ''.join(c for c in s if not unicodedata.combining(c)).lower().replace('&', ' and ')
    s = re.sub(r"[’'`]", '', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    s = re.sub(r'^(the|a|an) ', '', s)
    return s.replace(' ', '')


def num(v):
    return None if v in (None, '', '\\N') else v


def clean_studios(raw):
    parts = [p.strip() for p in (raw or '').split(',')]
    out, i = [], 0
    while i < len(parts):
        for seq in SPLIT_STUDIOS:
            if parts[i:i + len(seq)] == seq:
                out.append('/'.join(seq))
                i += len(seq)
                break
        else:
            pair = tuple(parts[i:i + 2])
            if pair in JOINED:
                out.append(JOINED[pair])
                i += 2
            else:
                out.append(parts[i])
                i += 1
    out = [STUDIO_ALIAS.get(p, p) for p in out if p not in STUDIO_JUNK]
    return list(dict.fromkeys(out))


def clean_cast(raw):
    parts = [p.strip() for p in (raw or '').split(',')]
    cut = max((i for i, p in enumerate(parts) if CREDIT.search(p)), default=-1)
    # "Name (writer), Name, ..." credits one person twice; the rest is cast.
    parts = parts[cut + 1:]
    out = []
    for p in parts:
        p = p.split('||')[0]
        p = re.sub(r"\s*\((?:as|voice|narrator|uncredited)[^)]*\)", '', p, flags=re.I)
        p = re.sub(r'\[\w*\]', '', p).strip()
        p = re.sub(r'^and ', '', p)
        if CAST_JUNK.match(p):
            continue
        if p in ('Jr.', 'Sr.') and out:
            out[-1] += ' ' + p
        elif p == 'the Flying Squirrel' and out:
            out[-1] += ' the Flying Squirrel'
        elif p == 'J. Moose' and out:
            out[-1] += ' J. Moose'
        else:
            out.append(p)
    return list(dict.fromkeys(out))


def original_title(title, ot):
    """The IMDb original title, only when it is genuinely another name."""
    ot = (ot or '').strip()
    if ot in ('', '\\N') or (ot.startswith('(') and ot.endswith(')')):
        return ''
    a, b = norm(title), norm(ot)
    if not b:  # non-Latin script
        return ot
    if a in b or b in a or difflib.SequenceMatcher(None, a, b).ratio() >= 0.8:
        return ''
    return ot


def load(name):
    with open(os.path.join(ROOT, 'data', name), encoding='utf-8') as f:
        return json.load(f)


def percentiles(values):
    """Mid-rank percentile (0-100, integer) for each distinct value."""
    n, below, out = len(values), 0, {}
    for v, c in sorted(Counter(values).items()):
        out[v] = int(100 * (below + c / 2) / n + 0.5)
        below += c
    return out


def main():
    con = sqlite3.connect('file:' + DB + '?mode=ro', uri=True)
    con.row_factory = sqlite3.Row
    rows = [dict(r) for r in con.execute('SELECT * FROM MovieReviews0 ORDER BY id')]
    old = [dict(r) for r in con.execute('SELECT * FROM MovieReviews ORDER BY id')]
    con.close()
    imdb = load('imdb_titles.json')
    backfill = {tuple(x) for x in load('google_backfill.json')}
    posters = load('posters.json')
    stats = Counter(rows=len(rows))

    # IMDb films by normalised title, with votes.
    same_title = defaultdict(set)
    for t, x in imdb.items():
        if len(x) > 6 and x[0] in ('movie', 'tvMovie', 'video'):
            for k in (norm(x[1]), norm(x[2])):
                same_title[k].add(t)

    # Every Google lookup in either table, grouped by normalised title.
    lookups = defaultdict(list)  # title -> (tconst, rating, count)
    for r in rows:
        if num(r['google_rating']) is not None and num(r['google_num_ratings']) is not None:
            lookups[norm(r['title'])].append((r['imdb_id'], r['google_rating'], r['google_num_ratings']))
    for o in old:
        if num(o['rating']) is not None and num(o['num_ratings']) is not None:
            for k in {norm(o['primaryTitle']), norm(o['originalTitle'])}:
                lookups[k].append((o['tconst'], o['rating'], o['num_ratings']))

    def votes(t):
        x = imdb.get(t, ())
        return x[7] if len(x) > 7 else 0

    films, about = [], defaultdict(dict)
    for r in rows:
        tid, title, year = r['imdb_id'], r['title'].strip(), r['year']
        rec = imdb[tid]
        wrong = tid in WRONG_IMDB
        if tid in DROP:
            stats['dropped: summary and IMDb record are not this film'] += 1
            continue
        if not wrong and rec[3].isdigit() and year - int(rec[3]) >= REISSUE_GAP:
            stats['dropped: re-issue of an older film'] += 1
            continue
        real_id = WRONG_IMDB.get(tid, tid)
        key = norm(title)

        gr, gv = num(r['google_rating']), num(r['google_num_ratings'])
        if gr is None or gv is None:
            gr = gv = None
        else:
            stats['google rating before checks'] += 1
            others = [(a, c) for t, a, c in lookups[key] if t not in (tid, real_id)]
            # A lookup for an obscure namesake returns the famous film's
            # rating, so a namesake that small does not cast doubt on it.
            if not wrong and r['imdb_votes'] >= DOMINANT_MIN:
                others = [
                    (a, c) for t, a, c in lookups[key]
                    if t not in (tid, real_id)
                    and votes(t) * DOMINANT > r['imdb_votes']]
            bigger = any(
                imdb[t][7] >= MORE_VOTED * r['imdb_votes']
                for t in same_title[key] if t not in (tid, real_id))
            reason = None
            if (gr, gv) in others:
                reason = 'google removed: identical to a same-titled film'
            elif any(a == gr and abs(c - gv) <= NEAR * max(c, gv) for a, c in others):
                reason = 'google removed: near-identical to a same-titled film'
            elif bigger and not wrong and (r['title'], gr, gv) in backfill:
                reason = 'google removed: looked up without year, a far bigger same-titled film exists'
            elif (not wrong and (r['title'], gr, gv) in backfill
                    and gv >= HEAVY_RATIO * r['imdb_votes']):
                reason = 'google removed: looked up without year, far too many ratings for this film'
            elif bigger and not wrong and gv >= HEAVY_RATIO * r['imdb_votes']:
                reason = 'google removed: far too many ratings, a far bigger same-titled film exists'
            if reason:
                stats[reason] += 1
                gr = gv = None

        ir, iv, rt = r['imdb_rating'], r['imdb_votes'], num(r['runtimeMinutes'])
        genres = [g for g in (r['genres'] or '').split(',') if g and g != '\\N']
        if wrong:
            stats['IMDb fields emptied: id was another film'] += 1
            ir = iv = rt = None
            genres = []

        poster = posters.get(tid, {'p': '', 'w': 0, 'h': 0})
        title = TITLE_FIX.get(title, title)
        films.append({
            'id': real_id, 't': title, 'y': year,
            'gr': gr, 'gv': gv, 'ir': ir, 'iv': iv, 'gp': None, 'ip': None,
            'g': genres,
            's': clean_studios(r['production_company']),
            'c': clean_cast(r['cast']),
            'rt': int(rt) if rt is not None else None,
            'p': poster['p'], 'pw': poster['w'], 'ph': poster['h'],
        })
        summary = '' if tid in NOT_ABOUT_FILM else (r['wiki_extract'] or '').strip()
        slug = WIKI_RENAMED.get(r['wiki_href'], r['wiki_href'] or '')
        about[year][real_id] = {
            'x': summary,
            'w': '' if slug == 'None' else slug,
            'ot': '' if wrong else original_title(title, r['originalTitle']),
        }

    ids = [f['id'] for f in films]
    if len(ids) != len(set(ids)):
        sys.exit('duplicate ids in export')

    both = [f for f in films if f['gr'] is not None and f['ir'] is not None]
    gp, ip = percentiles([f['gr'] for f in both]), percentiles([f['ir'] for f in both])
    for f in both:
        f['gp'], f['ip'] = gp[f['gr']], ip[f['ir']]

    films.sort(key=lambda f: (-(f['iv'] or 0), -f['y'], f['id']))
    genres = sorted({g for f in films for g in f['g']})

    shutil.rmtree(os.path.join(OUT, 'about'), ignore_errors=True)
    os.makedirs(os.path.join(OUT, 'about'))
    dump = dict(ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(OUT, 'films.json'), 'w', encoding='utf-8') as fh:
        json.dump({'genres': genres, 'films': films}, fh, **dump)
    for year in sorted(about):
        with open(os.path.join(OUT, 'about', '%d.json' % year), 'w', encoding='utf-8') as fh:
            json.dump(dict(sorted(about[year].items())), fh, **dump)

    stats['films exported'] = len(films)
    stats['with google rating'] = sum(f['gr'] is not None for f in films)
    stats['with IMDb rating'] = sum(f['ir'] is not None for f in films)
    stats['with both'] = len(both)
    stats['with poster'] = sum(bool(f['p']) for f in films)
    stats['with summary'] = sum(bool(v['x']) for y in about.values() for v in y.values())
    stats['with original title'] = sum(bool(v['ot']) for y in about.values() for v in y.values())
    stats['with cast'] = sum(bool(f['c']) for f in films)
    stats['with studio'] = sum(bool(f['s']) for f in films)
    for k, v in stats.items():
        print('%6d  %s' % (v, k))


if __name__ == '__main__':
    main()
