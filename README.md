# Google vs IMDb movie ratings

Where Google viewers and IMDb voters disagree: 7,663 films from 2000 to 2024, Hollywood and Bollywood, with both ratings, Letterboxd ratings, posters, cast and studios.

**https://google-vs-imdb-movie-ratings.vercel.app**

A static site (HTML, CSS and ES modules, no framework) hosted on Vercel.

## Build and deploy

Every push to `main` builds the site and deploys it to Vercel (`.github/workflows/deploy.yml`). It needs the repository secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.

To build locally:

```sh
python3 -I scripts/build_data.py    # data/ -> site/data/
python3 -I scripts/build_pages.py   # one page per film -> site/film/
```

## Trailers

`data/trailers.json` is committed, so the build needs none of this. To redo it:

```sh
python3 -I scripts/fetch_trailers.py                        # links from Wikidata
python3 scripts/search_trailers.py site/data/films.json research/trailers/raw.jsonl  # needs yt-dlp; about an hour
python3 -I scripts/match_trailers.py                        # one video per film -> data/trailers.json
```

`data/trailers-chosen.json` holds the videos picked by hand, and `data/trailers-rejected.json` lists videos that turned out to be for another film, dubbed or age-restricted.

## Letterboxd ratings and weights

`data/letterboxd.json` is committed too. To redo it, download `data/films.parquet` from the dataset named under Sources and run:

```sh
python3 scripts/extract_letterboxd.py films.parquet   # needs pyarrow; then build again
```

"My weights" orders the films by all three scores, each given a weight from 0 to 50 (`?sort=mix&w=IMDb-Letterboxd-Google`). Each score counts by its distance from the average for its source, in standard deviations, because the three scales are used differently. A film without one of the scores gets a cautious guess from its others, and films with few votes follow the rest. See `mix` in `site/js/data.js`.

## Bollywood

`data/bollywood.json` holds the Hindi films made in India, 2000 to 2024, and is committed as well. To redo it, download `title.basics.tsv.gz` and `title.ratings.tsv.gz` from https://datasets.imdbws.com/ into a folder and run:

```sh
python3 scripts/fetch_bollywood.py films.parquet <that folder> <work dir>   # about 6 minutes; Wikipedia limits the pace
python3 scripts/extract_letterboxd.py films.parquet                         # then build again
```

They have no Google ratings: the database holds none for them. Every other film counts as Hollywood.

## Layout

| Path | What it holds |
| --- | --- |
| `site/` | The deployed site |
| `data/movie_reviews.db` | Source database (ratings as of January 2025) |
| `data/*.json` | Cached IMDb records, Letterboxd ratings, Bollywood films, poster links and trailer ids used by the build |
| `scripts/` | Data export, page generator and the link-preview card |

## Sources

Film summaries and posters come from Wikipedia (posters are loaded from Wikimedia and belong to their owners). IMDb ratings come from the [IMDb datasets](https://developer.imdb.com/non-commercial-datasets/), which are for non-commercial use. Letterboxd ratings (August 2026) come from [Letterboxd Ratings (145M)](https://huggingface.co/datasets/titouann/letterboxd-140M-movies-ratings-2026) by Titouan Mokrani, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/): non-commercial use, with attribution. This site is not affiliated with Letterboxd. Trailers are YouTube videos, found through [Wikidata](https://www.wikidata.org/) and YouTube search and matched by name. Fonts are under the SIL Open Font License.
