Put 5-fold cross-validated prediction CSVs here (one row per post with a `fold` column; files
without one are skipped), and a topic map CSV with id, x, y, topic, then run
`python3 scripts/build_models.py`. `scripts/cv_baselines.py` writes the baseline and TF-IDF files.
See "Updating model results" in data/README.md.
