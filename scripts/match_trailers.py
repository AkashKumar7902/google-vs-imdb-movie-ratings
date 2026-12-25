#!/usr/bin/env python3
"""Choose one trailer per film from the raw YouTube search results.

    python3 -I scripts/match_trailers.py

Reads research/trailers/raw*.jsonl (from search_trailers.py), site/data/{films,credits}.json,
data/imdb_titles.json, data/trailers-wikidata.json, data/trailers-chosen.json and data/trailers-rejected.json
(videos reviewed and found to be for another film). Writes data/trailers.json
and, for review, research/trailers/picks.json. A video is taken only if its name
reads as a trailer for exactly that film and YouTube says it can be embedded;
otherwise the film gets none.
"""
import glob
import json
import math
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, 'research', 'trailers')

NUMBERS = {'ii': '2', 'iii': '3', 'iv': '4', 'vi': '6', 'vii': '7', 'viii': '8', 'ix': '9',
           'two': '2', 'three': '3', 'four': '4', 'five': '5'}
# Words that may sit right before or right after a film's name without changing
# which film is meant.
BEFORE = set('''official trailer teaser marvel marvels studios studio disney disneys pixar pixars
dreamworks hd 4k new final first international theatrical movie film exclusive'''.split())
AFTER = set('''official trailer teaser hd uhd 4k 1080p 720p movie film final new first international
theatrical main exclusive digital full red green band restricted redband greenband english us uk
version remastered original classic extended launch announcement imax in now on coming only 2k
offical warner universal paramount sony columbia lionsgate fox mgm focus searchlight netflix a24
disney marvel pixar dreamworks starring'''.split())
REJECT = re.compile(r'\b(fan|fanmade|concept|parody|spoof|reaction|reacts?|review|recap|explained|'
                    r'breakdown|honest|recut|re cut|mashup|lego|sweded|behind|interview|featurette|'
                    r'clip|clips|scene|scenes|spot|soundtrack|song|ost|lyrics?|gameplay|game|ps2|ps3|'
                    r'ps4|xbox|unofficial|hindi|tamil|telugu|urdu|deutsch|german|espanol|latino|'
                    r'castellano|francais|french|vf|vostfr|legendado|dublado|subtitulado|dubbed|'
                    r'season|series|episode|deleted|opening|ending|full movie|top|kids|analysis|'
                    r'comparison|how to|animated version|modern|if it|italiano|italiana|ita|oficial|trailer ufficiale|'
                    r'ufficiale|bande annonce|vlaams|nederlands|polski|zwiastun|fragman|magyar|doblado)\b')
# Uploaders for a non-English market often post dubbed copies.
ABROAD = re.compile(r'\b(italia|italy|espana|spain|colombia|mexico|latin|deutschland|germany|france|polska|brasil|greece|russia|turkiye|nordic|benelux)\b')
# A shop's advert for a film already out: used only if there is nothing else.
SALES = re.compile(r'\b(rent|own it|on digital|blu ?ray|dvd)\b')
STUDIOS = ('warner', 'universal', 'paramount', 'sony', 'columbia', 'disney', 'marvel', 'pixar',
           'dreamworks', '20th century', 'searchlight', 'lionsgate', 'mgm', 'focus features', 'a24',
           'neon', 'ifc', 'magnolia', 'netflix', 'prime video', 'apple tv', 'new line', 'miramax',
           'studiocanal', 'pathe', 'eone', 'bleecker', 'roadside', 'screen gems', 'legendary',
           'blumhouse', 'summit', 'relativity', 'open road', 'stx', 'amblin', 'hbo', 'hulu')
ARCHIVES = ('rotten tomatoes', 'movieclips', 'fandango', 'kinocheck', 'ign', 'trailer')
GENERIC = {'films', 'film', 'pictures', 'picture', 'entertainment', 'productions', 'production',
           'studios', 'studio', 'company', 'the', 'media', 'group', 'and', 'of', 'international',
           'american', 'new', 'cinema', 'movies', 'releasing', 'distribution'}


def fold(text):
    text = unicodedata.normalize('NFKD', text)
    return ''.join(c for c in text if not unicodedata.combining(c)).lower()


def words(text):
    """[(word, starts_a_new_part)]; a part is set off by a dash, bar, colon or bracket."""
    text = fold(text).replace('&', ' and ')
    text = re.sub(r"['\u2019`]", '', text)
    out, new = [], True
    for piece in re.findall(r'[^\W_]+|[|:()\[\]{}\u2013\u2014\u2022/~,]|\s-\s|\s-|-\s', text):
        if re.match(r'[^\W_]', piece):
            out.append((NUMBERS.get(piece, piece), new))
            new = False
        else:
            new = True
    return out


def plain(text):
    return [w for w, _ in words(text)]


def find(haystack, needle):
    n = len(needle)
    for i in range(len(haystack) - n + 1):
        if haystack[i:i + n] == needle:
            yield i, i + n


def judge(film, name_words, video_title, extra, slack=1):
    """None if the video's name is not a trailer for this film, else facts about it."""
    toks = words(re.sub(r'(?i)\b(trailer|teaser)\s*#\s*\d+', r'\1', video_title))  # "Trailer #1" is not a name
    flat = [w for w, _ in toks]
    numeric = all(w.isdigit() for w in name_words)
    for i, j in find(flat, name_words):
        if numeric and i and flat[i - 1] in ('trailer', 'teaser'):
            continue
        if not (i == 0 or toks[i][1] or flat[i - 1] in BEFORE or flat[i - 1] in extra):
            continue
        if j < len(flat):
            following = flat[j]
            near = re.fullmatch(r'(19|20)\d\d', following) and abs(int(following) - film['y']) <= slack
            if not (following in AFTER or following in extra or near):
                continue
        rest = flat[:i] + ['|'] + flat[j:]
        text = ' '.join(rest)
        if not re.search(r'\b(trailer|teaser)\b', text) or REJECT.search(text):
            continue
        years = {int(w) for w in rest if re.fullmatch(r'(19|20)\d\d', w)}
        if years and not any(abs(y - film['y']) <= slack for y in years):
            continue
        return {'year': bool(years), 'trailer': 'trailer' in rest, 'official': 'official' in rest}
    return None


def main():
    with open(os.path.join(ROOT, 'site', 'data', 'films.json'), encoding='utf-8') as fh:
        films = json.load(fh)['films']
    with open(os.path.join(ROOT, 'site', 'data', 'credits.json'), encoding='utf-8') as fh:
        credits = json.load(fh)
    for f in films:
        f['c'], f['s'] = credits[f['id']]
    with open(os.path.join(ROOT, 'data', 'imdb_titles.json'), encoding='utf-8') as fh:
        imdb = json.load(fh)
    with open(os.path.join(ROOT, 'data', 'trailers-wikidata.json'), encoding='utf-8') as fh:
        wikidata = json.load(fh)
    raw = defaultdict(list)
    for path in sorted(glob.glob(os.path.join(WORK, 'raw*.jsonl'))):
        with open(path, encoding='utf-8') as fh:
            for line in fh:
                try:
                    row = json.loads(line)
                except ValueError:
                    continue  # a line still being written
                have = {r[0] for r in raw[row['id']]}
                raw[row['id']] += [r for r in row['r'] if r[0] not in have]

    # Names that more than one film has, so the name alone does not identify one.
    years_of = defaultdict(set)
    for x in imdb.values():
        if x[0] in ('movie', 'tvMovie') and len(x) > 7 and x[7] >= 500 and str(x[3]).isdigit():
            years_of[' '.join(plain(x[1]))].add(int(x[3]))
    for f in films:
        years_of[' '.join(plain(f['t']))].add(f['y'])

    # The same, counting little-known films too, for the looser second tier.
    any_years_of = defaultdict(set)
    for x in imdb.values():
        if x[0] in ('movie', 'tvMovie') and len(x) > 7 and x[7] >= 100 and str(x[3]).isdigit():
            any_years_of[' '.join(plain(x[1]))].add(int(x[3]))

    def names(f):
        """The film's name as a video might write it."""
        given = [f['t']] + list(imdb.get(f['id'], ['', '', ''])[1:3])
        out = []
        for text in given:
            w = plain(text)
            if w[-3:] == ['in', '3', 'd']:
                w = w[:-3]
            elif w[-2:] in (['in', '3d'], ['3', 'd']):
                w = w[:-2]
            if w and w not in out:
                out.append(w)
        return out

    def candidates(f):
        variants = names(f)
        if not variants:
            return []
        stars = [plain(person) for person in f['c'][:8]]
        stars = [s for s in stars if len(s) > 1]
        cast = {w for person in stars[:4] for w in person}
        cast |= {w + 's' for w in cast}
        studios = {w for s in f['s'] for w in plain(s)} - GENERIC
        out = []
        for rank, (video, title, seconds, channel, verified, views) in enumerate(raw.get(f['id'], [])):
            if not (video and title and seconds and 30 <= seconds <= 330):
                continue
            # A cast member named beside the film's name says which film it is.
            spoken = plain(title)
            spoken_title = ' '.join(spoken)
            starred = any(next(find(spoken, s), None) for s in stars)
            for name in variants:
                found = judge(f, name, title, cast | studios, slack=2 if starred else 1)
                if found:
                    break
            else:
                continue
            key = ' '.join(name)
            shared = any(abs(y - f['y']) > 1 for y in years_of.get(key, ())) and not starred
            chan = ' '.join(plain(channel or ''))
            own = bool(studios & set(chan.split()))
            studio = own or any(s in chan for s in STUDIOS)
            archive = any(s in chan for s in ARCHIVES)
            # Strict first: a shared or one-word name needs the year, the film's
            # own studio or its cast; any name needs some sign of which film.
            sure = ((not shared or found['year'] or own)
                    and (len(name) > 1 or found['year'] or studio or starred)
                    and (found['year'] or studio or verified or starred))
            # Looser: a name of several words that no other film has.
            unique = not any(abs(y - f['y']) > 1 for y in any_years_of.get(key, ()))
            likely = found['trailer'] and unique and len(name) > 1
            if not (sure or likely):
                continue
            score = (100 * sure + 5 * own + 3 * (studio and verified) + 2 * verified + 2 * archive
                     + 2 * found['official'] + 2 * found['trailer'] + 2 * found['year'] + starred
                     - 3 * bool(SALES.search(spoken_title)) - 6 * bool(ABROAD.search(chan))
                     + 0.5 * math.log10((views or 0) + 1) - 0.3 * rank)
            out.append({'video': video, 'title': title, 'channel': channel, 'verified': verified,
                        'seconds': seconds, 'sure': bool(sure), 'year_named': found['year'],
                        'score': round(score, 2)})
        out.sort(key=lambda c: (-c['score'], c['video']))
        return out

    with open(os.path.join(ROOT, 'data', 'trailers-rejected.json'), encoding='utf-8') as fh:
        rejected = {(i, v) for i, vids in json.load(fh).items() for v in vids}

    cache_path = os.path.join(WORK, 'oembed.json')
    try:
        with open(cache_path, encoding='utf-8') as fh:
            embeds = json.load(fh)
    except FileNotFoundError:
        embeds = {}

    def embeddable(video):
        if video not in embeds:
            url = 'https://www.youtube.com/oembed?' + urllib.parse.urlencode(
                {'url': 'https://www.youtube.com/watch?v=' + video, 'format': 'json'})
            for attempt in range(5):
                try:
                    req = urllib.request.Request(url, headers={'User-Agent': 'movie-site-build/1.0'})
                    with urllib.request.urlopen(req, timeout=30):
                        embeds[video] = True
                    break
                except urllib.error.HTTPError as e:
                    if e.code in (400, 401, 403, 404):
                        embeds[video] = False
                        break
                except (urllib.error.URLError, TimeoutError, ConnectionError):
                    pass
                time.sleep(2 ** attempt)
            else:
                raise SystemExit('YouTube is not answering')
        return embeds[video]

    # Videos picked by a person for films the rules could not settle.
    with open(os.path.join(ROOT, 'data', 'trailers-chosen.json'), encoding='utf-8') as fh:
        chosen_by_hand = json.load(fh)

    taken = set()  # (film, video) pairs lost to another film

    def pick(f):
        if f['id'] in chosen_by_hand:
            return f, {'video': chosen_by_hand[f['id']], 'source': 'chosen'}
        # linked to this exact film by hand
        if f['id'] in wikidata and (f['id'], wikidata[f['id']]) not in rejected | taken:
            return f, {'video': wikidata[f['id']], 'source': 'wikidata'}
        for c in candidates(f):
            if (f['id'], c['video']) not in rejected | taken and embeddable(c['video']):
                return f, c
        return f, None

    try:
        with ThreadPoolExecutor(8) as pool:
            chosen = {f['id']: (f, c) for f, c in pool.map(pick, films)}
            while True:
                # One video cannot be the trailer of two films. It stays with the
                # one linked by hand, or the only one whose year it names; the
                # others take their next best.
                uses = defaultdict(list)
                for f, c in chosen.values():
                    if c:
                        uses[c['video']].append((f, c))
                again = []
                for video, claims in uses.items():
                    if len(claims) < 2:
                        continue
                    best = [f for f, c in claims if c.get('source') in ('chosen', 'wikidata')]
                    best = best or [f for f, c in claims if c.get('year_named')]
                    keep = best[0]['id'] if len(best) == 1 else None
                    for f, c in claims:
                        if f['id'] != keep:
                            taken.add((f['id'], video))
                            again.append(f)
                if not again:
                    break
                chosen.update({f['id']: (f, c) for f, c in pool.map(pick, again)})
    finally:
        with open(cache_path, 'w', encoding='utf-8') as fh:
            json.dump(embeds, fh)
    picked = [(f, c) for f, c in chosen.values() if c]

    with open(os.path.join(ROOT, 'data', 'trailers.json'), 'w', encoding='utf-8') as fh:
        json.dump({f['id']: c['video'] for f, c in picked}, fh, separators=(',', ':'), sort_keys=True)
    with open(os.path.join(WORK, 'picks.json'), 'w', encoding='utf-8') as fh:
        json.dump([dict(c, id=f['id'], film=f['t'], year=f['y'], votes=f['iv']) for f, c in picked],
                  fh, ensure_ascii=False, indent=0)
    searched = sum(f['id'] in raw for f in films)
    print('%d films searched, %d have a trailer, %d claims given up to another film'
          % (searched, len(picked), len(taken)))


if __name__ == '__main__':
    main()
