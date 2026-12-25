# Google vs IMDb movie ratings

Where Google viewers and IMDb voters disagree: 6,360 films from 2000 to 2024, with both ratings, posters, cast and studios.

**https://google-vs-imdb-movie-ratings.vercel.app**

A static site (HTML, CSS and ES modules, no framework) hosted on Vercel.

## Build and deploy

```sh
python3 -I scripts/build_data.py    # data/ -> site/data/
python3 -I scripts/build_pages.py   # one page per film -> site/film/
cd site && vercel deploy --prod
```

## Layout

| Path | What it holds |
| --- | --- |
| `site/` | The deployed site |
| `data/movie_reviews.db` | Source database (ratings as of January 2025) |
| `data/*.json` | Cached IMDb records and poster links used by the build |
| `scripts/` | Data export, page generator and the link-preview card |

## Sources

Film summaries and posters come from Wikipedia (posters are loaded from Wikimedia and belong to their owners). IMDb ratings come from the [IMDb datasets](https://developer.imdb.com/non-commercial-datasets/), which are for non-commercial use. Fonts are under the SIL Open Font License.
