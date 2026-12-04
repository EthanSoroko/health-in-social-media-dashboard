/* global Chart, coreui */

/**
 * --------------------------------------------------------------------------
 * CoreUI Boostrap Admin Template
 * Licensed under MIT (https://github.com/coreui/coreui-free-bootstrap-admin-template/blob/main/LICENSE)
 * --------------------------------------------------------------------------
 */

/**
 * Shared by every page (index.html, compare.html, models.html); load it before the page's script.
 * - Chart.js defaults (CoreUI tooltips, body-size text)
 * - Date, number and DOM helpers
 * - Data loading: data/subreddits.json and each community's files (format: data/README.md)
 * - Category colors, the date range control, monthly counts and the load error message
 */

// Configure Chart.js defaults for custom tooltips
Chart.defaults.pointHitDetectionRadius = 1;
Chart.defaults.plugins.tooltip.enabled = false;
Chart.defaults.plugins.tooltip.mode = 'index';
Chart.defaults.plugins.tooltip.position = 'nearest';
Chart.defaults.plugins.tooltip.external = coreui.ChartJS.customTooltips;
Chart.defaults.defaultFontColor = coreui.Utils.getStyle('--cui-body-color');

// Doughnut tooltips sit just outside the ring, next to the hovered slice, so the count in the
// center stays visible. The 'outsideArc' positioner puts the tooltip's anchor just past the
// slice's outer edge; doughnutTooltip then shifts the box so it extends away from the center
// (CoreUI's tooltip would otherwise hang centered below that point).
const DOUGHNUT_TOOLTIP_GAP = 8; // px between the ring and the tooltip
Chart.Tooltip.positioners.outsideArc = elements => {
  if (elements.length === 0) {
    return false;
  }
  const {x, y, startAngle, endAngle, outerRadius} = elements[0].element.getProps(['x', 'y', 'startAngle', 'endAngle', 'outerRadius'], true);
  const angle = (startAngle + endAngle) / 2;
  const distance = outerRadius + DOUGHNUT_TOOLTIP_GAP;
  return {x: x + (Math.cos(angle) * distance), y: y + (Math.sin(angle) * distance)};
};
const doughnutTooltip = context => {
  coreui.ChartJS.customTooltips(context);
  const {chart, tooltip} = context;
  const element = chart.canvas.parentNode.querySelector('.chartjs-tooltip');
  if (!element || tooltip.opacity === 0) {
    return;
  }
  const centerX = (chart.chartArea.left + chart.chartArea.right) / 2;
  const centerY = (chart.chartArea.top + chart.chartArea.bottom) / 2;
  const angle = Math.atan2(tooltip.caretY - centerY, tooltip.caretX - centerX);
  // Right of center: box starts at the anchor; left: ends there; likewise above and below
  element.style.transform = `translate(${-50 + (50 * Math.cos(angle))}%, ${-50 + (50 * Math.sin(angle))}%)`;
};
// Use as a doughnut's plugins.tooltip (with its own callbacks). The canvas needs a parent element
// of its own: CoreUI's tooltip takes over the first <div> next to the canvas.
const doughnutTooltipOptions = callbacks => ({position: 'outsideArc', external: doughnutTooltip, callbacks});

// CoreUI's tooltip shows only the title and one line per dataset. Charts that need more set
// chart.$details = dataPoint => [lines] and use external: detailsTooltip; the lines go below.
const detailsTooltip = context => {
  coreui.ChartJS.customTooltips(context);
  const {chart, tooltip} = context;
  const element = chart.canvas.parentNode.querySelector('.chartjs-tooltip');
  if (!element || tooltip.opacity === 0 || !tooltip.dataPoints?.length || !chart.$details) {
    return;
  }
  const body = element.querySelector('tbody');
  for (const line of chart.$details(tooltip.dataPoints[0])) {
    const row = createElement('tr');
    const cell = createElement('td', '', line);
    cell.style.borderWidth = 0;
    row.append(cell);
    body.append(row);
  }
};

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

// files: which optional files this page uses ({predictions, comments}); a file is only requested
// when the page uses it and data/subreddits.json lists it for the community.
const loadSubreddit = async (subreddit, files = {}) => {
  const folder = `data/subreddits/${encodeURIComponent(subreddit.name)}`;
  const [postsFile, predictionsFile, commentsFile] = await Promise.all([
    fetchJSON(`${folder}/posts.json`),
    // Optional files are only requested when listed, so a community without them doesn't log a 404
    files.predictions && subreddit.predictions ? fetchJSON(`${folder}/predictions.json`) : null,
    files.comments && subreddit.comments ? fetchJSON(`${folder}/comments.json`) : null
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
// Date range controls (shared by the charts on every page)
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

// ---------------------------------------------------------------------------
// Monthly counts and color swatches (Posts per Month and Compare Communities)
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

const swatch = color => {
  const element = createElement('span', 'swatch');
  element.style.background = color;
  return element;
};

// ---------------------------------------------------------------------------
// Loading the communities, with load errors shown under the page title
// ---------------------------------------------------------------------------
const loadError = document.getElementById('load-error');

const showLoadErrors = messages => {
  loadError.replaceChildren(...messages.map(message => createElement('div', '', message)));
  loadError.classList.toggle('d-none', messages.length === 0);
};

// Loads data/subreddits.json and every ready community with the optional files this page uses
// (see loadSubreddit). Returns {subreddits, loaded: Map name → community}, or null if the list
// itself can't be loaded. Communities that fail to load are reported and left out.
const loadCommunities = async (files = {}) => {
  let subreddits;
  try {
    subreddits = await fetchJSON('data/subreddits.json');
  } catch (error) {
    showLoadErrors([`${error.message}. Serve the dashboard with "python3 -m http.server" instead of opening the file directly.`]);
    return null;
  }

  const ready = subreddits.filter(subreddit => subreddit.ready);
  const results = await Promise.allSettled(ready.map(subreddit => loadSubreddit(subreddit, files)));
  const loaded = new Map();
  const errors = [];
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') {
      loaded.set(result.value.name, result.value);
    } else {
      errors.push(`${ready[index].display_name}: ${result.reason.message}`);
    }
  }
  showLoadErrors(errors);
  return {subreddits, loaded};
};

// Fills a community dropdown. Communities without data (not ready yet, or failed to load) stay
// listed but can't be picked. Selects and returns the first loaded community, or null.
const fillCommunitySelect = (select, data) => {
  if (!data) {
    select.replaceChildren(new Option('No data'));
    return null;
  }
  const {subreddits, loaded} = data;
  select.replaceChildren(...subreddits.map(subreddit => {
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
  const first = loaded.values().next().value ?? null;
  if (first) {
    select.disabled = false;
    select.value = first.name;
  }
  return first;
};
