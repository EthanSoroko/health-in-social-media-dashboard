"""Rebuild the labeled CSVs in data/labeled/ from the team repo's processed files.

Every community uses the team's current processing (posts and comments of at least 5 words):
    posts      <prefix>_posts_train.csv + <prefix>_posts_test.csv, every labeled post, with the team's
               single poster type (self_labeled_who) and post type (self_labeled_what)
    comments   <prefix>_comments_clean.csv, every comment, with the commenter and comment types of the
               850 labeled comments carried over by id from the existing CSV in data/labeled/
               (those labels exist only here)

The CSVs keep their columns. Then rebuild the JSON files:
    python3 scripts/build_labeled_data.py kallmann_syndrome
    python3 scripts/build_labeled_data.py XXY

Usage:
    python3 scripts/build_labeled_csvs.py /path/to/HealthInSocialMedia
"""

import csv
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LABELED_DIR = ROOT / "data" / "labeled"

# Dashboard folder name -> (folder in the team repo, file name prefix)
COMMUNITIES = {
    "kallmann_syndrome": ("Kallmann_Syndrome_Subreddit/Processed", "kallmann_syndrome"),
    "XXY": ("XXY_Subreddit/Processed", "xxy"),
}

# Columns after "body" in the team's comment CSVs, in order
COMMENT_COLUMNS_AFTER_BODY = ["clean_text", "lemma_text", "n_words", "n_sentences", "score", "post_id", "parent_id", "permalink"]


def read_csv(path):
    if not path.exists():
        sys.exit(f"Missing {path}")
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        return reader.fieldnames, list(reader)


def write_csv(path, fields, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def join_split_rows(rows):
    """A bare line break in a comment body can split it over two rows, the second starting with the
    rest of the body and the other columns shifted left. Join them back into one comment."""
    joined, i = [], 0
    while i < len(rows):
        row = rows[i]
        if row.get("clean_text") is None and i + 1 < len(rows):
            rest = list(rows[i + 1].values())
            row = {**row, "body": row["body"] + "\n" + rest[0], **dict(zip(COMMENT_COLUMNS_AFTER_BODY, rest[1:]))}
            print(f"  joined comment {row['id']}, split over two rows")
            i += 1
        joined.append(row)
        i += 1
    return joined


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    team = Path(sys.argv[1])

    for name, (folder, prefix) in COMMUNITIES.items():
        posts_path = LABELED_DIR / f"r_{name} Posts Labeled.csv"
        comments_path = LABELED_DIR / f"r_{name} Comments Labeled (850).csv"

        fields, _ = read_csv(posts_path)
        posts = []
        for part in ("train", "test"):
            posts += read_csv(team / folder / f"{prefix}_posts_{part}.csv")[1]
        for post in posts:
            post["author_label"], post["post_label"] = post["self_labeled_who"], post["self_labeled_what"]
        posts.sort(key=lambda post: post["created_iso"])

        fields_comments, existing = read_csv(comments_path)
        labels = {row["id"]: (row["author_label"], row["post_label"])
                  for row in existing if row["author_label"].strip() or row["post_label"].strip()}
        comments = join_split_rows(read_csv(team / folder / f"{prefix}_comments_clean.csv")[1])
        for comment in comments:
            comment["author_label"], comment["post_label"] = labels.get(comment["id"], ("", ""))
        missing = set(labels) - {comment["id"] for comment in comments}
        if missing:
            sys.exit(f"{name}: {len(missing)} labeled comments aren't in the team's comments, for example "
                     f"{sorted(missing)[:5]}; nothing written")

        write_csv(posts_path, fields, posts)
        write_csv(comments_path, fields_comments, comments)
        print(f"{name}: {len(posts)} posts, {len(comments)} comments ({len(labels)} labeled)")


if __name__ == "__main__":
    main()
