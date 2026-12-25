#!/usr/bin/env python3
"""Export data/movie_reviews.db to site/data/{films.json,credits.json,about/<year>.json}.

Run: python3 -I scripts/build_data.py
Stdlib only, no network, same output for the same inputs. The database is opened
read-only. Cached inputs (see research/data-notes.md):
  data/imdb_titles.json     scripts/extract_imdb.py
  data/google_backfill.json rows whose rating came from a lookup without the year
  data/posters.json         scripts/fetch_posters.py
  data/trailers.json        scripts/fetch_trailers.py
  data/letterboxd.json      scripts/extract_letterboxd.py
  data/bollywood.json       scripts/fetch_bollywood.py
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
    'MGM': 'Metro-Goldwyn-Mayer',
}
# Letters that do not decompose, as the site's search reads them.
LETTERS = {'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'þ': 'th',
           'ı': 'i', '&': 'and'}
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


# Summaries open on credits that repeat what the page already shows. The text
# shown starts where the premise does; the full text stays one tap away. Where
# no later start can be told apart, the whole summary is shown.
ABBREVIATION = re.compile(
    r'(?:\b(?:Mr|Mrs|Ms|Dr|Jr|Sr|St|Mt|Lt|Col|Gen|Sgt|Capt|Rev|Prof|Fr|Gov|Sen|vs|v|No|Vol|Pt'
    r'|Inc|Co|Ltd|Bros|Ft|Lil|feat|c|ca|approx)|\b[A-Z]|\.[A-Za-z])\.$')
NEW_SENTENCE = re.compile(r'(?:The|It|Its|In|He|She|They|This|Set|A|An|When|After|As|Based|Starring)\s')
SENTENCE_END = re.compile(r'(?<=[.!?])\s+(?=["“‘(]?[A-Z0-9])|(?<=[.!?]["”’)])\s+(?=["“‘(]?[A-Z0-9])|\n+')
VERB = (r'(?:follows|tells|centers|centres|revolves|focuses|is set|takes place|depicts|chronicles'
        r'|explores|concerns|deals with|is about|examines|portrays|recounts|details|documents)')
SUBJECT = r'(?:it|the (?:film|movie|story|plot|narrative|documentary))'
PREMISE = re.compile(
    r'^(?:In (?:the|this) (?:film|movie|story|version)\b|Set (?:in|on|during|against|after|at|around)\b'
    r'|The (?:plot|story|film\'s (?:plot|story))\b|Its (?:plot|story)\b)'
    r'|\b' + SUBJECT + r'(?:,[^,]*,)?(?: itself| also| mainly| primarily| loosely)? ' + VERB + r'\b'
    r'|\b(?:follows|following) (?:a|an|the story|the lives|the life|the adventures|two|three|four|five)\b'
    r'|\btells the (?:true )?(?:story|tale)\b'
    # a cast sentence that says what the part is carries the premise
    r'|\b(?:stars?|starring|plays?)\b[^.]{0,90}?\bas (?:a|an|two|three) [^.]*?\bwho\b', re.I)
# The first two sentences often say what the film is about in passing.
IN_PASSING = re.compile(
    r'\babout (?:a|an|two|three|four|five|(?:the )?(?:life|lives)|the (?:true )?story)\b'
    r'|\babout (?:the )?[^.]*?\bwho\b'
    r'|\b(?:that|which) ' + VERB + r'\b'
    r'|\b(?:focus(?:es|ing) on|cent(?:ers|res|ering|ring) (?:on|around)|revolv(?:es|ing) around)\b', re.I)
STUB = 100  # fewer characters left over than this is a stray remark, not a summary
# A sentence that leans on the one before it cannot open the text.
LEANS_BACK = re.compile(
    r'^(?:He|She|They|His|Her|Their|Both|There|However|But|Soon|Later|Eventually|Together|This|These'
    r'|Meanwhile|Along the way|The (?:two|pair|couple)|In doing so|As a result|(?:When|After|While) (?:he|she|they))\b')
OPENER = re.compile(r'\b(?:is|was) (?:an? |the )(?:upcoming )?[^.]*?\b(?:film|movie|documentary|comedy|thriller|drama|feature)\b')
FILM_IT = r'(?:It|The (?:film|movie)) '
CREDIT_SENTENCE = re.compile(
    r'^(?:' + FILM_IT + r'(?:also )?(?:stars|features|co-stars|premiered|opened|grossed|received|marks?'
    r'|serves|had|won|earned|competed|was|has)\b'
    r'|' + FILM_IT + r'is (?:(?:very|also|partly|partially) )?(?:loosely )?(?:based|inspired|adapted|titled|named)\b'
    r'|' + FILM_IT + r'is (?:the )?[^.]*?\b(?:sequel|prequel|remake|installment|instalment|adaptation|directorial|collaboration|film in the)\b'
    r'|Starring\b|Released\b|According to\b|(?:Written|Directed|Produced|Co-produced|Co-written|Shot|Filmed|Filming|Narrated|Featuring|Distributed)\b'
    r'|Principal photography\b|(?:The )?[Ss]creenplay\b'
    r'|The (?:film|movie)\'s (?:title|screenplay|score|soundtrack)\b'
    r'|[^.]{0,60}\bcast\b'
    r'|[^.]{0,90}\b(?:also )?(?:co-)?stars?(?: as| in|\.$)'
    r'|[^.]{0,90}\bserves? as\b'
    r'|[^.]*\b(?:(?:co-|executive )?producer|soundtrack|trailer|film debut|(?:producing|writing|directing) credits)\b)')


def sentences(text):
    out = []
    for part in SENTENCE_END.split(text):
        if not part:
            continue
        # one or two words are the tail of a name ("Franc. Reyes"), not a sentence
        if out and (len(part.split()) < 3
                    or ABBREVIATION.search(out[-1].rstrip('"”’)')) and not NEW_SENTENCE.match(part)):
            out[-1] += ' ' + part
        else:
            out.append(part)
    return out


def premise(text, year):
    """The summary from its first sentence about the story; where there is none,
    the summary without its opening and credit sentences, and the whole of it
    where that leaves next to nothing."""
    s = sentences(text)
    if not s:
        return ''
    opener = bool(OPENER.search(s[0]))
    said = re.search(r'\b(?:is|was) an? ((?:19|20)\d\d)\b', s[0])
    other_year = bool(said) and int(said.group(1)) != year
    def reach_back(i):
        while i and LEANS_BACK.search(s[i]):
            i -= 1
        return i

    for found, among in ((PREMISE, s), (IN_PASSING, s[:2])):
        for i, x in enumerate(among):
            if found.search(x) and not (i == 0 and other_year):
                i = reach_back(i)
                return text if i == 0 else ' '.join(s[i:])
    if not opener:
        return text
    kept = [i for i in range(1, len(s)) if not CREDIT_SENTENCE.search(s[i])]
    if not kept:
        return text
    first = reach_back(kept[0])
    if first == 0:
        return text
    rest = ' '.join(s[i] for i in sorted(set(kept) | set(range(first, kept[0]))))
    return rest if len(rest) >= STUB else text


# The export removed non-Latin spellings from summaries and left their punctuation.
def tidy(text):
    text = re.sub(r' (?:or|as) (?=,)', ' ', text)
    text = re.sub(r' +(?=[,;])', '', text)
    return re.sub(r' +\.(?![\w.])', '.', text)


# One person or company spelled several ways (accents, spacing, punctuation,
# capitals). The most used spelling wins, an accented one if it is used at least
# half as much; these are the cases where that picks the wrong one.
SPELLING = {
    'Lakeith Stanfield': 'LaKeith Stanfield',
    'Deobia Oparei': 'DeObia Oparei',
    "Chris 'Ludacris' Bridges": 'Chris "Ludacris" Bridges',
    'J.R. Bourne': 'JR Bourne',
    'Jake LaBotz': 'Jake La Botz',
    'Jessica Di Cicco': 'Jessica DiCicco',
    'Shahrukh Khan': 'Shah Rukh Khan',
    'Liu Yi Fei': 'Liu Yifei',
    'K.d. lang': 'k.d. lang',
    "Don 'D.C. Curry": "Don 'D.C.' Curry",
    'Ralf Möeller': 'Ralf Moeller',
    'Joanna García': 'JoAnna Garcia',
    'Marcel Iureş': 'Marcel Iureș',
    'TriBeCa Productions': 'Tribeca Productions',
    '@radical.media': 'RadicalMedia',
}


def name_key(name):
    """The site's search key (js/data.js). '+' counts too: BET+ is not BET."""
    out = []
    for ch in name:
        if ch in "'\u2019" or unicodedata.combining(ch):
            continue
        c = LETTERS.get(ch.lower()) or unicodedata.normalize('NFKD', ch).lower()
        out.append(re.sub(r'[^a-z0-9+]', '', c))
    return ''.join(out)


def one_spelling(films, field):
    """Rewrite every film's names to one spelling each. Returns how many names had several."""
    seen = defaultdict(Counter)
    for f in films:
        for n in f[field]:
            seen[name_key(n)][n] += 1
    canon, several = {}, 0
    for spellings in seen.values():
        near = [n for n, c in spellings.items() if 2 * c >= max(spellings.values())]
        best = max(near, key=lambda n: (
            sum(ch.isalpha() and not ch.isascii() for ch in n), spellings[n], n.count(' '), n))
        best = next((SPELLING[n] for n in spellings if n in SPELLING), best)
        several += len(spellings) > 1
        for n in spellings:
            canon[n] = best
    for f in films:
        f[field] = list(dict.fromkeys(canon[n] for n in f[field]))
    return several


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
    trailers = load('trailers.json')
    letterboxd = load('letterboxd.json')
    bollywood = load('bollywood.json')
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
        lr, lv, page = letterboxd.get(real_id, (None, None, ''))
        films.append({
            'id': real_id, 't': title, 'y': year,
            'gr': gr, 'gv': gv, 'ir': ir, 'iv': iv, 'lr': lr, 'lv': lv, 'gp': None, 'ip': None,
            'g': genres,
            's': clean_studios(r['production_company']),
            'c': clean_cast(r['cast']),
            'rt': int(rt) if rt is not None else None,
            'p': poster['p'], 'pw': poster['w'], 'ph': poster['h'],
        })
        summary = '' if tid in NOT_ABOUT_FILM else tidy((r['wiki_extract'] or '').strip())
        slug = WIKI_RENAMED.get(r['wiki_href'], r['wiki_href'] or '')
        shown = premise(summary, year)
        about[year][real_id] = {
            'x': shown,
            'w': '' if slug == 'None' else slug,
            'ot': '' if wrong else original_title(title, r['originalTitle']),
        }
        if ' '.join(shown.split()) != ' '.join(summary.split()):
            about[year][real_id]['a'] = summary  # the whole text, when more is held back
        if real_id in trailers:
            about[year][real_id]['v'] = trailers[real_id]  # YouTube id of the trailer
        if page:
            about[year][real_id]['l'] = page  # page name on letterboxd.com

    # Bollywood films carry b: 1. A few were in the database already.
    for f in films:
        if f['id'] in bollywood:
            f['b'] = 1
    listed = {f['id'] for f in films}
    for tid, r in sorted(bollywood.items()):
        if tid in listed:
            continue
        lr, lv, page = letterboxd[tid]
        films.append({
            'id': tid, 't': r['t'], 'y': r['y'],
            'gr': None, 'gv': None, 'ir': r['ir'], 'iv': r['iv'], 'lr': lr, 'lv': lv, 'gp': None, 'ip': None,
            'g': r['g'], 's': [STUDIO_ALIAS.get(s, s) for s in r['s']], 'c': r['c'], 'rt': r['rt'],
            'p': r['p'], 'pw': r['pw'], 'ph': r['ph'], 'b': 1,
        })
        summary = tidy(r['x'].strip())
        shown = premise(summary, r['y'])
        about[r['y']][tid] = {'x': shown, 'w': r['w'], 'ot': original_title(r['t'], r['ot']), 'l': page}
        if ' '.join(shown.split()) != ' '.join(summary.split()):
            about[r['y']][tid]['a'] = summary

    ids = [f['id'] for f in films]
    if len(ids) != len(set(ids)):
        sys.exit('duplicate ids in export')

    stats['cast names with several spellings, merged'] = one_spelling(films, 'c')
    stats['studio names with several spellings, merged'] = one_spelling(films, 's')

    both = [f for f in films if f['gr'] is not None and f['ir'] is not None]
    gp, ip = percentiles([f['gr'] for f in both]), percentiles([f['ir'] for f in both])
    for f in both:
        f['gp'], f['ip'] = gp[f['gr']], ip[f['ir']]

    films.sort(key=lambda f: (-(f['iv'] or 0), -f['y'], f['id']))
    genres = sorted({g for f in films for g in f['g']})

    shutil.rmtree(os.path.join(OUT, 'about'), ignore_errors=True)
    os.makedirs(os.path.join(OUT, 'about'))
    dump = dict(ensure_ascii=False, separators=(',', ':'))
    # Cast and studios are two thirds of the bytes and the poster wall shows
    # neither, so they are a second file, fetched after the films.
    with open(os.path.join(OUT, 'films.json'), 'w', encoding='utf-8') as fh:
        core = [{k: v for k, v in f.items() if k not in ('c', 's')} for f in films]
        json.dump({'genres': genres, 'films': core}, fh, **dump)
    with open(os.path.join(OUT, 'credits.json'), 'w', encoding='utf-8') as fh:
        json.dump({f['id']: [f['c'], f['s']] for f in films}, fh, **dump)
    for year in sorted(about):
        with open(os.path.join(OUT, 'about', '%d.json' % year), 'w', encoding='utf-8') as fh:
            json.dump(dict(sorted(about[year].items())), fh, **dump)

    stats['films exported'] = len(films)
    stats['Bollywood'] = sum('b' in f for f in films)
    stats['with google rating'] = sum(f['gr'] is not None for f in films)
    stats['with IMDb rating'] = sum(f['ir'] is not None for f in films)
    stats['with Letterboxd rating'] = sum(f['lr'] is not None for f in films)
    stats['with both'] = len(both)
    stats['with poster'] = sum(bool(f['p']) for f in films)
    stats['with summary'] = sum(bool(v['x']) for y in about.values() for v in y.values())
    stats['summary starts later than the source'] = sum('a' in v for y in about.values() for v in y.values())
    stats['with original title'] = sum(bool(v['ot']) for y in about.values() for v in y.values())
    stats['with cast'] = sum(bool(f['c']) for f in films)
    stats['with studio'] = sum(bool(f['s']) for f in films)
    for k, v in stats.items():
        print('%6d  %s' % (v, k))


if __name__ == '__main__':
    main()
