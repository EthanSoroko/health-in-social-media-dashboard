/**
 * About (about.html). Needs js/common.js.
 *
 * Fills in the communities, their post and comment counts and date ranges, and the labeled
 * sample size from data/subreddits.json and each ready community's summary.json (written by
 * scripts/build_labeled_data.py), so nothing on the page is typed in by hand.
 */

const LONG_DATE = {month: 'long', day: 'numeric', year: 'numeric'};
const aboutListFormat = new Intl.ListFormat('en-US', {style: 'long', type: 'conjunction'});

const initAbout = async () => {
  let subreddits;
  try {
    subreddits = await fetchJSON('data/subreddits.json');
  } catch (error) {
    showLoadErrors([`${error.message}. Serve the dashboard with "python3 -m http.server" instead of opening the file directly.`]);
    return;
  }

  const ready = subreddits.filter(subreddit => subreddit.ready);
  const results = await Promise.allSettled(ready.map(subreddit =>
    fetchJSON(`data/subreddits/${encodeURIComponent(subreddit.name)}/summary.json`)));
  const communities = [];
  const errors = [];
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') {
      communities.push({...ready[index], summary: result.value});
    } else {
      errors.push(`${ready[index].display_name}: ${result.reason.message}`);
    }
  }
  showLoadErrors(errors);
  if (communities.length === 0) {
    return;
  }

  document.getElementById('about-communities').textContent =
    aboutListFormat.format(communities.map(community => community.display_name));

  // One line per community: "r/a: 737 posts and 4,091 comments, February 7, 2016 to September 16, 2026"
  document.getElementById('about-counts').replaceChildren(...communities.map(({display_name: name, summary}) => {
    const dates = `${formatDate(parseISODate(summary.first_date), LONG_DATE)} to ${formatDate(parseISODate(summary.last_date), LONG_DATE)}`;
    return createElement('li', '', `${name}: ${pluralize(summary.posts, 'post')} and ${pluralize(summary.comments, 'comment')}, ${dates}`);
  }));

  // "A sample of 850 comments per community" when every community has the same sample size
  const sizes = unique(communities.map(community => community.summary.labeled_comments));
  document.getElementById('about-labeled-sample').textContent = sizes.length === 1 ?
    `A sample of ${pluralize(sizes[0], 'comment')} per community` :
    `A sample of comments from each community (${aboutListFormat.format(communities.map(({display_name: name, summary}) => `${name}: ${summary.labeled_comments.toLocaleString('en-US')}`))})`;
};

initAbout();
