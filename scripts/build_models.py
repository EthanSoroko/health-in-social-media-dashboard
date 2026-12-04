"""Build the Models page data (data/models/) from the team's prediction CSVs in data/predictions/.

    python3 scripts/build_models.py

Every result on the Models page comes from 5-fold cross-validation. Reads every CSV in
data/predictions/:
  - Cross-validated prediction files: one row per post or comment, each predicted by a model
    trained on the other folds, with a fold column (fold, cv_fold, fold_id or kfold), such as
    qwen_few_shot_cv_predictions.csv from the team's notebooks or the files written by
    scripts/cv_baselines.py. Column names may vary: the script finds the id column, the text
    column, the fold column, the actual label column and one prediction column per model, and
    prints what it found. A file without a fold column (an 80/20 test split) is skipped.
  - A topic map CSV (columns id, x, y, topic), passed to scripts/build_topic_map.py.

Each file's rows are matched to a community and to posts or comments by their ids (or, for a
file without ids, by their text, using the ids in the other files). For each community and task
(posts, comments) with predictions it writes:
    data/models/<community>/<task>/predictions.json    Actual vs. Predicted chart, confusion matrix
    data/models/<community>/<task>/model_results.json  mean and standard deviation across folds of accuracy,
                                                       macro precision/recall/F1, and the number of posts
and data/models/index.json, which tells the page what exists. data/models/ is rebuilt each run.

Each metric is computed per fold (macro averages over that fold's labels, like the notebooks)
and reported as the mean and sample standard deviation across folds.

Results entered by hand in data/model_results.json (cross-validated means, with optional standard
deviations) are kept for models without prediction files. When a model has both, the numbers
computed from its predictions are used, and any that differ from the hand-entered ones by more
than 0.005 are printed.

Options:
    --data-dir DIR   read and write DIR instead of data/ (to test with files outside the repo)
"""

import csv
import hashlib
import json
import re
import shutil
import sys
from collections import Counter, defaultdict
from pathlib import Path

import build_topic_map

ROOT = Path(__file__).resolve().parent.parent

# Display names, in table order. Any other model is added after these.
MODEL_ORDER = [
    "Majority-class baseline",
    "Stratified random baseline",
    "TF-IDF + LR",
    "TF-IDF + SVM",
    "DistilBERT (max 256)",
    "DistilBERT (max 512)",
    "Qwen3-4B few-shot",
]
TASKS = {"posts": {"label": "Post type", "noun": "post"}, "comments": {"label": "Comment type", "noun": "comment"}}
METRICS = ["accuracy", "macro_f1", "macro_precision", "macro_recall"]
TOLERANCE = 0.005

# Column names the notebooks use, most likely first (compared in lower case)
ID_COLUMNS = ["id", "comment_id", "post_id", "name"]
TEXT_COLUMNS = ["model_text", "text", "clean_text", "body", "selftext", "title"]
FOLD_COLUMNS = ["fold", "cv_fold", "fold_id", "kfold"]
ACTUAL_COLUMNS = ["actual_label", "actual", "true_label", "label", "y_true", "gold", "self_labeled_what", "labeled_what", "what"]

warnings = []


def warn(message):
    warnings.append(message)
    print(f"  WARNING: {message}")


def normalize(text):
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower()).split())


def strip_prefix(value):
    value = value.strip()
    return value.split("_", 1)[1] if value[:3] in ("t1_", "t3_") else value


def find_column(fields, names):
    by_key = {field.strip().lower(): field for field in fields}
    return next((by_key[name] for name in names if name in by_key), None)


def is_prediction_column(field):
    key = field.strip().lower()
    return key.startswith("pred") or key.endswith("_pred") or key.endswith("_prediction") or "predicted" in key


def model_name(column, file_name):
    """Display name for a prediction column, and a note if it had to be guessed."""
    text = f"{file_name} {column}".lower()
    col = column.lower()
    if "qwen" in text:
        return "Qwen3-4B few-shot", None
    if "bert" in text:
        if "256" in text:
            return "DistilBERT (max 256)", None
        if "512" in text:
            return "DistilBERT (max 512)", None
        return "DistilBERT (max 512)", ("no max length in the file name, so assumed 512 (the notebook's MAX_LENGTH); "
                                        "put 256 or 512 in the file name to say which run it is")
    if "logistic" in col or re.search(r"(^|_)lr($|_)", col):
        return "TF-IDF + LR", None
    if "svm" in col:
        return "TF-IDF + SVM", None
    if "majority" in col or "most_frequent" in col:
        return "Majority-class baseline", None
    if "stratified" in col or "random" in col:
        return "Stratified random baseline", None
    name = re.sub(r"^pred(icted|iction)?_?", "", col).replace("_", " ").strip() or column
    return name, f"model not recognized, so it's shown as '{name}'"


def test_set_id(keys):
    return hashlib.sha1("\n".join(sorted(keys)).encode()).hexdigest()[:12]


def scores(actual, predicted):
    """Accuracy and macro precision/recall/F1 over the actual labels (like the notebooks: labels
    = the test set's labels, zero_division = 0; a prediction outside them, e.g. INVALID, is wrong)."""
    keys = list(actual)
    labels = sorted(set(actual.values()))
    per_label = []
    for label in labels:
        tp = sum(actual[k] == label and predicted[k] == label for k in keys)
        predicted_count = sum(predicted[k] == label for k in keys)
        actual_count = sum(actual[k] == label for k in keys)
        precision = tp / predicted_count if predicted_count else 0.0
        recall = tp / actual_count if actual_count else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_label.append((precision, recall, f1))
    mean = lambda index: sum(values[index] for values in per_label) / len(per_label)
    return {
        "accuracy": sum(actual[k] == predicted[k] for k in keys) / len(keys),
        "macro_f1": mean(2),
        "macro_precision": mean(0),
        "macro_recall": mean(1),
    }


def cv_scores(model):
    """Mean and sample standard deviation across folds of each metric, and the number of folds."""
    by_fold = defaultdict(list)
    for key, fold in model["folds"].items():
        by_fold[fold].append(key)
    per_fold = [scores({k: model["actual"][k] for k in keys}, {k: model["predicted"][k] for k in keys})
                for keys in by_fold.values()]
    count = len(per_fold)
    mean = {metric: sum(s[metric] for s in per_fold) / count for metric in METRICS}
    std = {metric: (sum((s[metric] - mean[metric]) ** 2 for s in per_fold) / (count - 1)) ** 0.5 if count > 1 else 0.0
           for metric in METRICS}
    return mean, std, count


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        return reader.fieldnames or [], list(reader)


def load_communities(data_dir):
    subreddits = json.loads((data_dir / "subreddits.json").read_text(encoding="utf-8"))
    communities = []
    for subreddit in (s for s in subreddits if s.get("ready")):
        folder = data_dir / "subreddits" / subreddit["name"]
        posts_file = json.loads((folder / "posts.json").read_text(encoding="utf-8"))
        comments_path = folder / "comments.json"
        comments_file = json.loads(comments_path.read_text(encoding="utf-8")) if comments_path.exists() else {}
        posts, comments = posts_file.get("posts", []), comments_file.get("comments", [])
        communities.append({
            **subreddit,
            "ids": {"posts": {p["id"] for p in posts if p.get("id")}, "comments": {c["id"] for c in comments}},
            "dates": {**{p["id"]: p["date"] for p in posts if p.get("id")}, **{c["id"]: c["date"] for c in comments}},
            "order": {"posts": posts_file.get("what_order", []), "comments": comments_file.get("what_order", [])},
            # For files without ids: a post's title and the start of its text, normalized
            "post_texts": [(p["id"], normalize(p.get("title", "")), normalize(p.get("snippet", "").rstrip("…"))[:60])
                           for p in posts if p.get("id")],
        })
    return communities


def match_text(text, communities):
    """Post id whose title (and opening text) starts this text, if exactly one matches."""
    norm = normalize(text)
    found = [post_id for community in communities for post_id, title, start in community["post_texts"]
             if len(title) >= 8 and norm.startswith(title) and (not start or start[:30] in norm)]
    return found[0] if len(found) == 1 else None


def read_prediction_file(path, communities, text_to_id, groups):
    fields, rows = read_csv(path)
    print(f"\n{path.parent.name}/{path.name} ({len(rows)} rows)")
    if not rows:
        warn(f"{path.name} is empty; skipped")
        return
    id_column = find_column(fields, ID_COLUMNS)
    text_column = find_column(fields, TEXT_COLUMNS)
    fold_column = find_column(fields, FOLD_COLUMNS)
    prediction_columns = [f for f in fields if is_prediction_column(f)]
    print(f"  id column: {id_column or 'none'}; text column: {text_column or 'none'}; fold column: {fold_column or 'none'}")
    if not prediction_columns:
        print("  no prediction columns; used only to look up ids by text")
        return
    if not fold_column:
        warn(f"{path.name}: no fold column, so not cross-validated; skipped (the Models page shows 5-fold CV results only)")
        return

    # Each row's key: its post or comment id, else (no id column) its text looked up in the
    # other files' ids, else a post whose title it starts with, else a hash of the text
    keys, by_text, by_title = [], 0, 0
    for row in rows:
        if id_column and row[id_column].strip():
            keys.append(strip_prefix(row[id_column]))
        elif text_column and normalize(row[text_column]) in text_to_id:
            keys.append(text_to_id[normalize(row[text_column])])
            by_text += 1
        elif text_column and (post_id := match_text(row[text_column], communities)):
            keys.append(post_id)
            by_title += 1
        elif text_column:
            keys.append("text:" + hashlib.sha1(normalize(row[text_column]).encode()).hexdigest()[:12])
        else:
            keys.append(f"row:{len(keys)}")
    if by_text or by_title:
        print(f"  no ids, so matched {by_text} rows by text to ids in the other files"
              + (f" and {by_title} by post title" if by_title else ""))

    # Community and task: wherever most of the ids are found
    counts = Counter()
    for community in communities:
        for task in TASKS:
            counts[(community["name"], task)] = sum(key in community["ids"][task] for key in keys)
    (best, found), = counts.most_common(1) or [((None, None), 0)]
    if found < len(rows) / 2:
        lower = path.name.lower()
        hinted = [c["name"] for c in communities if c["name"].lower() in lower or c["name"].lower().split("_")[0] in lower]
        if len(hinted) != 1:
            warn(f"{path.name}: only {found} of {len(rows)} rows match a community's posts or comments, "
                 "and the file name doesn't name one; skipped")
            return
        best = (hinted[0], "comments" if "comment" in lower else "posts")
        warn(f"{path.name}: only {found} of {len(rows)} rows match posts or comments; using the file name: "
             f"{best[0]} {best[1]}")
    community = next(c for c in communities if c["name"] == best[0])
    task = best[1]
    print(f"  {community['display_name']} {task}: {counts[best]} of {len(rows)} rows found in {task.replace('posts', 'posts.json').replace('comments', 'comments.json')}")
    missing_dates = sum(key not in community["dates"] for key in keys)
    if missing_dates:
        warn(f"{path.name}: {missing_dates} rows aren't in {community['name']}'s {task}; "
             "they count in the scores but not in the chart's date range")

    group = groups[(community["name"], task)]
    for column in prediction_columns:
        lower = column.lower()
        if "who" in lower:
            print(f"  {column}: poster type predictions; skipped (the page shows post and comment type)")
            continue
        base = re.sub(r"^pred(icted|iction)?_", "", column, flags=re.I)
        actual_column = (find_column(fields, [base.lower()]) if base != column else None) or \
            next((f for f in (find_column(fields, [name]) for name in ACTUAL_COLUMNS) if f and not is_prediction_column(f)), None)
        if not actual_column:
            warn(f"{path.name}: no actual label column for {column}; skipped")
            continue
        name, note = model_name(column, path.name)
        print(f"  {name}: actual = {actual_column}, predicted = {column}")
        if note:
            warn(f"{path.name}, {column}: {note}")
        if name in group:
            warn(f"{name} is in both {group[name]['file']} and {path.name}; using {path.name}")
        actual, predicted, folds = {}, {}, {}
        for key, row in zip(keys, rows):
            if row[actual_column].strip():
                actual[key] = row[actual_column].strip()
                predicted[key] = row[column].strip() or "(blank)"
                folds[key] = row[fold_column].strip()
        group[name] = {"file": path.name, "actual": actual, "predicted": predicted, "folds": folds}


def model_sort_key(name):
    return (MODEL_ORDER.index(name), "") if name in MODEL_ORDER else (len(MODEL_ORDER), name)


def main():
    args = sys.argv[1:]
    data_dir = ROOT / "data"
    if "--data-dir" in args:
        position = args.index("--data-dir")
        data_dir = Path(args[position + 1]).resolve()
        del args[position:position + 2]
    if args:
        sys.exit(__doc__)
    input_dir = data_dir / "predictions"
    out_dir = data_dir / "models"

    communities = load_communities(data_dir)
    files = sorted(input_dir.glob("*.csv")) if input_dir.exists() else []
    print(f"Reading {input_dir} ({len(files)} CSV files)")

    # Topic map CSVs (id, x, y, topic) go to build_topic_map.py; the rest are prediction files
    prediction_files, map_files = [], []
    for path in files:
        fields, _ = read_csv(path)
        keys = {field.strip().lower() for field in fields}
        (map_files if {"id", "x", "y", "topic"} <= keys else prediction_files).append(path)

    # Text → id from every file that has both, so files without ids can be matched
    text_to_id = {}
    for path in prediction_files:
        fields, rows = read_csv(path)
        id_column, text_column = find_column(fields, ID_COLUMNS), find_column(fields, TEXT_COLUMNS)
        if id_column and text_column:
            for row in rows:
                text_to_id.setdefault(normalize(row[text_column]), strip_prefix(row[id_column]))

    groups = defaultdict(dict)
    for path in prediction_files:
        read_prediction_file(path, communities, text_to_id, groups)

    # Hand-entered results: {"tasks": {task: [{"name", "results": {community: {n, metrics}}}]}}
    hand_path = data_dir / "model_results.json"
    hand = json.loads(hand_path.read_text(encoding="utf-8")).get("tasks", {}) if hand_path.exists() else {}

    shutil.rmtree(out_dir, ignore_errors=True)
    index = {"model_order": MODEL_ORDER, "tasks": TASKS, "results": [], "topic_map": False}
    print()
    for community in communities:
        for task in TASKS:
            models = groups.get((community["name"], task), {})
            hand_models = {m["name"]: m["results"][community["name"]]
                           for m in hand.get(task, []) if community["name"] in m.get("results", {})}
            predictions = None
            rows = []
            if models:
                # Chart and confusion matrix items: one per post or comment in any model's test set
                order = community["order"][task]
                actual_all = {}
                for model in models.values():
                    for key, label in model["actual"].items():
                        if actual_all.setdefault(key, label) != label:
                            warn(f"{community['name']} {task}: {key} has actual label {actual_all[key]!r} in one file "
                                 f"and {label!r} in another")
                names = sorted(models, key=model_sort_key)
                categories = order + sorted(set(actual_all.values()) - set(order))
                items = sorted(([key if not key.startswith(("text:", "row:")) else None,
                                 community["dates"].get(key), actual_all[key],
                                 *[models[name]["predicted"].get(key) for name in names]]
                                for key in actual_all), key=lambda item: item[1] or "")
                predictions = {"categories": categories, "items": items, "legacy": False, "models": []}
                test_sets = {}
                for name in names:
                    model = models[name]
                    test_set = test_set_id(model["actual"])
                    test_sets.setdefault(test_set, []).append(name)
                    predictions["models"].append({"name": name, "n": len(model["actual"]), "test_set": test_set})
                    mean, std, fold_count = cv_scores(model)
                    if fold_count != 5:
                        warn(f"{community['display_name']} {task}, {name}: {fold_count} folds in {model['file']} (expected 5)")
                    rows.append({"name": name, "source": "predictions", "file": model["file"],
                                 "n": len(model["actual"]), "folds": fold_count, "test_set": test_set,
                                 **{k: round(v, 6) for k, v in mean.items()},
                                 "std": {k: round(v, 6) for k, v in std.items()}})
                if len(test_sets) > 1:
                    sets = "; ".join(f"{', '.join(n)}: {len(models[n[0]]['actual'])} {task}" for n in test_sets.values())
                    warn(f"{community['display_name']} {task}: models were tested on different {task} ({sets})")

            # Hand-entered results: compare with computed ones, keep the rest
            for name, values in hand_models.items():
                computed = next((row for row in rows if row["name"] == name), None)
                if computed:
                    for metric in METRICS:
                        if metric in values and abs(values[metric] - computed[metric]) > TOLERANCE:
                            print(f"  {community['display_name']} {task}, {name}: {metric} is {computed[metric]:.3f} "
                                  f"from the predictions, {values[metric]:.3f} in model_results.json (using {computed[metric]:.3f})")
                else:
                    rows.append({"name": name, "source": "hand-entered", "n": values.get("n"),
                                 "folds": values.get("folds"), "test_set": None,
                                 **{metric: values[metric] for metric in METRICS if metric in values},
                                 "std": {metric: sd for metric, sd in values.get("std", {}).items() if metric in METRICS}})
            if not rows and not predictions:
                continue
            rows.sort(key=lambda row: model_sort_key(row["name"]))

            folder = out_dir / community["name"] / task
            folder.mkdir(parents=True, exist_ok=True)
            sizes = Counter(row["n"] for row in rows if row.get("n"))
            results = {"community": community["name"], "task": task, **TASKS[task],
                       "n": sizes.most_common(1)[0][0] if sizes else None, "models": rows}
            (folder / "model_results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            if predictions:
                lines = ["{"] + [f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}," for k, v in predictions.items() if k != "items"]
                lines += ['  "items": [', ",\n".join("    " + json.dumps(item, ensure_ascii=False) for item in predictions["items"]), "  ]", "}"]
                (folder / "predictions.json").write_text("\n".join(lines) + "\n", encoding="utf-8")
            index["results"].append({"community": community["name"], "task": task, "predictions": bool(predictions),
                                     "legacy": bool(predictions and predictions["legacy"]),
                                     "chart_models": [m["name"] for m in predictions["models"]] if predictions else []})

            print(f"{community['display_name']}, {task}" + (f" ({results['n']} {task}, 5-fold CV)" if results["n"] else ""))
            print(f"  {'model (mean ± sd across folds)':<31}{'n':>5}{'acc':>14}{'F1':>14}{'prec':>14}{'recall':>14}  source")
            fmt = lambda row, k: (f"{row[k]:>7.3f} ± {row['std'][k]:.3f}" if k in row.get("std", {}) else
                                  f"{row[k]:>7.3f}" + " " * 7 if row.get(k) is not None else f"{'—':>14}")
            for row in rows:
                print(f"  {row['name']:<31}{row.get('n') or '—':>5}{fmt(row, 'accuracy')}{fmt(row, 'macro_f1')}"
                      f"{fmt(row, 'macro_precision')}{fmt(row, 'macro_recall')}  {row.get('file', row['source'])}")
            if predictions:
                print(f"  chart: {', '.join(m['name'] for m in predictions['models'])}")

    # Topic map
    if len(map_files) > 1:
        warn(f"more than one topic map CSV ({', '.join(p.name for p in map_files)}); using {map_files[-1].name}")
    if map_files:
        print()
        try:
            build_topic_map.build(map_files[-1], data_dir)
        except ValueError as error:
            warn(str(error))
    index["topic_map"] = (data_dir / "topic_map.json").exists()

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "index.json").write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nWrote {out_dir}/ ({len(index['results'])} community/task results"
          f"{', topic map' if index['topic_map'] else ', no topic map yet'})")
    print(f"{len(warnings)} warning(s)" + (": see WARNING lines above" if warnings else ""))


if __name__ == "__main__":
    main()
