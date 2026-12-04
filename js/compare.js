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

// Doughnuts, one per community, drawn like the Dashboard's (same category colors, count in the
// center), with one legend table: a row per category and a percentage column per community.
// size: the doughnut's width and height in px. Returns update(lists, order, colors, categoriesOf, word).
const createCompareDonuts = (prefix, {size}) => {
  const donutsElement = document.getElementById(`${prefix}-donuts`);
  const legend = document.getElementById(`${prefix}-legend`);
  const donuts = new Map(); // community name → {element, chart, center}

  const donutFor = community => {
    if (donuts.has(community.name)) {
      return donuts.get(community.name);
    }
    const element = createElement('div', 'text-center');
    const name = createElement('div', 'mb-2', community.display_name);
    const wrapper = createElement('div', 'breakdown-donut');
    wrapper.style.width = `${size}px`;
    wrapper.style.height = `${size}px`;
    // The canvas gets its own parent so the tooltip doesn't take over the center count
    const chartElement = createElement('div', 'breakdown-donut-chart');
    const canvas = createElement('canvas');
    canvas.setAttribute('aria-describedby', legend.id);
    canvas.setAttribute('aria-label', community.display_name);
    chartElement.append(canvas);
    const center = createElement('div', 'breakdown-donut-center');
    wrapper.append(chartElement, center);
    element.append(name, wrapper);
    const chart = new Chart(canvas, {
      type: 'doughnut',
      data: {labels: [], datasets: [{data: [], backgroundColor: [], borderColor: '#fff', borderWidth: 2, hoverOffset: 4}]},
      options: {
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: {display: false},
          tooltip: doughnutTooltipOptions({
            label: context => {
              const total = context.dataset.data.reduce((sum, count) => sum + count, 0);
              return `${context.label}: ${context.parsed} (${formatPercent(context.parsed / total)})`;
            }
          })
        }
      }
    });
    const donut = {element, chart, center};
    donuts.set(community.name, donut);
    return donut;
  };

  return (lists, order, colors, categoriesOf, word) => {
    const counted = lists.map(({community, list}) => {
      const counts = new Map();
      for (const item of list) {
        for (const name of categoriesOf(item)) {
          counts.set(name, (counts.get(name) || 0) + 1);
        }
      }
      // Like the Dashboard, shares are of the labels counted (a few posts have two post types)
      const labelTotal = [...counts.values()].reduce((sum, count) => sum + count, 0);
      return {community, itemCount: list.length, counts, labelTotal};
    });
    const names = order.filter(name => counted.some(({counts}) => counts.has(name)));

    donutsElement.replaceChildren(...counted.map(({community, itemCount, counts}) => {
      const donut = donutFor(community);
      donut.chart.data.labels = names;
      donut.chart.data.datasets[0].data = names.map(name => counts.get(name) || 0);
      donut.chart.data.datasets[0].backgroundColor = names.map(name => colors.get(name));
      donut.chart.update();
      donut.center.replaceChildren(
        createElement('strong', '', itemCount.toLocaleString('en-US')),
        createElement('span', '', itemCount === 1 ? word : `${word}s`)
      );
      return donut.element;
    }));

    const head = createElement('thead');
    const headRow = createElement('tr');
    headRow.append(createElement('th', '', ''), ...counted.map(({community}) => {
      const th = createElement('th', 'num fw-normal text-body-secondary', community.display_name);
      th.scope = 'col';
      return th;
    }));
    head.append(headRow);
    const body = createElement('tbody');
    body.append(...names.map(name => {
      const tr = createElement('tr');
      const label = createElement('th', 'fw-normal');
      label.scope = 'row';
      label.append(swatch(colors.get(name)), name);
      tr.append(label, ...counted.map(({counts, labelTotal}) =>
        createElement('td', 'num', formatPercent((counts.get(name) || 0) / labelTotal))));
      return tr;
    }));
    legend.replaceChildren(head, body);
  };
};

const updateCompareWhat = createCompareDonuts('compare-what', {size: 210});
const updateCompareWho = createCompareDonuts('compare-who', {size: 210});
const updateCompareCommentWhat = createCompareDonuts('compare-comment-what', {size: 240});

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
  updateCompareWhat(postLists, whatOrder, colorsFor(whatOrder), post => post.what, 'post');
  updateCompareWho(postLists, whoOrder, colorsFor(whoOrder), post => [post.who], 'post');
  document.getElementById('compare-types-subtitle').textContent = postLists.length > 0 ?
    `Share of each community's posts from ${formatRange(from, to)} (${perCommunity(postLists.map(({community, list}) => ({community, count: list.length})), 'post')})` :
    `No posts from ${formatRange(from, to)}`;

  // Comment type: only the labeled sample has comment types
  const commentLists = communities
    .map(community => ({community, list: inRange(community.comments ?? [], from, to).filter(comment => comment.what.length > 0)}))
    .filter(({list}) => list.length > 0);
  const commentOrder = unique(communities.flatMap(community => (community.commentsHaveWhat ? community.commentWhatOrder : [])));
  const hasComments = commentLists.length > 0;
  document.getElementById('compare-comment-what-content').classList.toggle('d-none', !hasComments);
  const commentsEmpty = document.getElementById('compare-comments-empty');
  commentsEmpty.classList.toggle('d-none', hasComments);
  commentsEmpty.textContent = hasComments ? '' : `No labeled comments from ${formatRange(from, to)}.`;
  if (hasComments) {
    updateCompareCommentWhat(commentLists, commentOrder, colorsFor(commentOrder), comment => comment.what, 'labeled comment');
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
