#!/usr/bin/env python3
"""Write one static page per film, site/film/<id>.html, from the shell
(site/index.html) and site/data, so that each film has a URL that carries its own
title, description and Open Graph / Twitter tags without running any script.

Run after build_data.py, and again whenever index.html changes:

    python3 -I scripts/build_pages.py [--base https://the-public-address]

--base sets the public address used in canonical and link-preview URLs.
Stdlib only, no network, same output for the same inputs.
"""
import argparse
import html
import json
import os
import re
import shutil
import sys

SITE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'site')
META = re.compile(r'<!--meta-->.*?<!--/meta-->\n?', re.S)
FILM = re.compile(r'<!--film-->.*?<!--/film-->', re.S)
DESC = 200  # characters in a link preview


def esc(s):
    return html.escape(str(s), quote=True)


def clip(text, limit):
    if len(text) <= limit:
        return text
    return text[:limit - 1].rsplit(' ', 1)[0].rstrip(' ,;:.(') + '\u2026'


def scores(f):
    out = []
    if f['ir'] is not None:
        out.append('IMDb %.1f/10' % f['ir'])
    if f['lr'] is not None:
        out.append('Letterboxd %.1f/5' % f['lr'])
    if f['gr'] is not None:
        out.append('Google %.1f/5' % f['gr'])
    return ', '.join(out)


def film_title(f, name):
    who = [w for w, k in (('Google', 'gr'), ('IMDb', 'ir'), ('Letterboxd', 'lr')) if f[k] is not None]
    if not who:
        return name + ' | Google vs IMDb movie ratings'
    listed = ' and '.join(filter(None, [', '.join(who[:-1]), who[-1]]))
    return '%s: %s rating%s' % (name, listed, 's' if len(who) > 1 else '')


def prop(kind, name, content):
    return '<meta %s="%s" content="%s">\n' % (kind, name, esc(content))


def page(shell, f, about, base):
    name = '%s (%d)' % (f['t'], f['y'])
    summary = ' '.join(about.get('x', '').split())
    scored = scores(f)
    words = ' '.join(p for p in (scored + '.' if scored else '', summary or ', '.join(f['g'])) if p)
    desc = clip(words or name, DESC)
    title = film_title(f, name)
    meta = '<title>%s</title>\n' % esc(title)
    meta += prop('name', 'description', desc)
    meta += prop('property', 'og:type', 'video.movie')
    meta += prop('property', 'og:site_name', 'Google vs IMDb movie ratings')
    meta += prop('property', 'og:title', title)
    meta += prop('property', 'og:description', desc)
    if base:
        url = '%s/film/%s' % (base, f['id'])
        meta += prop('property', 'og:url', url)
        meta += '<link rel="canonical" href="%s">\n' % esc(url)
    if f['p']:
        meta += prop('property', 'og:image', f['p'])
        meta += prop('property', 'og:image:width', f['pw'])
        meta += prop('property', 'og:image:height', f['ph'])
    meta += prop('name', 'twitter:card', 'summary')

    # Shown to everyone until the app opens the film over the wall (and for good
    # without scripts), so a shared link says what it is about at once.
    body = '<article class="still" id="still">'
    if f['p']:
        body += '<img src="%s" width="%d" height="%d" alt="">' % (esc(f['p']), f['pw'], f['ph'])
    body += '<div><h2>%s</h2><p>%d</p>' % (esc(f['t']), f['y'])
    if scored:
        body += '<p>%s</p>' % esc(scored)
    if summary:
        body += '<p>%s</p>' % esc(clip(summary, 600))
    body += '<p><a href="/">All films</a></p></div></article>'

    out = META.sub(lambda _: meta, shell, count=1)
    return FILM.sub(lambda _: body, out, count=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='https://google-vs-imdb-movie-ratings.vercel.app', help='public address of the site')
    base = ap.parse_args().base.rstrip('/')

    with open(os.path.join(SITE, 'data', 'films.json'), encoding='utf-8') as fh:
        films = json.load(fh)['films']
    index = os.path.join(SITE, 'index.html')
    with open(index, encoding='utf-8') as fh:
        shell = fh.read()
    if not META.search(shell) or not FILM.search(shell):
        sys.exit('index.html has lost its <!--meta--> or <!--film--> markers')

    # The home page states the size of the collection and, given an address, its own.
    years = [f['y'] for f in films]
    home = re.sub(r'[\d,]+ films from \d{4} to \d{4}',
                  '{:,} films from {} to {}'.format(len(films), min(years), max(years)), shell)
    home = re.sub(r'[\d,]+ films, \d{4} to \d{4}',
                  '{:,} films, {} to {}'.format(len(films), min(years), max(years)), home)
    home = re.sub(r'(property="og:image" content=")[^"]*(/og\.png")',
                  lambda m: m.group(1) + esc(base) + m.group(2), home)
    if home != shell:
        with open(index, 'w', encoding='utf-8') as fh:
            fh.write(home)
        shell = home

    about = {}
    for year in sorted(set(years)):
        with open(os.path.join(SITE, 'data', 'about', '%d.json' % year), encoding='utf-8') as fh:
            about.update(json.load(fh))

    out = os.path.join(SITE, 'film')
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    largest = 0
    for f in films:
        if not re.fullmatch(r'tt\d+', f['id']):
            sys.exit('unexpected id %r' % f['id'])
        text = page(shell, f, about.get(f['id'], {}), base).encode('utf-8')
        largest = max(largest, len(text))
        with open(os.path.join(out, f['id'] + '.html'), 'wb') as fh:
            fh.write(text)

    used = 0
    for folder, _, names in os.walk(SITE):
        for n in names:
            used += os.stat(os.path.join(folder, n)).st_size
    print('%d film pages, largest %d bytes; site/ holds %.1f MB' % (len(films), largest, used / 1e6))
    if used > 60e6:
        sys.exit('site/ is over 60 MB')


if __name__ == '__main__':
    main()
