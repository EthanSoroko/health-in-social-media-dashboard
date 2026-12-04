"""5-fold cross-validated predictions for the baselines and TF-IDF models, for build_models.py.

    python3 scripts/cv_baselines.py /path/to/HealthInSocialMedia [--write-xxy-folds]

Needs pandas and scikit-learn (the dashboard itself needs neither). Reads the team's analysis repo
and writes, for each community, data/predictions/<community>_cv_baseline_predictions.csv with
columns id, fold, model_text, self_labeled_what and one pred_ column per model.

Folds are made the way the team's cv_generation_kallmann_posts.ipynb makes them: the labeled
posts in the clean posts CSV's order, split with StratifiedKFold(n_splits=5, shuffle=True,
random_state=42) on self_labeled_what. For r/kallmann_syndrome the script checks that its folds
match Processed/cv/kallmann_syndrome_posts_fold<k>.csv when those files exist. r/XXY's clean CSV
has no labels, so its labels and model_text come from xxy_posts_train.csv and xxy_posts_test.csv;
--write-xxy-folds saves its folds to XXY_Subreddit/Processed/cv/xxy_posts_fold<k>.csv so the BERT and
Qwen runs can use the same ones.

Each fold is predicted by models trained on the other four, with the settings from
baselines_and_tf_idf_models.ipynb. Everything is seeded, so reruns give the same predictions.
"""

import sys
from pathlib import Path

import pandas as pd
from sklearn.dummy import DummyClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent.parent
LABELS = ["Sharing Info", "Seeking Info", "Asking for Opinions", "Research"]
TARGET = "self_labeled_what"


def tfidf(classifier):
    return Pipeline([("tfidf", TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=5000)),
                     ("classifier", classifier)])


MODELS = {
    "majority_baseline": lambda: DummyClassifier(strategy="most_frequent"),
    "stratified_baseline": lambda: DummyClassifier(strategy="stratified", random_state=42),
    "logistic_regression": lambda: tfidf(LogisticRegression(max_iter=1000, class_weight="balanced")),
    "linear_svm": lambda: tfidf(LinearSVC(class_weight="balanced", random_state=42)),
}


def make_folds(data):
    data = data[data[TARGET].isin(LABELS)].copy()
    data = data[data["model_text"] != ""].reset_index(drop=True)
    splitter = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    return [data.iloc[index] for _, index in splitter.split(data, data[TARGET])]


def kallmann_folds(repo):
    folder = repo / "Kallmann_Syndrome_Subreddit" / "Processed"
    data = pd.read_csv(folder / "kallmann_syndrome_posts_clean.csv")
    data["model_text"] = data["clean_text"].fillna("").astype(str).str.strip()
    folds = make_folds(data)
    for k, fold in enumerate(folds, 1):
        path = folder / "cv" / f"kallmann_syndrome_posts_fold{k}.csv"
        if path.exists() and list(pd.read_csv(path)["id"]) != list(fold["id"]):
            sys.exit(f"Fold {k} differs from {path}")
    return folds


def xxy_folds(repo, write):
    folder = repo / "XXY_Subreddit" / "Processed"
    labeled = pd.concat([pd.read_csv(folder / f"xxy_posts_{part}.csv") for part in ("train", "test")])
    data = pd.read_csv(folder / "xxy_posts_clean.csv")[["id"]].merge(
        labeled[["id", TARGET, "model_text"]], on="id", how="inner")
    data["model_text"] = data["model_text"].fillna("").astype(str).str.strip()
    folds = make_folds(data)
    if write:
        (folder / "cv").mkdir(exist_ok=True)
        rows = labeled.set_index("id")
        for k, fold in enumerate(folds, 1):
            rows.loc[fold["id"]].reset_index().to_csv(folder / "cv" / f"xxy_posts_fold{k}.csv", index=False)
    return folds


def predict(folds):
    out = []
    for k, test in enumerate(folds, 1):
        train = pd.concat([fold for j, fold in enumerate(folds, 1) if j != k], ignore_index=True)
        result = test[["id", "model_text", TARGET]].copy()
        result.insert(1, "fold", k)
        for name, make in MODELS.items():
            result[f"pred_{name}"] = make().fit(train["model_text"], train[TARGET]).predict(test["model_text"])
        out.append(result)
    return pd.concat(out, ignore_index=True)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        sys.exit(__doc__)
    repo = Path(args[0]).expanduser().resolve()
    for name, folds in (("kallmann_syndrome", kallmann_folds(repo)),
                        ("xxy", xxy_folds(repo, "--write-xxy-folds" in sys.argv))):
        path = ROOT / "data" / "predictions" / f"{name}_cv_baseline_predictions.csv"
        predictions = predict(folds)
        predictions.to_csv(path, index=False)
        print(f"Wrote {path.relative_to(ROOT)} ({len(predictions)} posts, folds of {[len(f) for f in folds]})")


if __name__ == "__main__":
    main()
