# Dashboard data

The dashboard reads everything from this folder when the page loads. Adding a community
(subreddit) only takes data files: no code changes.

```
data/
  subreddits.json                  list of communities shown in the dropdown
  model_results.json               scores for the Model Performance table on the Models page (edited by hand)
  subreddits/
    kallmann_syndrome/
      posts.json                   required
      predictions.json             optional (the "Actual vs. Predicted" chart)
      comments.json                optional (the Comments view, "View comments" links, Comment Type comparison)
      summary.json                 counts and dates for the About page (written by scripts/build_labeled_data.py)
      test_predictions.csv         source for predictions.json (not read by the page)
    XXY/                           same files (no predictions yet)
  topics/
    bertopic_merge_free_topic_results.csv   BERTopic results, copied unchanged from the team's analysis repo
    topic_labels.csv               short label for each topic (columns: topic, label), edited by hand
    topics.json                    Topics Across Communities on compare.html (written by scripts/build_topics.py)
  labeled/                         labeled CSV exports, source for posts.json and comments.json (not read by the page)
```

The page loads its data with `fetch`, so serve it (`python3 -m http.server`) instead of opening
`index.html` directly.

## Adding a community, for example r/XXY

1. Create the folder `data/subreddits/XXY/`. The folder name must match `name` in step 3 exactly
   (case matters).
2. Add `posts.json` to it. Add `predictions.json` if you have model predictions, and
   `comments.json` if you have comments (formats below).
3. In `data/subreddits.json`, set `"ready": true` on its entry (or add an entry if it isn't listed):

   ```json
   {"name": "XXY", "display_name": "r/XXY", "ready": true, "predictions": false, "comments": true}
   ```

   | Field          | Meaning                                                                   |
   |----------------|---------------------------------------------------------------------------|
   | `name`         | Folder name under `data/subreddits/`                                      |
   | `display_name` | Shown in the dropdown, subtitles and the Compare Communities table        |
   | `ready`        | `false` lists it as "(coming soon)" and disabled; `true` loads its files |
   | `predictions`  | `true` if the folder has `predictions.json`; leave it out or `false` otherwise |
   | `comments`     | `true` if the folder has `comments.json`; leave it out or `false` otherwise |

   The first ready community in the list is the one shown when the page opens. The list order
   also sets each community's color in Compare Communities (the first five get distinct colors).
4. Reload the page. The new community appears in the dropdown, and Compare Communities shows
   it side by side with the others. If a file is missing or broken, a red message under the
   page title says which one.

## posts.json

```json
{
  "range": {"start": "2016-02-01", "end": "2026-09-30"},
  "who_order": ["Patient", "Researcher", "Advocate", "Family Member", "Doctor", "Unknown"],
  "what_order": ["Sharing Info", "Seeking Info", "Asking for Opinions", "Research"],
  "posts": [
    {"id": "44k46b", "date": "2016-02-07", "who": "Patient", "what": ["Sharing Info"], "title": "An apology", "snippet": "Sorry to everyone...", "score": 2, "comments": 0, "url": "https://www.reddit.com/r/kallmann_syndrome/comments/44k46b/an_apology/"}
  ]
}
```

| Field        | Required | Meaning                                                                                              |
|--------------|----------|------------------------------------------------------------------------------------------------------|
| `range`      | no       | Period the data covers, `YYYY-MM-DD`. Defaults to the first and last post dates.                     |
| `who_order`  | no       | Poster types in legend and color order. Defaults to the order they first appear in `posts`.          |
| `what_order` | no       | Post types in legend and color order. Defaults to the order they first appear in `posts`.            |
| `posts`      | yes      | One object per post, in any order (the page sorts them by date).                                     |

Each post:

| Field      | Required | Meaning                                                                                     |
|------------|----------|---------------------------------------------------------------------------------------------|
| `id`       | no       | Reddit's post id, the part after `/comments/` in the link (`44k46b`). Comments link to posts by it. If left out, it's read from `url`. |
| `date`     | yes      | `YYYY-MM-DD`                                                                                |
| `who`      | yes      | Poster type. Use `"Patient"` for patients: the "Patient posters" stat counts that exact value. Use `"Unknown"` when unclear (always shown in gray). |
| `what`     | yes      | List of post types, usually one, for example `["Seeking Info"]`                            |
| `title`    | yes      | Post title (may be `""`)                                                                    |
| `snippet`  | no       | Short excerpt shown under the title                                                         |
| `score`    | no       | Reddit score (number)                                                                       |
| `comments` | no       | Reddit comment count (number). Used by the "Comments" stat card only when the community has no `comments.json` (it adds up the posts that have it); if no post has it either, that card shows "Test posts" instead. |
| `url`      | no       | Reddit link. Only `https://www.reddit.com/...` links are made clickable.                    |

## predictions.json (optional)

Set `"predictions": true` on the community in `data/subreddits.json` when you add this file.
Without it, the "Actual vs. Predicted" section says there are no predictions for that community.

```json
{
  "models": [{"id": "logistic_regression", "name": "TF-IDF + LR"}, {"id": "linear_svm", "name": "TF-IDF + SVM"}],
  "categories": ["Sharing Info", "Seeking Info", "Asking for Opinions", "Research"],
  "posts": [
    ["2016-02-07", "Sharing Info", "Sharing Info", "Sharing Info"]
  ]
}
```

| Field        | Meaning                                                                                              |
|--------------|------------------------------------------------------------------------------------------------------|
| `models`     | Models in the dropdown. `name` is what's shown.                                                      |
| `categories` | Bars on the chart, in order                                                                          |
| `posts`      | One array per test post: `[date, actual category, prediction of model 1, prediction of model 2, ...]`, with predictions in `models` order |

## model_results.json

Scores for the Model Performance table on the Models page. The table has one column group per
community in `subreddits.json` and one column per metric. A column with no score for any model
is hidden, and appears as soon as one model has a score for it; other missing scores show as "—".
The best score in each column is bold. Edit the file by hand when new results come in.

```json
{
  "task": "Post type",
  "metrics": [{"id": "accuracy", "name": "Accuracy"}, {"id": "macro_f1", "name": "Macro F1"}, ...],
  "models": [
    {"name": "TF-IDF + LR", "results": {"kallmann_syndrome": {"accuracy": 0.547, "macro_f1": 0.401}}},
    ...
  ]
}
```

| Field     | Meaning                                                                                       |
|-----------|-----------------------------------------------------------------------------------------------|
| `task`    | What the models classify; shown in the subtitle.                                              |
| `metrics` | Table columns, in order. `name` is the column header.                                         |
| `models`  | Table rows, in order. `results` maps a community `name` to its scores, keyed by metric `id`.  |

To add r/XXY results, add an `"XXY": {...}` entry to each model's `results`. To fill in
precision and recall, add `"precision"` and `"recall"` to a community's scores.

## comments.json (optional)

Set `"comments": true` on the community in `data/subreddits.json` when you add this file. It
fills the Comments side of the Posts | Comments toggle and adds a "View comments" link under
each post that has comments here.

```json
{
  "who_order": ["Patient", "Researcher", "Advocate", "Family Member", "Doctor", "Unknown"],
  "what_order": ["Giving Info / Advice", "Sharing Experiences", "Asking Follow-up Question(s)", "Emotional Support", "Acknowledgement", "Other"],
  "comments": [
    {"id": "czq1ab2", "post_id": "44k46b", "parent_id": null, "date": "2016-02-08", "body": "Thanks for setting this up.", "score": 3, "who": "Patient", "what": ["Sharing Info"]},
    {"id": "czq7cd4", "post_id": "44k46b", "parent_id": "czq1ab2", "date": "2016-02-09", "body": "Agreed!", "score": 1}
  ]
}
```

`who_order` and `what_order` are optional and work like the ones in posts.json. Without them,
comment categories that posts also use come first, in the posts' order. "Unknown" and "Other" are
always shown in gray.

One object per comment, in any order:

| Field       | Required | Meaning                                                                                       |
|-------------|----------|-----------------------------------------------------------------------------------------------|
| `id`        | yes      | Reddit's comment id. Replies point to it.                                                     |
| `post_id`   | yes      | The `id` of the post it belongs to. Comments on posts that aren't in `posts.json` still count in totals and charts, but don't appear under a post. |
| `parent_id` | no       | `id` of the comment this one replies to. `null` or left out for a direct reply to the post.  |
| `date`      | yes      | `YYYY-MM-DD`                                                                                  |
| `body`      | yes      | Comment text (plain text; long comments are shortened in the Comments list)                   |
| `score`     | no       | Reddit score (number)                                                                         |
| `who`       | no       | Commenter type, same values as posts' `who` (`"Patient"` feeds the "Patient commenters" stat) |
| `what`      | no       | List of comment types, like posts' `what`                                                     |

What the Comments view shows:

- **Stat cards, Comments per Month and the Comments list** work from `id`, `post_id` and `date` alone.
- **Commenter Type** and **Patient commenters** need `who` on the comments, and **Comment Type** needs `what`.
  Without them, those parts say "Not available for comments yet."
  When only some comments have them (a labeled sample), those parts count only that sample.
- **Actual vs. Predicted** is for posts only and always says "Not available for comments yet."
- A community without `comments.json` says "Not available for comments yet." in every section.

## Building the files with the scripts

### Topics (topics.json)

```
python3 scripts/build_topics.py           # write data/topics/topics.json
python3 scripts/build_topics.py --check   # check that it's up to date
```

Rerun it after changing `topic_labels.csv` or replacing the BERTopic results CSV. Every topic in the
results needs a label. Topics the CSV calls "shared" are shown under Inconclusive: no topic passes
the ratio equivalence test (`q_ratio_equiv` < 0.05), and `equal_rate_topics` in topics.json counts
the ones that do, for the note under the subtitle. Topic -1 (documents that fit no topic) isn't shown as a row; its shares give
the "fit no topic" percentage in the subtitle. Topics are grouped by the CSV's `category` column and
sorted within a group by the size of `diff`, the r/XXY minus r/kallmann_syndrome difference from a
regression adjusted for length and post vs. comment, so it isn't exactly the gap between the two shares.

### From the labeled CSVs (posts.json and comments.json)

Both communities' posts.json and comments.json are built from the CSVs in `data/labeled/`
(`r_<name> Posts Labeled.csv` and `r_<name> Comments Labeled (850).csv`). The argument is the
folder name:

```bash
python3 scripts/build_labeled_data.py XXY
python3 scripts/build_labeled_data.py kallmann_syndrome --check   # compare with the files on disk, write nothing
```

The script also writes `summary.json` (post, comment and labeled comment counts, first and last
date), which the About page reads instead of loading comments.json. Every post and comment is kept. Link posts without Reddit metadata get no `score` or `comments`
field. The 850 labeled comments get `who` and `what`.

### From the health-social-media-viz page

For r/kallmann_syndrome both files were generated from the health-social-media-viz project's
`index.html`. If the new community's data comes from the same kind of page, the scripts can
build them. The last argument is the folder name:

```bash
python3 scripts/build_posts_data.py /path/to/viz/index.html XXY
# needs data/subreddits/XXY/test_predictions.csv (columns: text, actual_label, pred_<model>...)
python3 scripts/build_predictions_data.py /path/to/viz/index.html XXY
```

Otherwise, write the JSON files in the formats above any way you like.
