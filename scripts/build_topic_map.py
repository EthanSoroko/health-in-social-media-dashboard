"""Build data/topic_map.json (the Topic Map on models.html) from a CSV of topic-model coordinates.

The CSV needs the columns id, x, y and topic (in any order; other columns are ignored). An
optional label column (label or topic_label) names the topics; without it, labels come from
data/topics/topic_labels.csv if that file exists. Topic -1 means "fit no topic".

Each id is looked up in every ready community's posts.json and comments.json (data/subreddits/),
which gives its community and whether it's a post or a comment. Ids that aren't found are left
out and counted in the output.

scripts/build_models.py runs this automatically for a CSV with these columns in data/predictions/,
so you normally don't run it yourself.

Usage:
    python3 scripts/build_topic_map.py <coordinates.csv> [--data-dir DIR]

--data-dir reads and writes DIR instead of data/ (used to test with files outside the repo).
"""

import csv
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NO_TOPIC = -1


def find_column(fields, names):
    """The first of `names` among the CSV's columns (case and spacing ignored), or None."""
    by_key = {field.strip().lower(): field for field in fields}
    return next((by_key[name] for name in names if name in by_key), None)


def strip_prefix(value):
    """Reddit ids may carry a type prefix: "t3_44k46b" (post) or "t1_czr1cok" (comment)."""
    value = value.strip()
    return value.split("_", 1)[1] if value[:3] in ("t1_", "t3_") else value


def load_items(data_dir):
    """id → (community name, "post" or "comment") for every ready community's posts and comments."""
    subreddits = json.loads((data_dir / "subreddits.json").read_text(encoding="utf-8"))
    items = {}
    for subreddit in (s for s in subreddits if s.get("ready")):
        folder = data_dir / "subreddits" / subreddit["name"]
        for file_name, key, kind in (("posts.json", "posts", "post"), ("comments.json", "comments", "comment")):
            path = folder / file_name
            if path.exists():
                for item in json.loads(path.read_text(encoding="utf-8")).get(key, []):
                    if item.get("id"):
                        items[item["id"]] = (subreddit["name"], kind)
    return items


def read_labels(data_dir):
    path = data_dir / "topics" / "topic_labels.csv"
    if not path.exists():
        return {}
    with path.open(encoding="utf-8-sig", newline="") as file:
        return {int(row["topic"]): row["label"].strip() for row in csv.DictReader(file)}


def build(csv_path, data_dir, log=print):
    """Write data_dir/topic_map.json from csv_path. Returns the number of points written."""
    with Path(csv_path).open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        fields = reader.fieldnames or []
        rows = list(reader)
    columns = {name: find_column(fields, [name]) for name in ("id", "x", "y", "topic")}
    missing = [name for name, column in columns.items() if column is None]
    if missing:
        raise ValueError(f"{csv_path}: missing column(s) {', '.join(missing)} (found: {', '.join(fields)})")
    label_column = find_column(fields, ["label", "topic_label"])

    items = load_items(data_dir)
    points, not_found, bad = [], 0, 0
    csv_labels = {}
    for row in rows:
        item_id = strip_prefix(row[columns["id"]])
        if item_id not in items:
            not_found += 1
            continue
        try:
            x, y, topic = float(row[columns["x"]]), float(row[columns["y"]]), int(float(row[columns["topic"]]))
        except ValueError:
            bad += 1
            continue
        community, kind = items[item_id]
        points.append([item_id, community, kind, round(x, 4), round(y, 4), topic])
        if label_column and row[label_column].strip():
            csv_labels.setdefault(topic, row[label_column].strip())

    if not points:
        raise ValueError(f"{csv_path}: none of the {len(rows)} ids are in posts.json or comments.json")

    if label_column:
        labels, label_source = csv_labels, f"the {label_column} column"
    else:
        labels, label_source = read_labels(data_dir), "data/topics/topic_labels.csv (check they match this topic model)"
    counts = Counter(point[5] for point in points)
    topics = [{"topic": topic,
               "label": "No topic" if topic == NO_TOPIC else labels.get(topic, f"Topic {topic}"),
               "count": counts[topic]}
              for topic in sorted(counts)]

    output = data_dir / "topic_map.json"
    lines = ["{",
             f'  "columns": {json.dumps(["id", "community", "type", "x", "y", "topic"])},',
             f'  "topics": {json.dumps(topics, ensure_ascii=False)},',
             '  "points": [',
             ",\n".join("    " + json.dumps(point, ensure_ascii=False) for point in points),
             "  ]",
             "}"]
    output.write_text("\n".join(lines) + "\n", encoding="utf-8")

    by_place = Counter((point[1], point[2]) for point in points)
    unlabeled = [t["topic"] for t in topics if t["label"].startswith("Topic ")]
    log(f"Topic map: {csv_path}")
    log(f"  {len(rows)} rows; {len(points)} placed, {not_found} ids not in posts.json or comments.json"
        + (f", {bad} rows with a bad x, y or topic" if bad else ""))
    for (community, kind), count in sorted(by_place.items()):
        log(f"  {community}: {count} {kind}s")
    log(f"  {len(topics)} topics (incl. no topic: {counts.get(NO_TOPIC, 0)} points); labels from {label_source}")
    if unlabeled:
        log(f"  WARNING: no label for topic(s) {', '.join(map(str, unlabeled))}; shown as 'Topic N'")
    log(f"  Wrote {output}")
    return len(points)


def set_index_flag(data_dir):
    """Tell the Models page the map exists (data/models/index.json is written by build_models.py)."""
    index_path = data_dir / "models" / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"results": []}
    index["topic_map"] = True
    index_path.parent.mkdir(parents=True, exist_ok=True)
    index_path.write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    args = sys.argv[1:]
    data_dir = ROOT / "data"
    if "--data-dir" in args:
        position = args.index("--data-dir")
        data_dir = Path(args[position + 1]).resolve()
        del args[position:position + 2]
    if len(args) != 1:
        sys.exit(__doc__)
    try:
        build(args[0], data_dir)
    except ValueError as error:
        sys.exit(f"ERROR: {error}")
    set_index_flag(data_dir)


if __name__ == "__main__":
    main()
