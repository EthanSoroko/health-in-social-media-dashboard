"""Build data/subreddits/<subreddit>/posts.json, comments.json and summary.json from the labeled CSV exports.

Reads the two CSVs for one community from data/labeled/:
    r_<subreddit> Posts Labeled.csv            every post, with poster type (author_label) and post type (post_label)
    r_<subreddit> Comments Labeled (850).csv   every comment; a sample of 850 has commenter and comment types

Every post is kept. Some link posts have no Reddit metadata; they get no "score" or "comments"
field. Every comment is kept too, including comments on posts that aren't in posts.json: they
count toward comment totals and the labeled sample, but can't be shown under a post.
summary.json holds the counts and dates the About page shows, so it doesn't have to load
comments.json. See data/README.md for the file formats.

Usage:
    python3 scripts/build_labeled_data.py <subreddit>              e.g. kallmann_syndrome or XXY
    python3 scripts/build_labeled_data.py <subreddit> --check      compare with the existing files instead of writing
"""

import calendar
import csv
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LABELED_DIR = ROOT / "data" / "labeled"
SUBREDDITS_DIR = ROOT / "data" / "subreddits"

# Legend and color order shared by every community, so a category keeps its color across them.
# Categories that aren't listed here are added after these, most common first.
WHO_ORDER = ["Patient", "Researcher", "Advocate", "Family Member", "Doctor", "Unknown"]
WHAT_ORDER = ["Sharing Info", "Seeking Info", "Asking for Opinions", "Research"]
COMMENT_WHAT_ORDER = [
    "Giving Info / Advice",
    "Sharing Experiences",
    "Asking Follow-up Question(s)",
    "Emotional Support",
    "Acknowledgement",
    "Other",
]

SNIPPET_LENGTH = 300


def write_json(path, header, list_key, items):
    """Write a JSON object with one list item per line, so diffs stay readable."""
    lines = ["{"]
    lines += [f"  {json.dumps(key)}: {json.dumps(value, ensure_ascii=False)}," for key, value in header.items()]
    lines.append(f"  {json.dumps(list_key)}: [")
    lines.append(",\n".join("    " + json.dumps(item, ensure_ascii=False) for item in items))
    lines += ["  ]", "}"]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def read_csv(path):
    if not path.exists():
        sys.exit(f"Missing {path.relative_to(ROOT)}")
    with path.open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def number(value):
    return int(float(value)) if value.strip() else None


def labels(value):
    """"Sharing Info, Asking for Opinions" -> ["Sharing Info", "Asking for Opinions"]."""
    return [label.strip() for label in value.split(",") if label.strip()]


def order_for(preferred, used):
    """The preferred order, followed by any other categories in use, most common first."""
    extra = [name for name, _ in Counter(used).most_common() if name not in preferred]
    return preferred + extra


def snippet(row):
    text = " ".join(row["selftext"].split())
    if not text:
        url = row["url"].strip()
        return f"[Link post] {url}" if url and url != row["permalink"] else ""
    return text if len(text) <= SNIPPET_LENGTH else text[:SNIPPET_LENGTH].rstrip() + "…"


def reddit_id(value):
    """Reddit ids may carry a type prefix: "t3_44k46b" (post) or "t1_czr1cok" (comment)."""
    return value.split("_", 1)[1] if value[:3] in ("t1_", "t3_") else value


def build_posts(rows):
    posts = []
    for row in rows:
        post = {
            "id": row["id"],
            "date": row["created_iso"][:10],
            "who": row["author_label"] or "Unknown",
            "what": labels(row["post_label"]),
            "title": row["title"],
            "snippet": snippet(row),
            "score": number(row["score"]),
            "comments": number(row["num_comments"]),
            "url": row["permalink"],
        }
        # Link posts without metadata: leave the fields out rather than guess
        posts.append({key: value for key, value in post.items() if value is not None})
    posts.sort(key=lambda post: post["date"])

    # The covered period runs from the first day of the first month to the last day of the last month
    year, month = map(int, posts[-1]["date"][:7].split("-"))
    start = posts[0]["date"][:7] + "-01"
    end = f"{posts[-1]['date'][:7]}-{calendar.monthrange(year, month)[1]:02d}"
    header = {
        "range": {"start": start, "end": end},
        "who_order": order_for(WHO_ORDER, [post["who"] for post in posts]),
        "what_order": order_for(WHAT_ORDER, [what for post in posts for what in post["what"]]),
    }
    return header, posts


def build_comments(rows):
    comments = []
    for row in rows:
        # parent_id "t3_..." is the post itself, so the comment is a direct reply
        parent = row["parent_id"].strip()
        comment = {
            "id": row["id"],
            "post_id": reddit_id(row["post_id"].strip()),
            "parent_id": reddit_id(parent) if parent.startswith("t1_") else None,
            "date": row["created_iso"][:10],
            "body": row["body"].strip(),
            "score": number(row["score"]),
        }
        # Only the labeled sample has commenter and comment types
        if row["author_label"].strip():
            comment["who"] = row["author_label"].strip()
        if labels(row["post_label"]):
            comment["what"] = labels(row["post_label"])
        comments.append(comment)
    comments.sort(key=lambda comment: comment["date"])
    header = {
        "who_order": order_for(WHO_ORDER, [comment["who"] for comment in comments if "who" in comment]),
        "what_order": order_for(COMMENT_WHAT_ORDER, [what for comment in comments for what in comment.get("what", [])]),
    }
    return header, comments


def summary(posts, comments):
    """Counts and first/last dates of the posts and comments (shown on the About page)."""
    dates = [post["date"] for post in posts] + [comment["date"] for comment in comments]
    return {
        "posts": len(posts),
        "comments": len(comments),
        "labeled_comments": sum("who" in comment or "what" in comment for comment in comments),
        "first_date": min(dates),
        "last_date": max(dates),
    }


def check(path, header, list_key, items):
    """Report how the built file differs from the one on disk (nothing is written)."""
    if not path.exists():
        print(f"{path.relative_to(ROOT)}: does not exist yet ({len(items)} {list_key} would be written)")
        return
    existing = json.loads(path.read_text(encoding="utf-8"))
    built = {**header, list_key: items}
    differences = [key for key in built if existing.get(key) != built[key]]
    if differences:
        print(f"{path.relative_to(ROOT)}: differs in {', '.join(differences)}")
    else:
        print(f"{path.relative_to(ROOT)}: identical")


def main():
    args = [arg for arg in sys.argv[1:] if arg != "--check"]
    if len(args) != 1:
        sys.exit(__doc__)
    subreddit = args[0]
    out_dir = SUBREDDITS_DIR / subreddit

    posts_header, posts = build_posts(read_csv(LABELED_DIR / f"r_{subreddit} Posts Labeled.csv"))
    comments_header, comments = build_comments(read_csv(LABELED_DIR / f"r_{subreddit} Comments Labeled (850).csv"))

    if "--check" in sys.argv:
        check(out_dir / "posts.json", posts_header, "posts", posts)
        check(out_dir / "comments.json", comments_header, "comments", comments)
        return

    write_json(out_dir / "posts.json", posts_header, "posts", posts)
    write_json(out_dir / "comments.json", comments_header, "comments", comments)
    (out_dir / "summary.json").write_text(json.dumps(summary(posts, comments), indent=2) + "\n", encoding="utf-8")
    post_ids = {post["id"] for post in posts}
    labeled = sum("what" in comment or "who" in comment for comment in comments)
    on_posts = sum(comment["post_id"] in post_ids for comment in comments)
    print(f"Wrote {len(posts)} posts ({posts_header['range']['start']} to {posts_header['range']['end']}) "
          f"and {len(comments)} comments ({labeled} labeled, {on_posts} on posts in posts.json) to "
          f"{out_dir.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
