"""Build data/topics/topics.json (Topics Across Communities on compare.html) from BERTopic results.

Reads:
    data/topics/bertopic_merge_free_topic_results.csv   one BERTopic model fit on both communities,
                                                        copied unchanged from the team's analysis repo
    data/topics/topic_labels.csv                        short label per topic (columns: topic, label)
    data/subreddits.json                                community names and display names

The results CSV has one row per topic with each community's share of held-out posts and comments
(<prefix>_share), the difference "diff" (second community minus first, from a regression adjusted
for length and post vs. comment) with a 90% confidence interval, a category ("more <prefix>",
"shared", "inconclusive", or "outlier" for topic -1) and the topic's keywords in "name".

"shared" topics are shown with the inconclusive ones: the CSV's "shared" category comes from the
difference test (within ±1 point), but no topic passes the ratio equivalence test (q_ratio_equiv),
so none was shown to be discussed at equal rates. topics.json counts the topics that do pass
(equal_rate_topics), so the page's note stays right if the results change.

Usage:
    python3 scripts/build_topics.py           write data/topics/topics.json
    python3 scripts/build_topics.py --check   report whether the file on disk is up to date
"""

import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOPICS_DIR = ROOT / "data" / "topics"
RESULTS = TOPICS_DIR / "bertopic_merge_free_topic_results.csv"
LABELS = TOPICS_DIR / "topic_labels.csv"
OUTPUT = TOPICS_DIR / "topics.json"

# Column prefix in the results CSV → community name in data/subreddits.json. "diff" is the
# second community's share minus the first's.
COMMUNITIES = {"kallmann": "kallmann_syndrome", "xxy": "XXY"}
# CSV categories shown in another group
MERGED_CATEGORIES = {"shared": "inconclusive"}
# A topic counts as discussed at equal rates if its ratio equivalence q-value is below this
EQUIVALENCE_Q = 0.05


def read_csv(path):
    if not path.exists():
        sys.exit(f"Missing {path.relative_to(ROOT)}")
    with path.open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def build():
    display = {s["name"]: s["display_name"] for s in json.loads((ROOT / "data" / "subreddits.json").read_text())}
    missing = [name for name in COMMUNITIES.values() if name not in display]
    if missing:
        sys.exit(f"Not in data/subreddits.json: {', '.join(missing)}")
    labels = {int(row["topic"]): row["label"].strip() for row in read_csv(LABELS)}
    prefixes = list(COMMUNITIES)

    # Groups in display order: "more in" each community, then inconclusive
    groups = [{"category": f"more {row_prefix}", "title": f"More in {display[name]}"}
              for row_prefix, name in COMMUNITIES.items()]
    groups += [{"category": "inconclusive", "title": "Inconclusive"}]
    by_category = {group["category"].lower(): group for group in groups}
    for group in groups:
        group["topics"] = []

    outlier_share = None
    equal_rate_topics = 0
    for row in read_csv(RESULTS):
        topic = int(row["topic"])
        shares = {COMMUNITIES[prefix]: float(row[f"{prefix}_share"]) for prefix in prefixes}
        if topic == -1:
            outlier_share = shares
            continue
        category = row["category"].strip().lower()
        group = by_category.get(MERGED_CATEGORIES.get(category, category))
        if group is None:
            sys.exit(f"Topic {topic}: unknown category {row['category']!r}")
        if topic not in labels:
            sys.exit(f"Topic {topic}: no label in {LABELS.relative_to(ROOT)}")
        group["topics"].append({
            "topic": topic,
            "label": labels[topic],
            "keywords": row["name"].split("_")[1:],
            "shares": shares,
            "diff": float(row["diff"]),
            "ci90": [float(row["ci90_low"]), float(row["ci90_high"])],
        })
        if row["q_ratio_equiv"].strip() and float(row["q_ratio_equiv"]) < EQUIVALENCE_Q:
            equal_rate_topics += 1

    for group in groups:
        group["topics"].sort(key=lambda topic: abs(topic["diff"]), reverse=True)
    return {
        "communities": list(COMMUNITIES.values()),
        "diff": {"minuend": COMMUNITIES[prefixes[1]], "subtrahend": COMMUNITIES[prefixes[0]]},
        "outlier_share": outlier_share,
        "equal_rate_topics": equal_rate_topics,
        "groups": [group for group in groups if group["topics"]],
    }


def main():
    built = build()
    text = json.dumps(built, indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else None
        print(f"{OUTPUT.relative_to(ROOT)}: {'identical' if current == text else 'differs'}")
        return
    OUTPUT.write_text(text, encoding="utf-8")
    counts = ", ".join(f"{group['title']}: {len(group['topics'])}" for group in built["groups"])
    print(f"Wrote {OUTPUT.relative_to(ROOT)} ({counts})")


if __name__ == "__main__":
    main()
