# Dashboard data

The dashboard reads everything from this folder when the page loads. Adding a community
(subreddit) only takes data files: no code changes.

```
data/
  subreddits.json                  list of communities shown in the dropdown
  predictions/                     prediction CSVs from the team notebooks, and topic map coordinates (input)
  models/                          Models page data, written by scripts/build_models.py (don't edit)
  model_results.json               results entered by hand, for models without prediction files
  topic_map.json                   Topic Map on the Models page (written by the scripts; not there until coordinates are added)
  subreddits/
    kallmann_syndrome/
      posts.json                   required
      predictions.json             earlier test split, used by the Models chart until prediction CSVs are added
      comments.json                optional (the Comments view, "View comments" links, Comment Type comparison)
      summary.json                 counts and dates for the About page (written by scripts/build_labeled_data.py)
      test_predictions.csv         source for that predictions.json (not read by the page)
    XXY/                           same files (no predictions yet)
  topics/
    bertopic_merge_free_topic_results.csv   BERTopic results, copied unchanged from the team's analysis repo
    topic_labels.csv               short label for each topic (columns: topic, label), edited by hand
    topics.json                    Topics Across Communities on compare.html (written by scripts/build_topics.py)
    bertopic_kallmann_reddit_vs_focus_groups_results.csv   BERTopic results for r/kallmann_syndrome vs. focus groups, copied unchanged
    focus_group_labels.csv         short label for each of those topics (columns: topic, label), edited by hand
    focus_groups.json              r/kallmann_syndrome vs. Focus Groups on compare.html (written by scripts/build_topics.py)
  labeled/                         labeled CSV exports, source for posts.json and comments.json (not read by the page)
```

The page loads its data with `fetch`, so serve it (`python3 -m http.server`) instead of opening
`index.html` directly.

## Adding a community, for example r/XXY

1. Create the folder `data/subreddits/XXY/`. The folder name must match `name` in step 3 exactly
   (case matters).
2. Add `posts.json` to it, and `comments.json` if you have comments (formats below). Model
   predictions go in `data/predictions/` instead (see "Updating model results").
3. In `data/subreddits.json`, set `"ready": true` on its entry (or add an entry if it isn't listed):

   ```json
   {"name": "XXY", "display_name": "r/XXY", "ready": true, "predictions": false, "comments": true}
   ```

   | Field          | Meaning                                                                   |
   |----------------|---------------------------------------------------------------------------|
   | `name`         | Folder name under `data/subreddits/`                                      |
   | `display_name` | Shown in the dropdown, subtitles and the Compare Communities table        |
   | `ready`        | `false` lists it as "(coming soon)" and disabled; `true` loads its files |
   | `predictions`  | Only for the earlier-split `predictions.json`; leave it out for new communities (the Models page reads `data/models/`) |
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

## Updating model results

When new prediction CSVs come from the team notebooks:

1. Copy them into `data/predictions/`, unchanged. Any file names work, for example
   `test_predictions.csv` (TF-IDF LR and SVM), `bert_predictions.csv`,
   `qwen_few_shot_predictions.csv`, and XXY or comment versions. Put `256` or `512` in a BERT
   file's name (`bert_predictions_256.csv`) to say which run it is; without it the script
   assumes 512. A topic map CSV (columns `id`, `x`, `y`, `topic`) goes in the same folder.
2. Run, from the repository folder:

   ```bash
   python3 scripts/build_models.py
   ```

3. Read the output. For each file it prints the columns it used and where the rows were found,
   for example:

   ```
   predictions/qwen_few_shot_predictions.csv (148 rows)
     id column: id; text column: model_text
     r/kallmann_syndrome posts: 148 of 148 rows found in posts.json
     Qwen3-4B few-shot: actual = self_labeled_what, predicted = pred_self_labeled_what
     pred_self_labeled_who: poster type predictions; skipped (the page shows post and comment type)
   ```

   then a table of each community's scores (n, accuracy, macro F1, macro precision, macro recall,
   and the file each came from), then `Wrote .../data/models/` and the number of warnings. Check
   that every file was matched to the right community and to posts or comments, that each model
   has the expected name and test-set size, and read every `WARNING` line:
   - different models tested on different posts (the test sets should match);
   - a BERT file without 256 or 512 in its name;
   - rows that aren't in posts.json or comments.json;
   - a file that couldn't be matched to a community (it's skipped).

   Lines like `TF-IDF + LR: accuracy is 0.601 from the predictions, 0.547 in model_results.json`
   mean a hand-entered number differs from the predictions by more than 0.005; the page uses the
   number from the predictions.
4. Serve the site (`python3 -m http.server`) and open `models.html`. The table, the Actual vs.
   Predicted chart, the confusion matrix and (if coordinates were added) the topic map fill in.
   The "earlier test split" note under the chart disappears once the chart's model comes from the
   same predictions as the table. Check the browser console has no errors, then commit
   `data/predictions/` and `data/models/` (and `data/topic_map.json`).

How the script reads the CSVs: the id column is `id`, `comment_id`, `post_id` or `name`; the text
column is `model_text`, `text`, `clean_text`, `body` or `selftext`. Each prediction column
(`pred_...`, `..._pred`, `predicted...`) is one model; its actual labels come from the column of
the same name without `pred_` (`self_labeled_what` for `pred_self_labeled_what`), or else from
`actual_label`, `actual`, `label` and similar. Poster type columns (`..._who`) are skipped. The
model's name comes from the file and column names (`qwen`, `bert` + `256`/`512`, `logistic`,
`svm`, `majority`, `stratified`). A file without ids (like `test_predictions.csv`) is matched by
its text to the ids in the other files. Each file goes to the community and task (posts or
comments) where most of its ids are found. Scores are computed like the notebooks: macro averages
over the labels in the test set, with 0 for a label never predicted; a prediction outside those
labels (such as `INVALID`) counts as wrong.

## data/models/ (written by build_models.py)

Don't edit these; rerun the script. `index.json` lists what exists, so the page never requests a
missing file:

```json
{
  "model_order": ["Majority-class baseline", "..."],
  "tasks": {"posts": {"label": "Post type", "noun": "post"}, "comments": {"label": "Comment type", "noun": "comment"}},
  "results": [{"community": "kallmann_syndrome", "task": "posts", "predictions": true, "legacy": false, "chart_models": ["TF-IDF + LR", "..."]}],
  "topic_map": false
}
```

For each community and task in `results`, `models/<community>/<task>/` holds:
- `model_results.json`: one row per model with `accuracy`, `macro_f1`, `macro_precision`,
  `macro_recall`, `n` (test-set size), `source` (`predictions` or `hand-entered`) and `test_set`
  (an id for the set of posts it was tested on; the chart's note compares these).
- `predictions.json`: `categories` (actual labels in display order), `models` (name, n, test_set),
  and `items`, one per test post or comment: `[id, date, actual, prediction of model 1, ...]`
  (`null` where a model didn't predict it). `legacy: true` marks the earlier test split converted
  from `subreddits/<name>/predictions.json`.

## model_results.json (hand-entered)

Results typed in from the notebooks, for models without prediction files (now: the two baselines,
which the notebooks don't export). `build_models.py` copies them into `data/models/`; a model with
prediction files uses the numbers computed from them instead.

```json
{
  "tasks": {
    "posts": [
      {"name": "Majority-class baseline", "results": {"kallmann_syndrome": {"n": 148, "accuracy": 0.426, "macro_f1": 0.149}}}
    ]
  }
}
```

Use the display names (`Majority-class baseline`, `Stratified random baseline`, `TF-IDF + LR`,
`TF-IDF + SVM`, `DistilBERT (max 256)`, `DistilBERT (max 512)`, `Qwen3-4B few-shot`) and the metric
ids `accuracy`, `macro_f1`, `macro_precision`, `macro_recall`; `n` is the test-set size. Rerun the
script after editing.

## topic_map.json

Written from a CSV with `id`, `x`, `y` and `topic` (an optional `label` column names the topics;
otherwise labels come from `topics/topic_labels.csv`). `build_models.py` handles a CSV with those
columns in `data/predictions/`; to build it alone:

```bash
python3 scripts/build_topic_map.py data/predictions/<coordinates>.csv
```

Each id is looked up in the communities' posts.json and comments.json for its community and
whether it's a post or comment; ids not found are left out (the script prints how many). Format:
`{"columns": ["id", "community", "type", "x", "y", "topic"], "topics": [{"topic", "label",
"count"}], "points": [[...], ...]}`. Topic `-1` is "No topic".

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

### Topics (topics.json and focus_groups.json)

```
python3 scripts/build_topics.py           # write data/topics/topics.json and focus_groups.json
python3 scripts/build_topics.py --check   # check that both are up to date
```

Rerun it after changing `topic_labels.csv` or replacing the BERTopic results CSV. Every topic in the
results needs a label. Topics the CSV calls "shared" are shown under Inconclusive: no topic passes
the ratio equivalence test (`q_ratio_equiv` < 0.05), and `equal_rate_topics` in topics.json counts
the ones that do, for the note under the subtitle. Topic -1 (documents that fit no topic) isn't shown as a row; its shares give
the "fit no topic" percentage in the subtitle. Topics are grouped by the CSV's `category` column and
sorted within a group by the size of `diff`, the r/XXY minus r/kallmann_syndrome difference from a
regression adjusted for length and post vs. comment, so it isn't exactly the gap between the two shares.

focus_groups.json comes from `bertopic_kallmann_reddit_vs_focus_groups_results.csv` (from the team repo's
`CrossCommunity/bertopic_kallmann_reddit_vs_focus_groups.ipynb`) and `focus_group_labels.csv`; rerun the
script after replacing either. Topics are grouped by the CSV's `category`: "Reddit" or "Focus group" when at
least 80% of a topic's sentences come from that source, "Both" (shown as "Less than 4× apart") otherwise.
Topics whose `robust` is False (the same group in fewer than half of the 9 reruns) get a `*` on the page.
Groups are sorted by the gap between the two shares. Every topic in the results needs a label.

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
```

(`scripts/build_predictions_data.py` made the earlier-split `predictions.json`; new predictions go
through `data/predictions/` and `scripts/build_models.py` instead.)

Otherwise, write the JSON files in the formats above any way you like.
