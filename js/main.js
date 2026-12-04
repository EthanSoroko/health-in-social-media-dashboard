/* global Chart, coreui */

/**
 * --------------------------------------------------------------------------
 * CoreUI Boostrap Admin Template main.js
 * Licensed under MIT (https://github.com/coreui/coreui-free-bootstrap-admin-template/blob/main/LICENSE)
 * --------------------------------------------------------------------------
 */

/**
 * Dashboard (index.html)
 *
 * Loads data/subreddits.json and each ready community's files from data/subreddits/<name>/
 * (format: data/README.md), then draws everything for the community picked in the header,
 * for either its posts or its comments (the Posts | Comments toggle):
 * - Stat cards with per-year sparklines
 * - Main chart (posts per month), poster/post type doughnuts, posts list and predictions chart
 * - Compare Communities table (all ready communities side by side)
 *
 * All charts use Chart.js with CoreUI's custom tooltips and color variables.
 */

// Configure Chart.js defaults for custom tooltips
Chart.defaults.pointHitDetectionRadius = 1;
Chart.defaults.plugins.tooltip.enabled = false;
Chart.defaults.plugins.tooltip.mode = 'index';
Chart.defaults.plugins.tooltip.position = 'nearest';
Chart.defaults.plugins.tooltip.external = coreui.ChartJS.customTooltips;
Chart.defaults.defaultFontColor = coreui.Utils.getStyle('--cui-body-color');

// Axis labels and legends use the page's body text size and font (Chart.js defaults to 12px)
const bodyStyle = getComputedStyle(document.body);
Chart.defaults.font.size = Number.parseFloat(bodyStyle.fontSize);
Chart.defaults.font.family = bodyStyle.fontFamily;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// All dates are handled as UTC midnight so local time zones can't shift a post into another day.
const parseISODate = value => {
  const [year, month, day] = value.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};
const formatDate = (time, options) => new Date(time).toLocaleDateString('en-US', {timeZone: 'UTC', ...options});
const monthStart = time => {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
};
const nextMonth = time => {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
};
const yearOf = time => new Date(time).getUTCFullYear();

const SHORT_DATE = {month: 'short', day: 'numeric', year: 'numeric'};
const MONTH_YEAR = {month: 'long', year: 'numeric'};
const formatRange = (from, to) => `${formatDate(from, SHORT_DATE)} to ${formatDate(to, SHORT_DATE)}`;
const pluralize = (count, word) => `${count.toLocaleString('en-US')} ${count === 1 ? word : `${word}s`}`;
const formatPercent = share => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);
const unique = values => [...new Set(values)];

// Small DOM helper: element with optional class names and text (text is never parsed as HTML)
const createElement = (tag, className = '', text = '') => {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text) {
    element.textContent = text;
  }
  return element;
};

// ---------------------------------------------------------------------------
// Data loading: data/subreddits.json lists the communities; each ready one has
// data/subreddits/<name>/posts.json and, if listed as available, predictions.json and comments.json
// ---------------------------------------------------------------------------
const fetchJSON = async path => {
  const response = await fetch(path, {cache: 'no-cache'});
  if (!response.ok) {
    throw new Error(`${path} could not be loaded (${response.status} ${response.statusText})`);
  }
  return response.json();
};

// Fixed color order, checked for color-vision deficiencies with the dataviz palette validator.
// A category keeps its color whatever its rank; "Unknown" and "Other" are always neutral gray.
const CATEGORY_COLORS = ['#9b2018', '#c79e41', '#3862a7', '#5cc6b9', '#59894f'];
const NEUTRAL_COLOR = '#aab3c5';
const NEUTRAL_NAMES = new Set(['Unknown', 'Other']);
const colorsFor = order => {
  const colors = new Map();
  let slot = 0;
  for (const name of order) {
    colors.set(name, NEUTRAL_NAMES.has(name) ? NEUTRAL_COLOR : CATEGORY_COLORS[slot++] || NEUTRAL_COLOR);
  }
  return colors;
};

const loadSubreddit = async subreddit => {
  const folder = `data/subreddits/${encodeURIComponent(subreddit.name)}`;
  const [postsFile, predictionsFile, commentsFile] = await Promise.all([
    fetchJSON(`${folder}/posts.json`),
    // Optional files are only requested when listed, so a community without them doesn't log a 404
    subreddit.predictions ? fetchJSON(`${folder}/predictions.json`) : null,
    subreddit.comments ? fetchJSON(`${folder}/comments.json`) : null
  ]);
  if (!Array.isArray(postsFile?.posts) || postsFile.posts.length === 0) {
    throw new Error(`${folder}/posts.json has no posts`);
  }

  // Oldest first (the sort is stable, so posts on the same day keep their file order).
  // A post's id is its "id" field, or else Reddit's id from its link (comments refer to posts by it).
  const posts = postsFile.posts
    .map(post => ({
      ...post,
      id: post.id ?? post.url?.match(/\/comments\/([a-z0-9]+)\//i)?.[1],
      what: [].concat(post.what ?? []),
      time: parseISODate(post.date)
    }))
    .sort((a, b) => a.time - b.time);
  const range = postsFile.range ?? {start: posts[0].date, end: posts.at(-1).date};
  const whoOrder = postsFile.who_order ?? unique(posts.map(post => post.who));
  const whatOrder = postsFile.what_order ?? unique(posts.flatMap(post => post.what));
  const postsById = new Map(posts.filter(post => post.id).map(post => [post.id, post]));

  // Comments (optional). Comments on posts that aren't in posts.json still count in totals and
  // charts (post is null), but only those on known posts appear in threads under a post.
  let comments = null;
  if (commentsFile) {
    comments = (commentsFile.comments ?? [])
      .map(comment => ({
        ...comment,
        post: postsById.get(comment.post_id) ?? null,
        what: [].concat(comment.what ?? []),
        time: parseISODate(comment.date)
      }))
      .sort((a, b) => a.time - b.time);
  }
  const commentsByPost = new Map();
  for (const comment of (comments ?? []).filter(comment => comment.post)) {
    if (!commentsByPost.has(comment.post_id)) {
      commentsByPost.set(comment.post_id, []);
    }
    commentsByPost.get(comment.post_id).push(comment);
  }
  // Comment labels are optional. Without an order in comments.json, the posts' order comes first
  // so a category used by both keeps its color.
  const commentWhoOrder = unique([...(commentsFile?.who_order ?? whoOrder), ...(comments ?? []).map(comment => comment.who).filter(Boolean)]);
  const commentWhatOrder = unique([...(commentsFile?.what_order ?? whatOrder), ...(comments ?? []).flatMap(comment => comment.what)]);

  return {
    ...subreddit,
    posts,
    range,
    start: parseISODate(range.start),
    end: parseISODate(range.end),
    whoOrder,
    whatOrder,
    whoColors: colorsFor(whoOrder),
    whatColors: colorsFor(whatOrder),
    comments: comments?.length ? comments : null,
    commentsByPost,
    commentsHaveWho: Boolean(comments?.some(comment => comment.who)),
    commentsHaveWhat: Boolean(comments?.some(comment => comment.what.length > 0)),
    commentWhoOrder,
    commentWhatOrder,
    commentWhoColors: colorsFor(commentWhoOrder),
    commentWhatColors: colorsFor(commentWhatOrder),
    // Comments can come after the last post, so their date range can run later
    commentRange: comments?.length ? {
      start: [range.start, comments[0].date].sort()[0],
      end: [range.end, comments.at(-1).date].sort()[1]
    } : range,
    predictions: predictionsFile && {
      models: predictionsFile.models,
      categories: predictionsFile.categories,
      posts: predictionsFile.posts.map(([date, actual, ...predicted]) => ({time: parseISODate(date), actual, predicted}))
    }
  };
};

// ---------------------------------------------------------------------------
// Date range controls (shared by the dashboard charts)
// ---------------------------------------------------------------------------

// Wires up the `<prefix>-from`, `<prefix>-to`, `<prefix>-reset` and `<prefix>-error` elements.
// Calls onChange(from, to) with a valid range (UTC timestamps) clamped to the data's period.
// setBounds({start, end}) sets that period (YYYY-MM-DD) and resets the inputs to it, unless
// keepValues is set and the dates were changed (then they stay and are clamped to the new period).
const createDateRange = (prefix, onChange) => {
  const fromInput = document.getElementById(`${prefix}-from`);
  const toInput = document.getElementById(`${prefix}-to`);
  const errorElement = document.getElementById(`${prefix}-error`);
  let bounds = null;

  const showError = message => {
    errorElement.textContent = message;
    fromInput.classList.toggle('is-invalid', Boolean(message));
    toInput.classList.toggle('is-invalid', Boolean(message));
  };

  const update = () => {
    if (!bounds) {
      return;
    }
    if (!fromInput.value || !toInput.value) {
      showError('Enter both a start and an end date.');
      return;
    }
    if (fromInput.value > toInput.value) {
      showError('The start date must be on or before the end date.');
      return;
    }
    const from = Math.max(parseISODate(fromInput.value), parseISODate(bounds.start));
    const to = Math.min(parseISODate(toInput.value), parseISODate(bounds.end));
    if (from > to) {
      showError(`Data covers ${formatRange(parseISODate(bounds.start), parseISODate(bounds.end))}.`);
      return;
    }
    showError('');
    onChange(from, to);
  };

  const reset = () => {
    fromInput.value = bounds.start;
    toInput.value = bounds.end;
    update();
  };

  for (const input of [fromInput, toInput]) {
    input.addEventListener('change', update);
  }
  document.getElementById(`${prefix}-reset`).addEventListener('click', () => bounds && reset());

  return {
    setBounds(range, {keepValues = false} = {}) {
      const previous = bounds;
      bounds = range;
      for (const input of [fromInput, toInput]) {
        input.min = range.start;
        input.max = range.end;
      }
      if (keepValues && previous && fromInput.value && toInput.value) {
        // A date left at the edge of the old period moves to the edge of the new one;
        // chosen dates stay, kept inside the new period (ISO dates compare as strings)
        const clamp = value => [range.start, value, range.end].sort()[1];
        fromInput.value = fromInput.value === previous.start ? range.start : clamp(fromInput.value);
        toInput.value = toInput.value === previous.end ? range.end : clamp(toInput.value);
        update();
      } else {
        reset();
      }
    }
  };
};

// The community currently shown (set by showSubreddit) and whether posts or comments are shown
let current = null;
let mode = 'posts';
const isComments = () => mode === 'comments';
const NOT_AVAILABLE = 'Not available for comments yet.';

// What the charts and list count in the current mode (null: no comment data for this community)
const items = () => (isComments() ? current.comments : current.posts);
const itemWord = () => (isComments() ? 'comment' : 'post');
const modeRange = () => (isComments() ? current.commentRange : current.range);

// Shows a section's content, or its "Not available for comments yet." message
const setAvailable = (key, available) => {
  for (const element of document.querySelectorAll(`[data-mode-content="${key}"]`)) {
    element.classList.toggle('d-none', !available);
  }
  for (const element of document.querySelectorAll(`[data-mode-na="${key}"]`)) {
    element.classList.toggle('d-none', available);
  }
};

// Swaps titles and labels marked with data-comments-text / data-comments-aria
const applyModeText = () => {
  for (const element of document.querySelectorAll('[data-comments-text]')) {
    element.dataset.postsText ??= element.textContent;
    element.textContent = isComments() ? element.dataset.commentsText : element.dataset.postsText;
  }
  for (const element of document.querySelectorAll('[data-comments-aria]')) {
    element.dataset.postsAria ??= element.getAttribute('aria-label');
    element.setAttribute('aria-label', isComments() ? element.dataset.commentsAria : element.dataset.postsAria);
  }
};

// ---------------------------------------------------------------------------
// Stat cards
// ---------------------------------------------------------------------------
// Count per calendar year over a period ({start, end} as YYYY-MM-DD), including empty years
const countPerYear = (list, range) => {
  const years = [];
  for (let year = Number(range.start.slice(0, 4)); year <= Number(range.end.slice(0, 4)); year++) {
    years.push(year);
  }
  const counts = new Map(years.map(year => [year, 0]));
  for (const item of list) {
    const year = yearOf(item.time);
    counts.set(year, (counts.get(year) || 0) + 1);
  }
  return {years, counts: years.map(year => counts.get(year))};
};
const busiestOf = ({years, counts}) => {
  const index = counts.indexOf(Math.max(...counts));
  return {year: years[index], count: counts[index]};
};
const postsPerYear = community => countPerYear(community.posts, community.range);

// Reddit's comment counts come with the posts; link posts without metadata have none and add 0
const hasCommentData = community => community.posts.some(post => Number.isFinite(post.comments));
const totalComments = community => community.posts.reduce((sum, post) => sum + (Number.isFinite(post.comments) ? post.comments : 0), 0);
const patientShare = list => list.filter(item => item.who === 'Patient').length / list.length;

// Sparklines follow the CoreUI template's widget cards: line, line, area, bar.
// Line color follows the card's text color (white on maroon, dark on gold).
const sparkColor = (canvas, alpha) => {
  const rgb = getComputedStyle(canvas).color.match(/\d+/g).slice(0, 3).join(', ');
  return `rgba(${rgb}, ${alpha})`;
};
const createSparkline = (id, type, {fill = false} = {}) => {
  const canvas = document.getElementById(id);
  return new Chart(canvas, {
    type,
    data: {
      labels: [],
      datasets: [{
        label: 'Posts',
        data: [],
        borderColor: sparkColor(canvas, 0.55),
        backgroundColor: type === 'bar' || fill ? sparkColor(canvas, 0.2) : 'transparent',
        pointBackgroundColor: sparkColor(canvas, 1),
        fill,
        barPercentage: 0.6
      }]
    },
    options: {
      plugins: {
        legend: {
          display: false
        }
      },
      maintainAspectRatio: false,
      scales: {
        x: {
          display: false
        },
        y: {
          display: false,
          beginAtZero: true
        }
      },
      elements: {
        line: {
          borderWidth: fill ? 2 : 1,
          tension: 0.4
        },
        point: {
          radius: fill ? 0 : 4,
          hitRadius: 10,
          hoverRadius: 4
        }
      }
    }
  });
};
const sparklines = [
  createSparkline('card-chart1', 'line'),
  createSparkline('card-chart2', 'line'),
  createSparkline('card-chart3', 'line', {fill: true}),
  createSparkline('card-chart4', 'bar')
];

const setStat = (id, value, label) => {
  document.getElementById(id).textContent = value;
  document.getElementById(`${id}-label`).textContent = label;
};

const updateSparklines = ({years, counts}, label) => {
  for (const chart of sparklines) {
    chart.data.labels = years.map(String);
    chart.data.datasets[0].label = label;
    chart.data.datasets[0].data = counts;
    // Headroom so the line charts' points aren't clipped at the top of the card
    chart.options.scales.y.max = chart.config.type === 'line' && !chart.data.datasets[0].fill && counts.length > 0 ? Math.max(...counts) * 1.15 : undefined;
    chart.update();
  }
};

const updateStatCards = () => {
  const community = current;
  if (isComments()) {
    const {comments} = community;
    if (!comments) {
      updateSparklines({years: [], counts: []}, 'Comments');
      setStat('stat-first', 'n/a', 'Comments');
      setStat('stat-second', 'n/a', 'Comments per post');
      setStat('stat-patient-share', 'n/a', 'Patient commenters (labeled sample)');
      setStat('stat-busiest-year', 'n/a', 'Busiest year');
      return;
    }
    const perYear = countPerYear(comments, community.commentRange);
    const busiest = busiestOf(perYear);
    updateSparklines(perYear, 'Comments');
    setStat('stat-first', comments.length.toLocaleString('en-US'), 'Comments');
    setStat('stat-second', (comments.length / community.posts.length).toFixed(1), 'Comments per post');
    setStat('stat-patient-share', community.commentsHaveWho ? formatPercent(patientShare(comments.filter(comment => comment.who))) : 'n/a', 'Patient commenters (labeled sample)');
    setStat('stat-busiest-year', String(busiest.year), `Busiest year, ${pluralize(busiest.count, 'comment')}`);
    return;
  }

  const perYear = postsPerYear(community);
  const busiest = busiestOf(perYear);
  updateSparklines(perYear, 'Posts');
  setStat('stat-first', community.posts.length.toLocaleString('en-US'), 'Posts');

  // Collected comments (comments.json), the same count the Comments view shows. Without that file,
  // Reddit's comment counts on the posts; without those either, the test set size.
  if (community.comments) {
    setStat('stat-second', community.comments.length.toLocaleString('en-US'), 'Comments');
  } else if (hasCommentData(community)) {
    setStat('stat-second', totalComments(community).toLocaleString('en-US'), 'Comments');
  } else {
    setStat('stat-second', community.predictions ? community.predictions.posts.length.toLocaleString('en-US') : 'n/a', 'Test posts');
  }

  setStat('stat-patient-share', formatPercent(patientShare(community.posts)), 'Patient posters');
  setStat('stat-busiest-year', String(busiest.year), `Busiest year, ${pluralize(busiest.count, 'post')}`);
};

// ---------------------------------------------------------------------------
// Main chart: posts per month, filtered by a date range. Its range also drives
// the doughnuts and the posts list.
// ---------------------------------------------------------------------------

// Counts posts per month between `from` and `to` (inclusive). Months with no posts are included
// as 0. If the range starts or ends mid-month, only the days inside the range are counted.
const countPostsPerMonth = (posts, from, to) => {
  const labels = [];
  const counts = [];
  const indexByMonth = new Map();
  for (let time = monthStart(from); time <= to; time = nextMonth(time)) {
    indexByMonth.set(time, counts.length);
    labels.push(formatDate(time, {month: 'short', year: 'numeric'}));
    counts.push(0);
  }
  for (const post of posts) {
    if (post.time >= from && post.time <= to) {
      counts[indexByMonth.get(monthStart(post.time))] += 1;
    }
  }
  return {labels, counts};
};

const mainChart = new Chart(document.getElementById('main-chart'), {
  type: 'line',
  data: {
    labels: [],
    datasets: [{
      label: 'Posts',
      backgroundColor: `rgba(${coreui.Utils.getStyle('--cui-info-rgb')}, .1)`,
      borderColor: coreui.Utils.getStyle('--cui-info'),
      pointHoverBackgroundColor: '#fff',
      borderWidth: 2,
      data: [],
      fill: true,
      // Smooth curve that never overshoots below 0 between empty periods
      cubicInterpolationMode: 'monotone'
    }]
  },
  options: {
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false
      }
    },
    scales: {
      x: {
        grid: {
          color: coreui.Utils.getStyle('--cui-border-color-translucent'),
          drawOnChartArea: false
        },
        ticks: {
          color: coreui.Utils.getStyle('--cui-body-color'),
          maxRotation: 0,
          autoSkipPadding: 16
        }
      },
      y: {
        border: {
          color: coreui.Utils.getStyle('--cui-border-color-translucent')
        },
        beginAtZero: true,
        grid: {
          color: coreui.Utils.getStyle('--cui-border-color-translucent')
        },
        ticks: {
          color: coreui.Utils.getStyle('--cui-body-color'),
          maxTicksLimit: 6,
          precision: 0
        }
      }
    },
    elements: {
      point: {
        radius: 0,
        hitRadius: 10,
        hoverRadius: 4,
        hoverBorderWidth: 3
      }
    },
    // Clicking anywhere above a month pins it (see pinMonth); the nearest month along the x-axis counts
    onClick: (event, elements, chart) => {
      const [nearest] = chart.getElementsAtEventForMode(event, 'index', {intersect: false}, false);
      if (nearest) {
        pinMonth(nearest.index);
      }
    },
    onHover: (event, elements, chart) => {
      chart.canvas.style.cursor = chart.getElementsAtEventForMode(event, 'index', {intersect: false}, false).length > 0 ? 'pointer' : '';
    }
  }
});

document.documentElement.addEventListener('ColorSchemeChange', () => {
  mainChart.options.scales.x.grid.color = coreui.Utils.getStyle('--cui-border-color-translucent');
  mainChart.options.scales.x.ticks.color = coreui.Utils.getStyle('--cui-body-color');
  mainChart.options.scales.y.border.color = coreui.Utils.getStyle('--cui-border-color-translucent');
  mainChart.options.scales.y.grid.color = coreui.Utils.getStyle('--cui-border-color-translucent');
  mainChart.options.scales.y.ticks.color = coreui.Utils.getStyle('--cui-body-color');
  mainChart.update();
});

// ---------------------------------------------------------------------------
// Poster type / post type doughnuts (follow the line chart's date range)
// ---------------------------------------------------------------------------
const swatch = color => {
  const element = createElement('span', 'swatch');
  element.style.background = color;
  return element;
};

// Builds one doughnut with its legend table; returns update(order, colors, counts, itemCount, word, {sample}) → total counted.
// sample: the counts cover only the labeled sample, so the center says "labeled comments (sample)".
const createBreakdown = prefix => {
  const legend = document.getElementById(`${prefix}-legend`);
  const center = document.getElementById(`${prefix}-center`);
  const chart = new Chart(document.getElementById(`${prefix}-chart`), {
    type: 'doughnut',
    data: {
      labels: [],
      datasets: [{
        data: [],
        backgroundColor: [],
        borderColor: '#fff',
        borderWidth: 2,
        hoverOffset: 4
      }]
    },
    options: {
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            label: context => {
              const total = context.dataset.data.reduce((sum, count) => sum + count, 0);
              return `${context.label}: ${context.parsed} (${formatPercent(context.parsed / total)})`;
            }
          }
        }
      }
    }
  });

  return (order, colors, counts, itemCount, word, {sample = false} = {}) => {
    const rows = order.map(name => ({name, count: counts.get(name) || 0}));
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    chart.data.labels = order;
    chart.data.datasets[0].backgroundColor = order.map(name => colors.get(name));
    chart.data.datasets[0].data = rows.map(row => row.count);
    chart.update();

    const noun = `${sample ? 'labeled ' : ''}${itemCount === 1 ? word : `${word}s`}`;
    center.replaceChildren(createElement('strong', '', itemCount.toLocaleString('en-US')), createElement('span', '', noun));
    if (sample) {
      center.append(createElement('span', '', '(sample)'));
    }

    const legendRows = rows.filter(row => row.count > 0).map(row => {
      const tr = createElement('tr');
      const name = createElement('td');
      name.append(swatch(colors.get(row.name)), row.name);
      tr.append(name, createElement('td', 'num', String(row.count)), createElement('td', 'num text-body-secondary', formatPercent(row.count / total)));
      return tr;
    });
    if (legendRows.length === 0) {
      const tr = createElement('tr');
      tr.append(createElement('td', 'text-body-secondary', `No ${sample ? 'labeled ' : ''}${word}s in this range.`));
      legendRows.push(tr);
    }
    const tbody = createElement('tbody');
    tbody.append(...legendRows);
    legend.replaceChildren(tbody);
    return total;
  };
};

const updateWhoBreakdown = createBreakdown('who');
const updateWhatBreakdown = createBreakdown('what');
const breakdownSubtitle = document.getElementById('breakdown-subtitle');

// Poster/post type doughnuts for the posts or comments in range. Comments only get a doughnut
// when they carry that label ("who" / "what"); otherwise it says it's not available.
const updateBreakdowns = (list, from, to) => {
  const word = itemWord();
  const hasWho = !isComments() || current.commentsHaveWho;
  const hasWhat = !isComments() || current.commentsHaveWhat;
  setAvailable('who', hasWho);
  setAvailable('what', hasWhat);

  // Only a sample of comments is labeled, so comment doughnuts count that sample
  const whoList = isComments() ? list.filter(item => item.who) : list;
  const whatList = isComments() ? list.filter(item => item.what.length > 0) : list;
  const whoCounts = new Map();
  const whatCounts = new Map();
  for (const item of list) {
    if (item.who) {
      whoCounts.set(item.who, (whoCounts.get(item.who) || 0) + 1);
    }
    for (const what of item.what) {
      whatCounts.set(what, (whatCounts.get(what) || 0) + 1);
    }
  }
  if (hasWho) {
    updateWhoBreakdown(...(isComments() ? [current.commentWhoOrder, current.commentWhoColors] : [current.whoOrder, current.whoColors]), whoCounts, whoList.length, word, {sample: isComments()});
  }
  if (hasWhat) {
    updateWhatBreakdown(...(isComments() ? [current.commentWhatOrder, current.commentWhatColors] : [current.whatOrder, current.whatColors]), whatCounts, whatList.length, word, {sample: isComments()});
  }
  const labeled = list.filter(item => item.who || item.what.length > 0).length;
  breakdownSubtitle.textContent = isComments() ?
    `${formatRange(from, to)}, ${pluralize(labeled, 'labeled comment')} (sample) of ${pluralize(list.length, word)}` :
    `${formatRange(from, to)}, ${pluralize(list.length, word)}`;
};

// ---------------------------------------------------------------------------
// List of posts or comments: 5 per page, filterable (follows the line chart's date range)
// ---------------------------------------------------------------------------
const POSTS_PER_PAGE = 5;
const COMMENT_PREVIEW_LENGTH = 400;
const postsList = document.getElementById('posts-list');
const postsSummary = document.getElementById('posts-summary');
const postsPageInfo = document.getElementById('posts-page-info');
const postsPagination = document.getElementById('posts-pagination');
const postsWhoSelect = document.getElementById('posts-who');
const postsWhatSelect = document.getElementById('posts-what');
const postsState = {inRange: [], page: 1, expanded: new Set()};

// Refills a filter dropdown with categories under an "All ..." option; no categories disables it
const setFilterOptions = (select, allLabel, names) => {
  select.replaceChildren(new Option(allLabel, ''));
  for (const name of names) {
    select.add(new Option(name, name));
  }
  select.value = '';
  select.disabled = names.length === 0;
};

const updateFilters = () => {
  if (isComments()) {
    // Only the types the comments actually use
    const used = new Set(current.comments?.flatMap(comment => [comment.who, ...comment.what]) ?? []);
    setFilterOptions(postsWhoSelect, 'All commenter types', current.commentWhoOrder.filter(name => used.has(name)));
    setFilterOptions(postsWhatSelect, 'All comment types', current.commentWhatOrder.filter(name => used.has(name)));
  } else {
    setFilterOptions(postsWhoSelect, 'All poster types', current.whoOrder);
    setFilterOptions(postsWhatSelect, 'All post types', current.whatOrder);
  }
};

const postBadge = (label, variant) => createElement('span', `badge text-bg-${variant}`, label);
const shorten = text => (text.length > COMMENT_PREVIEW_LENGTH ? `${text.slice(0, COMMENT_PREVIEW_LENGTH).trimEnd()}…` : text);
const scoreText = score => (Number.isFinite(score) ? pluralize(score, 'point') : '');

// Reddit links only; anything else stays plain text
const linkIfReddit = (element, url) => {
  if (/^https:\/\/(www\.)?reddit\.com\//.test(url ?? '')) {
    element.href = url;
    element.target = '_blank';
    element.rel = 'noopener noreferrer';
  }
  return element;
};

const itemMeta = item => {
  const meta = createElement('div', 'd-flex flex-wrap align-items-center gap-2 small text-body-secondary my-1');
  meta.append(createElement('span', '', formatDate(item.time, SHORT_DATE)));
  if (item.who) {
    meta.append(postBadge(item.who, 'primary'));
  }
  meta.append(...item.what.map(what => postBadge(what, 'info')));
  return meta;
};

// A post's comments as a thread: replies sit under the comment they answer
const commentThread = post => {
  const comments = current.commentsByPost.get(post.id) ?? [];
  const ids = new Set(comments.map(comment => comment.id).filter(Boolean));
  const replies = new Map();
  for (const comment of comments) {
    const parent = comment.parent_id && ids.has(comment.parent_id) ? comment.parent_id : null;
    if (!replies.has(parent)) {
      replies.set(parent, []);
    }
    replies.get(parent).push(comment);
  }
  const renderLevel = (parent, depth) => {
    // Indent replies, but stop indenting after a few levels so deep threads stay readable
    const list = createElement('ul', `list-unstyled mb-0${depth > 0 && depth <= 4 ? ' ms-3' : ''}`);
    for (const comment of replies.get(parent) ?? []) {
      const item = createElement('li', 'mt-2');
      item.append(itemMeta(comment), createElement('div', '', comment.body ?? ''));
      const score = scoreText(comment.score);
      if (score) {
        item.append(createElement('div', 'small text-body-secondary', score));
      }
      if (comment.id && replies.has(comment.id)) {
        item.append(renderLevel(comment.id, depth + 1));
      }
      list.append(item);
    }
    return list;
  };
  const thread = renderLevel(null, 0);
  thread.id = `comments-${post.id}`;
  return thread;
};

const postItem = post => {
  const item = createElement('li', 'list-group-item py-3');
  item.append(linkIfReddit(createElement('a', 'post-title', post.title || '(untitled post)'), post.url), itemMeta(post));
  if (post.snippet) {
    item.append(createElement('p', 'mb-1', post.snippet));
  }
  const stats = [scoreText(post.score), Number.isFinite(post.comments) && pluralize(post.comments, 'comment')].filter(Boolean);
  if (stats.length > 0) {
    item.append(createElement('div', 'small text-body-secondary', stats.join(', ')));
  }

  // "View comments" only when this post has comments in the data
  const commentCount = current.commentsByPost.get(post.id)?.length ?? 0;
  if (commentCount > 0) {
    const expanded = postsState.expanded.has(post.id);
    const toggle = createElement('button', 'btn btn-link btn-sm p-0 mt-1', expanded ? 'Hide comments' : `View comments (${commentCount})`);
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-controls', `comments-${post.id}`);
    toggle.addEventListener('click', () => {
      if (postsState.expanded.has(post.id)) {
        postsState.expanded.delete(post.id);
      } else {
        postsState.expanded.add(post.id);
      }
      item.replaceWith(postItem(post));
    });
    item.append(createElement('div'));
    item.lastChild.append(toggle);
    if (expanded) {
      item.append(commentThread(post));
    }
  }
  return item;
};

const commentItem = comment => {
  const item = createElement('li', 'list-group-item py-3');
  item.append(itemMeta(comment), createElement('p', 'mb-1', shorten(comment.body ?? '')));
  const footer = createElement('div', 'small text-body-secondary');
  const score = scoreText(comment.score);
  if (comment.post) {
    footer.append(score ? `${score}, on ` : 'On ', linkIfReddit(createElement('a', '', comment.post.title || '(untitled post)'), comment.post.url));
  } else {
    footer.append(score ? `${score}, on a post that isn't in this data` : 'On a post that isn\'t in this data');
  }
  item.append(footer);
  return item;
};

// Page numbers to show: first, last, and the current page's neighbours, with gaps marked null
const visiblePages = (currentPage, count) => {
  const pages = [...new Set([1, currentPage - 1, currentPage, currentPage + 1, count])]
    .filter(page => page >= 1 && page <= count)
    .sort((a, b) => a - b);
  const withGaps = [];
  for (const [index, page] of pages.entries()) {
    if (index > 0 && page - pages[index - 1] > 1) {
      withGaps.push(null);
    }
    withGaps.push(page);
  }
  return withGaps;
};

const pageItem = (label, page, {active = false, disabled = false, ariaLabel = ''} = {}) => {
  const item = createElement('li', `page-item${active ? ' active' : ''}${disabled ? ' disabled' : ''}`);
  const button = createElement('button', 'page-link', label);
  button.type = 'button';
  button.disabled = disabled;
  if (ariaLabel) {
    button.setAttribute('aria-label', ariaLabel);
  }
  if (active) {
    button.setAttribute('aria-current', 'page');
  }
  button.addEventListener('click', () => {
    postsState.page = page;
    renderPosts();
  });
  item.append(button);
  return item;
};

const renderPagination = pageCount => {
  if (pageCount <= 1) {
    postsPagination.replaceChildren();
    return;
  }
  const {page} = postsState;
  const pageItems = [pageItem('‹', page - 1, {disabled: page === 1, ariaLabel: 'Previous page'})];
  for (const number of visiblePages(page, pageCount)) {
    if (number === null) {
      const gap = createElement('li', 'page-item disabled');
      gap.append(createElement('span', 'page-link', '…'));
      pageItems.push(gap);
    } else {
      pageItems.push(pageItem(String(number), number, {active: number === page, ariaLabel: `Page ${number}`}));
    }
  }
  pageItems.push(pageItem('›', page + 1, {disabled: page === pageCount, ariaLabel: 'Next page'}));
  postsPagination.replaceChildren(...pageItems);
};

function renderPosts() {
  const who = postsWhoSelect.value;
  const what = postsWhatSelect.value;
  const word = itemWord();
  const matches = postsState.inRange.filter(item => (!who || item.who === who) && (!what || item.what.includes(what)));
  const pageCount = Math.max(1, Math.ceil(matches.length / POSTS_PER_PAGE));
  postsState.page = Math.min(Math.max(postsState.page, 1), pageCount);

  const start = (postsState.page - 1) * POSTS_PER_PAGE;
  const pageMatches = matches.slice(start, start + POSTS_PER_PAGE);
  postsList.replaceChildren(...(pageMatches.length > 0 ?
    pageMatches.map(item => (isComments() ? commentItem(item) : postItem(item))) :
    [createElement('li', 'list-group-item py-4 text-center text-body-secondary', `No ${word}s match these filters in this date range.`)]));

  postsPageInfo.textContent = matches.length > 0 ?
    `Showing ${start + 1} to ${start + pageMatches.length} of ${pluralize(matches.length, word)}` :
    '';
  renderPagination(pageCount);
}

for (const select of [postsWhoSelect, postsWhatSelect]) {
  select.addEventListener('change', () => {
    postsState.page = 1;
    renderPosts();
  });
}

const updatePostsList = (list, from, to) => {
  postsState.inRange = [...list].reverse(); // newest first
  postsState.page = 1;
  postsSummary.textContent = `${formatRange(from, to)}, newest first`;
  renderPosts();
};

const mainChartSubtitle = document.getElementById('main-chart-subtitle');
const pinText = document.getElementById('main-chart-pin-text');
const unpinButton = document.getElementById('main-chart-unpin');
const PIN_HINT = 'Click a month in the chart to show only that month below.';
const DAY = 24 * 60 * 60 * 1000;

// The chart's date range, its months (UTC month starts, one per point) and the pinned month, if any.
// A pinned month narrows the doughnuts and the list to that month; the chart keeps the whole range.
const mainState = {from: null, to: null, months: [], pinned: null};

// Doughnuts and list for the chosen range, or for the pinned month within it
const updateBelowChart = () => {
  const {from, to, months, pinned} = mainState;
  const start = pinned === null ? from : Math.max(from, pinned);
  const end = pinned === null ? to : Math.min(to, nextMonth(pinned) - DAY);
  const list = items().filter(item => item.time >= start && item.time <= end);
  updateBreakdowns(list, start, end);
  updatePostsList(list, start, end);

  // Mark the pinned month with a maroon point; otherwise points only show for very short ranges
  const dataset = mainChart.data.datasets[0];
  const pinnedIndex = months.indexOf(pinned);
  const baseRadius = months.length < 3 ? 4 : 0;
  dataset.pointRadius = months.map((month, index) => (index === pinnedIndex ? 6 : baseRadius));
  dataset.pointBackgroundColor = months.map((month, index) => (index === pinnedIndex ? coreui.Utils.getStyle('--cui-primary') : coreui.Utils.getStyle('--cui-info')));
  dataset.pointBorderColor = dataset.pointBackgroundColor;
  mainChart.update();

  pinText.textContent = pinned === null ? PIN_HINT : `Showing ${formatDate(pinned, MONTH_YEAR)} only.`;
  unpinButton.classList.toggle('d-none', pinned === null);
};

// Clicking the pinned month again unpins it
function pinMonth(index) {
  const month = mainState.months[index];
  mainState.pinned = mainState.pinned === month ? null : month;
  updateBelowChart();
}

const unpinMonth = () => {
  mainState.pinned = null;
};

unpinButton.addEventListener('click', () => {
  unpinMonth();
  updateBelowChart();
});

const mainRange = createDateRange('main-chart', (from, to) => {
  const list = items();
  const word = itemWord();
  const {labels, counts} = countPostsPerMonth(list, from, to);
  const total = counts.reduce((sum, count) => sum + count, 0);
  mainChart.data.labels = labels;
  mainChart.data.datasets[0].label = isComments() ? 'Comments' : 'Posts';
  mainChart.data.datasets[0].data = counts;
  mainChartSubtitle.textContent = `${current.display_name}, ${formatRange(from, to)}, ${pluralize(total, word)}`;

  mainState.from = from;
  mainState.to = to;
  mainState.months = [];
  for (let month = monthStart(from); month <= to; month = nextMonth(month)) {
    mainState.months.push(month);
  }
  // A pinned month stays pinned while it's still in the range (also across Posts | Comments)
  if (!mainState.months.includes(mainState.pinned)) {
    unpinMonth();
  }
  updateBelowChart();
});

// Comments view for a community without comment data: every section says so
const showCommentsNotAvailable = () => {
  for (const key of ['main', 'who', 'what']) {
    setAvailable(key, false);
  }
  mainChartSubtitle.textContent = current.display_name;
  breakdownSubtitle.textContent = '';
  postsSummary.textContent = '';
  postsPageInfo.textContent = '';
  postsPagination.replaceChildren();
  postsList.replaceChildren(createElement('li', 'list-group-item py-4 text-body-secondary', NOT_AVAILABLE));
};

// ---------------------------------------------------------------------------
// Predictions chart: actual vs. predicted category counts for the test set
// (data/subreddits/<name>/predictions.json, built by scripts/build_predictions_data.py)
// ---------------------------------------------------------------------------
const predictionsModelSelect = document.getElementById('predictions-chart-model');
const predictionsSubtitle = document.getElementById('predictions-chart-subtitle');
const predictionsControls = document.getElementById('predictions-controls');
const predictionsContent = document.getElementById('predictions-content');
const predictionsEmpty = document.getElementById('predictions-empty');

const predictionsChart = new Chart(document.getElementById('predictions-chart'), {
  type: 'bar',
  data: {
    labels: [],
    datasets: [{
      label: 'Actual',
      backgroundColor: coreui.Utils.getStyle('--cui-primary'),
      data: []
    }, {
      label: 'Predicted',
      backgroundColor: coreui.Utils.getStyle('--cui-info'),
      data: []
    }]
  },
  options: {
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        align: 'end',
        labels: {
          color: coreui.Utils.getStyle('--cui-body-color'),
          boxWidth: 16
        }
      }
    },
    scales: {
      x: {
        grid: {
          display: false
        },
        ticks: {
          color: coreui.Utils.getStyle('--cui-body-color')
        }
      },
      y: {
        beginAtZero: true,
        title: {
          display: true,
          text: 'Posts',
          color: coreui.Utils.getStyle('--cui-body-color')
        },
        border: {
          color: coreui.Utils.getStyle('--cui-border-color-translucent')
        },
        grid: {
          color: coreui.Utils.getStyle('--cui-border-color-translucent')
        },
        ticks: {
          color: coreui.Utils.getStyle('--cui-body-color'),
          precision: 0
        }
      }
    }
  }
});

let predictionsRange = null;
const updatePredictionsChart = () => {
  const {predictions} = current;
  if (!predictions || !predictionsRange) {
    return;
  }
  const [from, to] = predictionsRange;
  const modelIndex = Number(predictionsModelSelect.value);
  const model = predictions.models[modelIndex];
  const posts = predictions.posts.filter(post => post.time >= from && post.time <= to);

  const actualCounts = predictions.categories.map(category => posts.filter(post => post.actual === category).length);
  const predictedCounts = predictions.categories.map(category => posts.filter(post => post.predicted[modelIndex] === category).length);
  const correct = posts.filter(post => post.predicted[modelIndex] === post.actual).length;

  predictionsChart.data.labels = predictions.categories;
  predictionsChart.data.datasets[0].data = actualCounts;
  predictionsChart.data.datasets[1].label = `Predicted (${model.name})`;
  predictionsChart.data.datasets[1].data = predictedCounts;
  predictionsChart.update();

  // Range and post count on one line, the model's accuracy on its own line
  const accuracy = posts.length === 0 ?
    'No test posts in this range' :
    `${model.name}: ${correct} of ${posts.length} correct (${Math.round((100 * correct) / posts.length)}%)`;
  predictionsSubtitle.replaceChildren(
    createElement('div', '', `${current.display_name}, ${formatRange(from, to)}, ${pluralize(posts.length, 'test post')}`),
    createElement('div', '', accuracy)
  );
};

predictionsModelSelect.addEventListener('change', updatePredictionsChart);
const predictionsDateRange = createDateRange('predictions-chart', (from, to) => {
  predictionsRange = [from, to];
  updatePredictionsChart();
});

// Predictions are for posts only; keepValues keeps the chosen dates and model (Posts | Comments toggle)
const updatePredictionsSection = ({keepValues = false} = {}) => {
  const community = current;
  const hasPredictions = !isComments() && Boolean(community.predictions?.posts.length);
  predictionsControls.classList.toggle('d-none', !hasPredictions);
  predictionsContent.classList.toggle('d-none', !hasPredictions);
  predictionsEmpty.classList.toggle('d-none', hasPredictions);
  if (!hasPredictions) {
    predictionsEmpty.textContent = isComments() ? NOT_AVAILABLE : 'No model predictions for this community yet.';
    predictionsSubtitle.textContent = community.display_name;
    return;
  }
  if (!keepValues || predictionsModelSelect.length !== community.predictions.models.length) {
    predictionsModelSelect.replaceChildren(...community.predictions.models.map((model, index) => new Option(model.name, String(index))));
  }
  predictionsDateRange.setBounds(community.range, {keepValues});
};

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

// ---------------------------------------------------------------------------
// Header: community dropdown and subtitle
// ---------------------------------------------------------------------------
const subredditSelect = document.getElementById('subreddit-select');
const loadError = document.getElementById('load-error');
const loaded = new Map(); // name → community data

const showLoadErrors = messages => {
  loadError.replaceChildren(...messages.map(message => createElement('div', '', message)));
  loadError.classList.toggle('d-none', messages.length === 0);
};

// Redraws everything for the current community and mode. keepValues keeps the chosen date
// ranges (used when only the Posts | Comments toggle changed).
const render = ({keepValues = false} = {}) => {
  applyModeText();
  updateStatCards();
  postsState.expanded.clear();
  updateFilters();
  if (items()) {
    setAvailable('main', true);
    mainRange.setBounds(modeRange(), {keepValues});
  } else {
    showCommentsNotAvailable();
  }
  updatePredictionsSection({keepValues});
};

const showSubreddit = name => {
  current = loaded.get(name);
  unpinMonth();
  render();
};

subredditSelect.addEventListener('change', () => showSubreddit(subredditSelect.value));

for (const radio of document.querySelectorAll('input[name="view-mode"]')) {
  radio.addEventListener('change', () => {
    mode = radio.value;
    if (current) {
      render({keepValues: true});
    }
  });
}

const init = async () => {
  let subreddits;
  try {
    subreddits = await fetchJSON('data/subreddits.json');
  } catch (error) {
    showLoadErrors([`${error.message}. Serve the dashboard with "python3 -m http.server" instead of opening the file directly.`]);
    subredditSelect.replaceChildren(new Option('No data'));
    return;
  }

  const ready = subreddits.filter(subreddit => subreddit.ready);
  const results = await Promise.allSettled(ready.map(subreddit => loadSubreddit(subreddit)));
  const errors = [];
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') {
      loaded.set(result.value.name, result.value);
    } else {
      errors.push(`${ready[index].display_name}: ${result.reason.message}`);
    }
  }
  showLoadErrors(errors);

  // Communities without data (not ready yet, or failed to load) stay listed but can't be picked
  subredditSelect.replaceChildren(...subreddits.map(subreddit => {
    const isLoaded = loaded.has(subreddit.name);
    let label = subreddit.display_name;
    if (!subreddit.ready) {
      label += ' (coming soon)';
    } else if (!isLoaded) {
      label += ' (could not load)';
    }
    const option = new Option(label, subreddit.name);
    option.disabled = !isLoaded;
    return option;
  }));

  const communities = [...loaded.values()];
  setupCompare(communities);
  if (communities.length === 0) {
    return;
  }

  const start = Math.min(...communities.map(community => community.start));
  const end = Math.max(...communities.map(community => community.end));
  document.getElementById('page-subtitle').textContent =
    `Reddit posts from rare-disease communities, ${formatDate(start, MONTH_YEAR)} to ${formatDate(end, MONTH_YEAR)}`;

  subredditSelect.disabled = false;
  subredditSelect.value = communities[0].name;
  // The browser may restore the toggle after a reload, so start from whichever button is checked
  mode = document.querySelector('input[name="view-mode"]:checked')?.value ?? 'posts';
  showSubreddit(communities[0].name);
  highlightCurrentSection();
};

// ---------------------------------------------------------------------------
// Sidebar jump links: highlight the section in view
// ---------------------------------------------------------------------------
const sectionLinks = [...document.querySelectorAll('[data-section-link]')];
const sectionTargets = sectionLinks.map(link => document.querySelector(link.getAttribute('href')));

function highlightCurrentSection() {
  // The current section is the last one whose top has scrolled past a line just below where the
  // jump links leave a section (or the last section, once the page is scrolled to the bottom).
  const CURRENT_LINE = 160; // px from the top of the window; sections land just below the sticky header
  const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  let currentIndex = 0;
  for (const [index, target] of sectionTargets.entries()) {
    if (target.getBoundingClientRect().top <= CURRENT_LINE) {
      currentIndex = index;
    }
  }
  if (atBottom) {
    currentIndex = sectionTargets.length - 1;
  }
  for (const [index, link] of sectionLinks.entries()) {
    link.classList.toggle('is-current', index === currentIndex);
    if (index === currentIndex) {
      link.setAttribute('aria-current', 'location');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

window.addEventListener('scroll', highlightCurrentSection, {passive: true});
window.addEventListener('resize', highlightCurrentSection);
highlightCurrentSection();

// On small screens the sidebar covers the page, so close it after jumping to a section
for (const link of sectionLinks) {
  link.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 991.98px)').matches) {
      coreui.Sidebar.getInstance(document.querySelector('#sidebar'))?.hide();
    }
  });
}

init();
