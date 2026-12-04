/* global Chart, coreui */

/**
 * --------------------------------------------------------------------------
 * CoreUI Boostrap Admin Template
 * Licensed under MIT (https://github.com/coreui/coreui-free-bootstrap-admin-template/blob/main/LICENSE)
 * --------------------------------------------------------------------------
 */

/**
 * Compare Communities (compare.html). Needs js/common.js.
 */

// ---------------------------------------------------------------------------
// Compare Communities: every ready community side by side, as shares of its own posts or
// comments (the communities differ a lot in size). Its date range filters every chart and the table.
// ---------------------------------------------------------------------------
const MIN_POSTS_PER_YEAR = 10; // fewer posts than this in a year: the trend line leaves a gap
const compareState = {communities: [], colors: new Map(), from: null, to: null};
const compareSubtitle = document.getElementById('compare-subtitle');
const compareTrendSelect = document.getElementById('compare-trend-type');

const borderColor = () => coreui.Utils.getStyle('--cui-border-color-translucent');
const bodyColor = () => coreui.Utils.getStyle('--cui-body-color');
const listFormat = new Intl.ListFormat('en-US', {style: 'long', type: 'conjunction'});
const inRange = (list, from, to) => list.filter(item => item.time >= from && item.time <= to);
const percentTick = value => `${value}%`;
const compareLegend = () => ({position: 'top', align: 'end', labels: {color: bodyColor(), boxWidth: 16}});

// Each community keeps one color in every comparison chart, by its place in data/subreddits.json
const communityColors = communities => new Map(communities.map((community, index) =>
  [community.name, CATEGORY_COLORS[index] || NEUTRAL_COLOR]));

// "r/a: 696 posts and r/b: 1,106 posts"
const perCommunity = (entries, word) =>
  listFormat.format(entries.map(({community, count}) => `${community.display_name}: ${pluralize(count, word)}`));

// Grouped horizontal bars: one group per category, one bar per community
const createShareBars = id => new Chart(document.getElementById(id), {
  type: 'bar',
  data: {labels: [], datasets: []},
  options: {
    indexAxis: 'y',
    maintainAspectRatio: false,
    plugins: {
      legend: compareLegend(),
      tooltip: {
        axis: 'y',
        callbacks: {
          label: context => {
            const {label, counts, total, word} = context.dataset;
            return `${label}: ${formatPercent(context.parsed.x / 100)} (${counts[context.dataIndex].toLocaleString('en-US')} of ${pluralize(total, word)})`;
          }
        }
      }
    },
    scales: {
      x: {
        beginAtZero: true,
        border: {color: borderColor()},
        grid: {color: borderColor()},
        ticks: {color: bodyColor(), callback: percentTick}
      },
      y: {
        grid: {display: false},
        ticks: {color: bodyColor()}
      }
    }
  }
});

// Fills a share chart. lists: [{community, list}] (items in range); categoriesOf(item) → its categories
const updateShareBars = (chart, wrapperId, lists, order, categoriesOf, word) => {
  const counted = lists.map(({community, list}) => {
    const counts = new Map();
    for (const item of list) {
      for (const name of categoriesOf(item)) {
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return {community, total: list.length, counts};
  });
  // Only categories some community uses in this range
  const labels = order.filter(name => counted.some(({counts}) => counts.has(name)));
  chart.data.labels = labels;
  chart.data.datasets = counted.map(({community, total, counts}) => ({
    label: community.display_name,
    backgroundColor: compareState.colors.get(community.name),
    data: labels.map(name => ((counts.get(name) || 0) / total) * 100),
    counts: labels.map(name => counts.get(name) || 0),
    total,
    word,
    barPercentage: 0.9,
    categoryPercentage: 0.8
  }));
  // Height grows with the number of bars so every bar stays readable
  document.getElementById(wrapperId).style.height = `${Math.max(200, (labels.length * ((counted.length * 22) + 18)) + 80)}px`;
  chart.resize();
  chart.update();
};

const compareWhatChart = createShareBars('compare-what-chart');
const compareWhoChart = createShareBars('compare-who-chart');
const compareCommentWhatChart = createShareBars('compare-comment-what-chart');

// Line charts across communities: one line per community, gaps where there's no value
const createCompareLines = ({points, tooltipLabel}) => new Chart(document.getElementById(points.id), {
  type: 'line',
  data: {labels: [], datasets: []},
  options: {
    maintainAspectRatio: false,
    spanGaps: false,
    plugins: {
      legend: compareLegend(),
      tooltip: {
        callbacks: {
          label: tooltipLabel
        }
      }
    },
    scales: {
      x: {
        grid: {color: borderColor(), drawOnChartArea: false},
        ticks: {color: bodyColor(), maxRotation: 0, autoSkipPadding: 16}
      },
      y: {
        beginAtZero: true,
        border: {color: borderColor()},
        grid: {color: borderColor()},
        ticks: {color: bodyColor(), maxTicksLimit: 6, callback: percentTick}
      }
    },
    elements: {
      line: {borderWidth: 2},
      point: {radius: points.radius, hitRadius: 10, hoverRadius: 5}
    }
  }
});

const compareTrendChart = createCompareLines({
  points: {id: 'compare-trend-chart', radius: 4},
  tooltipLabel: context => {
    const {label, counts, totals} = context.dataset;
    return `${label}: ${formatPercent(context.parsed.y / 100)} (${counts[context.dataIndex].toLocaleString('en-US')} of ${pluralize(totals[context.dataIndex], 'post')})`;
  }
});

const compareActivityChart = createCompareLines({
  points: {id: 'compare-activity-chart', radius: 0},
  tooltipLabel: context => {
    const {label, counts} = context.dataset;
    return `${label}: ${context.parsed.y.toFixed(1)}% (${pluralize(counts[context.dataIndex], 'post')})`;
  }
});

// Share of each community's posts with the chosen post type, per calendar year
const updateCompareTrend = () => {
  const {communities, from, to} = compareState;
  const type = compareTrendSelect.value;
  const years = [];
  for (let year = yearOf(from); year <= yearOf(to); year++) {
    years.push(year);
  }
  compareTrendChart.data.labels = years.map(String);
  compareTrendChart.data.datasets = communities.map(community => {
    const posts = inRange(community.posts, from, to);
    const totals = years.map(year => posts.filter(post => yearOf(post.time) === year).length);
    const counts = years.map(year => posts.filter(post => yearOf(post.time) === year && post.what.includes(type)).length);
    const color = compareState.colors.get(community.name);
    return {
      label: community.display_name,
      borderColor: color,
      backgroundColor: color,
      data: totals.map((total, index) => (total >= MIN_POSTS_PER_YEAR ? (counts[index] / total) * 100 : null)),
      counts,
      totals
    };
  });
  compareTrendChart.update();
  document.getElementById('compare-trend-subtitle').textContent =
    `Share of each community's posts that are ${type}, per year, ${formatRange(from, to)}. Years with fewer than ${MIN_POSTS_PER_YEAR} posts are left out.`;
};
compareTrendSelect.addEventListener('change', updateCompareTrend);

// Posts per month as a share of the community's posts in range. Months outside a community's
// own data period are left empty rather than shown as 0.
const updateCompareActivity = (from, to) => {
  const {communities} = compareState;
  let labels = [];
  compareActivityChart.data.datasets = communities.map(community => {
    const perMonth = countPostsPerMonth(community.posts, from, to);
    labels = perMonth.labels;
    const total = perMonth.counts.reduce((sum, count) => sum + count, 0);
    const color = compareState.colors.get(community.name);
    let month = monthStart(from);
    const data = perMonth.counts.map(count => {
      const covered = nextMonth(month) > community.start && month <= community.end;
      month = nextMonth(month);
      return covered && total > 0 ? (count / total) * 100 : null;
    });
    return {
      label: community.display_name,
      borderColor: color,
      backgroundColor: color,
      cubicInterpolationMode: 'monotone',
      data,
      counts: perMonth.counts
    };
  });
  compareActivityChart.data.labels = labels;
  compareActivityChart.update();
  document.getElementById('compare-activity-subtitle').textContent =
    `Posts per month as a share of each community's posts from ${formatRange(from, to)}`;
};

const updateCompareTable = (from, to) => {
  const rows = compareState.communities.map(community => {
    const posts = inRange(community.posts, from, to);
    const comments = community.comments ? inRange(community.comments, from, to) : null;
    const labeled = comments?.filter(comment => comment.who || comment.what.length > 0).length;
    const times = [...posts, ...(comments ?? [])].map(item => item.time);
    const tr = createElement('tr');
    const name = createElement('th', 'fw-normal');
    name.scope = 'row';
    name.append(swatch(compareState.colors.get(community.name)), community.display_name);
    tr.append(
      name,
      createElement('td', 'text-end', posts.length.toLocaleString('en-US')),
      createElement('td', 'text-end', comments ? comments.length.toLocaleString('en-US') : 'n/a'),
      createElement('td', 'text-end', comments ? labeled.toLocaleString('en-US') : 'n/a'),
      createElement('td', '', times.length > 0 ? formatRange(Math.min(...times), Math.max(...times)) : 'No data in this range')
    );
    return tr;
  });
  document.querySelector('#compare-table tbody').replaceChildren(...rows);
  document.getElementById('compare-table-subtitle').textContent = `Posts and comments from ${formatRange(from, to)}`;
};

const updateCompare = (from, to) => {
  const {communities} = compareState;
  compareState.from = from;
  compareState.to = to;
  compareSubtitle.textContent = `${listFormat.format(communities.map(community => community.display_name))}, ${formatRange(from, to)}`;

  // Post type and poster type: share of each community's posts in range
  const postLists = communities
    .map(community => ({community, list: inRange(community.posts, from, to)}))
    .filter(({list}) => list.length > 0);
  const whatOrder = unique(communities.flatMap(community => community.whatOrder));
  const whoOrder = unique(communities.flatMap(community => community.whoOrder));
  updateShareBars(compareWhatChart, 'compare-what-wrapper', postLists, whatOrder, post => post.what, 'post');
  updateShareBars(compareWhoChart, 'compare-who-wrapper', postLists, whoOrder, post => [post.who], 'post');
  document.getElementById('compare-types-subtitle').textContent = postLists.length > 0 ?
    `Share of each community's posts from ${formatRange(from, to)} (${perCommunity(postLists.map(({community, list}) => ({community, count: list.length})), 'post')})` :
    `No posts from ${formatRange(from, to)}`;

  // Comment type: only the labeled sample has comment types
  const commentLists = communities
    .map(community => ({community, list: inRange(community.comments ?? [], from, to).filter(comment => comment.what.length > 0)}))
    .filter(({list}) => list.length > 0);
  const commentOrder = unique(communities.flatMap(community => (community.commentsHaveWhat ? community.commentWhatOrder : [])));
  const hasComments = commentLists.length > 0;
  document.getElementById('compare-comment-what-wrapper').classList.toggle('d-none', !hasComments);
  const commentsEmpty = document.getElementById('compare-comments-empty');
  commentsEmpty.classList.toggle('d-none', hasComments);
  commentsEmpty.textContent = hasComments ? '' : `No labeled comments from ${formatRange(from, to)}.`;
  if (hasComments) {
    updateShareBars(compareCommentWhatChart, 'compare-comment-what-wrapper', commentLists, commentOrder, comment => comment.what, 'labeled comment');
  }
  const sizes = unique(commentLists.map(({list}) => list.length));
  const missing = communities.filter(community => !commentLists.some(entry => entry.community === community));
  let commentsSubtitle = sizes.length === 1 ?
    `Labeled comment sample, n = ${sizes[0].toLocaleString('en-US')} per community, ${formatRange(from, to)}` :
    `Labeled comment sample (${perCommunity(commentLists.map(({community, list}) => ({community, count: list.length})), 'comment')}), ${formatRange(from, to)}`;
  if (hasComments && missing.length > 0) {
    commentsSubtitle += `. No labeled comments for ${listFormat.format(missing.map(community => community.display_name))}.`;
  }
  document.getElementById('compare-comments-subtitle').textContent = hasComments ? commentsSubtitle : '';

  updateCompareTrend();
  updateCompareActivity(from, to);
  updateCompareTable(from, to);
};

const compareRange = createDateRange('compare', updateCompare);

const setupCompare = communities => {
  const enough = communities.length >= 2;
  for (const element of document.querySelectorAll('[data-compare-content]')) {
    element.classList.toggle('d-none', !enough);
  }
  document.getElementById('compare-empty').classList.toggle('d-none', enough);
  if (!enough) {
    compareSubtitle.textContent = communities[0]?.display_name ?? '';
    return;
  }

  compareState.communities = communities;
  compareState.colors = communityColors(communities);
  const types = unique(communities.flatMap(community => community.whatOrder));
  compareTrendSelect.replaceChildren(...types.map(name => new Option(name, name)));
  // Period covered by any community's posts or comments (ISO dates compare as strings)
  const starts = communities.flatMap(community => [community.range.start, community.commentRange.start]).sort();
  const ends = communities.flatMap(community => [community.range.end, community.commentRange.end]).sort();
  compareRange.setBounds({start: starts[0], end: ends.at(-1)});
};

const init = async () => {
  const data = await loadCommunities({comments: true});
  setupCompare(data ? [...data.loaded.values()] : []);
};

init();
