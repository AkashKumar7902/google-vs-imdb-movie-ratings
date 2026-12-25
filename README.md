# Google vs IMDb movie ratings

Where Google viewers and IMDb voters disagree: 6,360 films from 2000 to 2024, with both ratings, posters, cast and studios.

**https://google-vs-imdb-movie-ratings.vercel.app**

A static site (HTML, CSS and ES modules, no framework) hosted on Vercel.

## Build and deploy

```sh
python3 -I scripts/build_data.py    # data/ -> site/data/
python3 -I scripts/build_pages.py   # one page per film -> site/film/
rsync -a --delete site/ /tmp/ratings-deploy/ && cd /tmp/ratings-deploy && vercel deploy --prod
```

The deploy runs from a copy because Vercel blocks a deploy from this git folder unless the commit author is linked to the Vercel account.

## Trailers

`data/trailers.json` is committed, so the build needs none of this. To redo it:

```sh
python3 -I scripts/fetch_trailers.py                        # links from Wikidata
python3 scripts/search_trailers.py site/data/films.json research/trailers/raw.jsonl  # needs yt-dlp; about an hour
python3 -I scripts/match_trailers.py                        # one video per film -> data/trailers.json
```

`data/trailers-chosen.json` holds the videos picked by hand, and `data/trailers-rejected.json` lists videos that turned out to be for another film, dubbed or age-restricted.

## Layout

| Path | What it holds |
| --- | --- |
| `site/` | The deployed site |
| `data/movie_reviews.db` | Source database (ratings as of January 2025) |
| `data/*.json` | Cached IMDb records, poster links and trailer ids used by the build |
| `scripts/` | Data export, page generator and the link-preview card |

## Sources

Film summaries and posters come from Wikipedia (posters are loaded from Wikimedia and belong to their owners). IMDb ratings come from the [IMDb datasets](https://developer.imdb.com/non-commercial-datasets/), which are for non-commercial use. Trailers are YouTube videos, found through [Wikidata](https://www.wikidata.org/) and YouTube search and matched by name. Fonts are under the SIL Open Font License.
