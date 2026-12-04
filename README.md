# Health in Social Media Dashboard

A static HTML dashboard with no build step and no dependencies to install.

## Run locally

```bash
git clone <repo-url>
cd health-in-social-media-dashboard
python3 -m http.server 8000
```

Then open http://localhost:8000.

If you have Node but not Python, use `npx serve .` instead.

Use a local server rather than opening `index.html` directly, because browsers block some icons on `file://` pages.

## Pages

| Page | Shows | Script |
|---|---|---|
| `index.html` (Dashboard) | Stat cards, Posts per Month, poster/post types and the posts list, with the Posts \| Comments toggle | `js/dashboard.js` |
| `compare.html` (Compare Communities) | Every community side by side, Topics Across Communities, and r/kallmann_syndrome vs. Focus Groups (topic data from `scripts/build_topics.py`) | `js/compare.js` |
| `models.html` (Models) | Model Performance (5-fold cross-validation), Actual vs. Predicted, Confusion Matrix, Topic Map (data from `scripts/build_models.py`; see "Updating model results" in `data/README.md`) | `js/models.js` |

All three pages load `js/common.js` first (data loading, colors, formatting, the date range control).
The sidebar is written out in each page; when adding a page, add its link to all of them.

## Data

Each community (subreddit) has its own folder under `data/subreddits/`, listed in
`data/subreddits.json`. See [data/README.md](data/README.md) for how to add one, such as r/XXY,
without changing any code.
