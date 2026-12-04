/* global Chart, coreui */

/**
 * --------------------------------------------------------------------------
 * CoreUI Boostrap Admin Template
 * Licensed under MIT (https://github.com/coreui/coreui-free-bootstrap-admin-template/blob/main/LICENSE)
 * --------------------------------------------------------------------------
 */

/**
 * Models (models.html). Needs js/common.js.
 *
 * Everything comes from data/models/, built by scripts/build_models.py: index.json lists which
 * communities and tasks (posts, comments) have results and predictions, and whether
 * data/topic_map.json exists. Nothing is requested that index.json doesn't list.
 *   Model Performance     <community>/<task>/model_results.json for every community
 *   Actual vs. Predicted  <community>/<task>/predictions.json for the community picked
 *   Confusion Matrix      the same predictions, model and dates as the chart
 *   Topic Map             data/topic_map.json joined with each community's posts and comments
 */

const METRICS = [
  {id: 'accuracy', name: 'Accuracy'},
  {id: 'macro_f1', name: 'Macro F1'},
  {id: 'macro_precision', name: 'Macro precision'},
  {id: 'macro_recall', name: 'Macro recall'}
];
const MISSING = '—';
const MATRIX_COLOR = CATEGORY_COLORS[0]; // maroon: confusion matrix cells go from white to this
const listFormat = new Intl.ListFormat('en-US', {style: 'long', type: 'conjunction'});
const bodyColor = () => coreui.Utils.getStyle('--cui-body-color');
const borderColor = () => coreui.Utils.getStyle('--cui-border-color-translucent');

const state = {
  index: null,
  subreddits: [],
  task: 'posts',
  results: new Map(), // "community/task" → model_results.json
  predictions: new Map(), // "community/task" → promise of the parsed predictions.json
  community: null, // community picked for the chart and confusion matrix
  tableCommunity: null // community shown in the Model Performance table
};
const keyOf = (community, task) => `${community}/${task}`;
const entryFor = (community, task) => state.index.results.find(entry => entry.community === community && entry.task === task);
const displayName = name => state.subreddits.find(subreddit => subreddit.name === name)?.display_name ?? name;
const taskInfo = () => state.index.tasks[state.task];

// The Model Performance table's models for a task, in table order: every model the build script
// expects (index.json model_order), including ones without results yet (shown as "—"), then any
// others that have results
const tableModelNames = task => {
  const order = state.index.model_order;
  const rank = name => (order.includes(name) ? order.indexOf(name) : order.length);
  return unique([...order, ...state.subreddits
    .map(subreddit => state.results.get(keyOf(subreddit.name, task)))
    .filter(Boolean)
    .flatMap(results => results.models.map(model => model.name))])
    .sort((a, b) => rank(a) - rank(b));
};

// The chart and confusion matrix open on this model when it has predictions (else the first that does)
const DEFAULT_CHART_MODEL = 'Qwen3-4B few-shot';

// ---------------------------------------------------------------------------
// Model Performance: the community picked in the card's dropdown (one at a time, so the table
// fits at laptop width), one column per metric. A column with no value for any model is left
// out (it appears once the data has one); the best value is bold.
// ---------------------------------------------------------------------------
const tableCommunitySelect = document.getElementById('model-performance-community');

// Lists every community; those without results for the current task are disabled
const fillTableCommunities = () => {
  const hasResults = name => Boolean(state.results.get(keyOf(name, state.task))?.models.length);
  tableCommunitySelect.replaceChildren(...state.subreddits.map(subreddit => {
    const option = new Option(hasResults(subreddit.name) ? subreddit.display_name : `${subreddit.display_name} (no results yet)`, subreddit.name);
    option.disabled = !hasResults(subreddit.name);
    return option;
  }));
  if (!hasResults(state.tableCommunity)) {
    state.tableCommunity = state.subreddits.find(subreddit => hasResults(subreddit.name))?.name ?? null;
  }
  tableCommunitySelect.value = state.tableCommunity ?? '';
  tableCommunitySelect.classList.toggle('d-none', state.subreddits.length < 2);
};

tableCommunitySelect.addEventListener('change', () => {
  state.tableCommunity = tableCommunitySelect.value;
  renderModelPerformance();
});

const renderModelPerformance = () => {
  fillTableCommunities();
  const selected = state.results.get(keyOf(state.tableCommunity, state.task));
  const communities = selected ? [selected] : [];
  const hasResults = communities.some(results => results.models.length > 0);
  document.getElementById('model-performance-content').classList.toggle('d-none', !hasResults);
  document.getElementById('model-performance-empty').classList.toggle('d-none', hasResults);
  const subtitle = document.getElementById('model-performance-subtitle');
  if (!hasResults) {
    subtitle.textContent = `${taskInfo().label} classification`;
    document.getElementById('model-performance-note').textContent = '';
    return;
  }

  // Rows in the order the build script gives, then any others
  const names = tableModelNames(state.task);
  const valueOf = (name, {results, metric}) => results.models.find(model => model.name === name)?.[metric.id] ?? null;
  const columns = communities.flatMap(results => METRICS.map(metric => ({results, metric})))
    .filter(column => names.some(name => valueOf(name, column) !== null));
  const best = columns.map(column => Math.max(...names.map(name => valueOf(name, column)).filter(value => value !== null)));

  const modelHeader = createElement('th', '', 'Model');
  modelHeader.scope = 'col';
  const metricRow = createElement('tr');
  metricRow.append(modelHeader, ...columns.map(({metric}) => {
    const th = createElement('th', 'text-end', metric.name);
    th.scope = 'col';
    return th;
  }));
  const rows = names.map(name => {
    const nameCell = createElement('th', 'fw-normal', name);
    nameCell.scope = 'row';
    const row = createElement('tr');
    row.append(nameCell, ...columns.map((column, index) => {
      const value = valueOf(name, column);
      const sd = column.results.models.find(model => model.name === name)?.std?.[column.metric.id];
      const cell = createElement('td', 'text-end text-nowrap', value === null ? MISSING : value.toFixed(3));
      if (value !== null && sd !== undefined) {
        cell.append(createElement('span', 'small fw-normal text-body-secondary', ` ± ${sd.toFixed(3)}`));
      }
      if (value !== null && value === best[index]) {
        cell.classList.add('fw-bold');
      }
      return cell;
    }));
    return row;
  });
  const table = document.getElementById('model-performance-table');
  table.tHead.replaceChildren(metricRow);
  table.tBodies[0].replaceChildren(...rows);

  const {label, noun} = taskInfo();
  const sizes = communities.filter(results => results.n).map(results => `${displayName(results.community)}: ${pluralize(results.n, noun)}`);
  const hasMissing = names.some(name => columns.some(column => valueOf(name, column) === null));
  subtitle.textContent = `${label} classification, 5-fold cross-validation${sizes.length > 0 ? ` (${listFormat.format(sizes)})` : ''}. ` +
    `Mean ± standard deviation across folds; best mean in each column in bold${hasMissing ? `; ${MISSING} means not available yet` : ''}.`;

  // Notes: expected models with no results yet (named by family, e.g. "DistilBERT", when every
  // model of the family is missing, else by full name), and models with results the chart can't show
  const notYet = names.filter(name => columns.every(column => valueOf(name, column) === null));
  const familyOf = name => name.replace(/\s*\(.*\)$/, '');
  const families = unique(notYet.map(name =>
    names.filter(other => familyOf(other) === familyOf(name)).every(other => notYet.includes(other)) ? familyOf(name) : name));
  const chartModels = entryFor(state.tableCommunity, state.task)?.chart_models ?? [];
  const withoutPredictions = names.filter(name => !notYet.includes(name) && !chartModels.includes(name));
  document.getElementById('model-performance-note').replaceChildren(...[
    families.length > 0 &&
      `${listFormat.format(families)} will be added when ${families.length === 1 ? 'its' : 'their'} 5-fold cross-validation predictions are available.`,
    chartModels.length > 0 && withoutPredictions.length > 0 &&
      `The chart and confusion matrix below show only models with prediction files: ${listFormat.format(chartModels)}.`
  ].filter(Boolean).map(line => createElement('div', '', line)));
};

// ---------------------------------------------------------------------------
// Actual vs. Predicted: category counts for the picked community, model and dates
// ---------------------------------------------------------------------------
const predictionsModelSelect = document.getElementById('predictions-chart-model');
const predictionsSubtitle = document.getElementById('predictions-chart-subtitle');
const subredditSelect = document.getElementById('subreddit-select');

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
      legend: {position: 'top', align: 'end', labels: {color: bodyColor(), boxWidth: 16}}
    },
    scales: {
      x: {grid: {display: false}, ticks: {color: bodyColor()}},
      y: {
        beginAtZero: true,
        title: {display: true, text: 'Posts', color: bodyColor()},
        border: {color: borderColor()},
        grid: {color: borderColor()},
        ticks: {color: bodyColor(), precision: 0}
      }
    }
  }
});

const loadPredictions = (community, task) => {
  const key = keyOf(community, task);
  if (!state.predictions.has(key)) {
    state.predictions.set(key, fetchJSON(`data/models/${encodeURIComponent(community)}/${task}/predictions.json`).then(file => ({
      ...file,
      items: file.items.map(([id, date, actual, ...predicted]) => ({id, time: date ? parseISODate(date) : null, actual, predicted}))
    })));
  }
  return state.predictions.get(key);
};

let current = null; // {community, task, predictions} shown in the chart
let predictionsRange = null;

const showPredictions = available => {
  for (const id of ['predictions-controls', 'predictions-content', 'confusion-content']) {
    document.getElementById(id).classList.toggle('d-none', !available);
  }
  document.getElementById('predictions-empty').classList.toggle('d-none', available);
  document.getElementById('confusion-empty').classList.toggle('d-none', available);
};

const updatePredictionsChart = () => {
  if (!current || !predictionsRange) {
    return;
  }
  const {predictions, community, task} = current;
  const {noun, label} = state.index.tasks[task];
  const [from, to] = predictionsRange;
  const modelIndex = Number(predictionsModelSelect.value);
  const model = predictions.models[modelIndex];
  const items = predictions.items.filter(item => item.predicted[modelIndex] !== null &&
    (item.time === null || (item.time >= from && item.time <= to)));

  // Categories in the build script's order, then any other predicted label (e.g. INVALID)
  const predictedExtra = unique(items.map(item => item.predicted[modelIndex])).filter(name => !predictions.categories.includes(name));
  const categories = [...predictions.categories, ...predictedExtra];
  predictionsChart.data.labels = categories;
  predictionsChart.data.datasets[0].data = categories.map(name => items.filter(item => item.actual === name).length);
  predictionsChart.data.datasets[1].label = `Predicted (${model.name})`;
  predictionsChart.data.datasets[1].data = categories.map(name => items.filter(item => item.predicted[modelIndex] === name).length);
  predictionsChart.options.scales.y.title.text = `${noun[0].toUpperCase()}${noun.slice(1)}s`;
  predictionsChart.update();

  const correct = items.filter(item => item.predicted[modelIndex] === item.actual).length;
  const lines = [
    // A few-shot model (Qwen) isn't trained: its prompt's examples come from the other folds
    `${displayName(community)}, ${formatRange(from, to)}, ${pluralize(items.length, noun)}, each predicted ` +
      (/few-shot/i.test(model.name) ? 'with few-shot examples drawn from the other four folds' : 'by the model trained on the other four folds'),
    items.length === 0 ? `No ${noun}s in this range` :
      `${model.name}: ${correct} of ${items.length} correct (${Math.round((100 * correct) / items.length)}%)`
  ];
  // The table's numbers for this model come from other posts (or were entered by hand)
  const row = state.results.get(keyOf(community, task))?.models.find(entry => entry.name === model.name);
  if (row && row.test_set !== model.test_set) {
    lines.push(`From different ${noun}s (${pluralize(model.n, noun)}) than the table above, so its accuracy differs.`);
  }
  predictionsSubtitle.replaceChildren(...lines.map(line => createElement('div', '', line)));

  renderConfusion({items, modelIndex, model, categories: predictions.categories, predictedLabels: categories, community, noun, label, from, to});
};

predictionsModelSelect.addEventListener('change', updatePredictionsChart);
const predictionsDateRange = createDateRange('predictions-chart', (from, to) => {
  predictionsRange = [from, to];
  updatePredictionsChart();
});

const updatePredictionsSection = async () => {
  const community = state.community;
  const task = state.task;
  const entry = entryFor(community, task);
  if (!entry?.predictions) {
    current = null;
    showPredictions(false);
    predictionsSubtitle.textContent = displayName(community);
    document.getElementById('confusion-subtitle').textContent = '';
    return;
  }
  let predictions;
  try {
    predictions = await loadPredictions(community, task);
  } catch (error) {
    showLoadErrors([error.message]);
    showPredictions(false);
    return;
  }
  if (state.community !== community || state.task !== task) {
    return; // the selection changed while loading
  }
  showPredictions(true);
  // Every model in the table, in its order (then any model only in the predictions). A model
  // without predictions for this community is listed but disabled until build_models.py adds them.
  const previous = predictionsModelSelect.selectedOptions[0]?.dataset.name;
  const names = unique([...tableModelNames(task), ...predictions.models.map(model => model.name)]);
  predictionsModelSelect.replaceChildren(...names.map(name => {
    const index = predictions.models.findIndex(model => model.name === name);
    const option = new Option(index >= 0 ? name : `${name} — predictions not added yet`, index >= 0 ? String(index) : '');
    option.dataset.name = name;
    option.disabled = index < 0;
    return option;
  }));
  // Keep the model picked before (when switching community or task), else open on the default
  const enabled = [...predictionsModelSelect.options].filter(option => !option.disabled);
  const keep = enabled.find(option => option.dataset.name === previous) ??
    enabled.find(option => option.dataset.name === DEFAULT_CHART_MODEL) ?? enabled[0];
  predictionsModelSelect.value = keep.value;
  current = {community, task, predictions};

  const dates = predictions.items.filter(item => item.time !== null).map(item => item.time);
  if (dates.length > 0) {
    const toISO = time => new Date(time).toISOString().slice(0, 10);
    predictionsDateRange.setBounds({start: toISO(Math.min(...dates)), end: toISO(Math.max(...dates))});
  } else {
    predictionsRange = [-Infinity, Infinity];
    updatePredictionsChart();
  }
};

// ---------------------------------------------------------------------------
// Confusion Matrix: rows are the actual category, columns the predicted one, cells shaded from
// white to maroon by count; the last column is each row's recall
// ---------------------------------------------------------------------------
const mixWithWhite = (hex, amount) => {
  const channels = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${channels.map(channel => Math.round(255 + ((channel - 255) * amount))).join(', ')})`;
};

const renderConfusion = ({items, modelIndex, model, categories, predictedLabels, community, noun, label, from, to}) => {
  const counts = categories.map(actual => predictedLabels.map(predicted =>
    items.filter(item => item.actual === actual && item.predicted[modelIndex] === predicted).length));
  const max = Math.max(1, ...counts.flat());

  const topRow = createElement('tr');
  const corner = createElement('th', '', '');
  const predictedHeader = createElement('th', 'text-center text-body-secondary fw-normal', 'Predicted');
  predictedHeader.colSpan = predictedLabels.length;
  predictedHeader.scope = 'colgroup';
  topRow.append(corner, predictedHeader, createElement('th', '', ''));
  const headRow = createElement('tr');
  const actualHeader = createElement('th', 'text-body-secondary fw-normal', 'Actual');
  actualHeader.scope = 'col';
  headRow.append(actualHeader, ...predictedLabels.map(name => {
    const th = createElement('th', 'text-end', name);
    th.scope = 'col';
    return th;
  }));
  const recallHeader = createElement('th', 'text-end', 'Recall');
  recallHeader.scope = 'col';
  headRow.append(recallHeader);

  const rows = categories.map((actual, rowIndex) => {
    const row = createElement('tr');
    const name = createElement('th', 'fw-normal', actual);
    name.scope = 'row';
    row.append(name, ...counts[rowIndex].map(count => {
      const cell = createElement('td', 'text-end confusion-cell', count.toLocaleString('en-US'));
      if (count > 0) {
        const amount = 0.08 + (0.92 * count / max);
        cell.style.backgroundColor = mixWithWhite(MATRIX_COLOR, amount);
        cell.style.color = amount > 0.55 ? '#fff' : '';
      } else {
        cell.classList.add('text-body-secondary');
      }
      return cell;
    }));
    const total = counts[rowIndex].reduce((sum, count) => sum + count, 0);
    const correct = predictedLabels.includes(actual) ? counts[rowIndex][predictedLabels.indexOf(actual)] : 0;
    row.append(createElement('td', 'text-end', total === 0 ? MISSING : formatPercent(correct / total)));
    return row;
  });
  const head = createElement('thead');
  head.append(topRow, headRow);
  const body = createElement('tbody');
  body.append(...rows);
  document.getElementById('confusion-table').replaceChildren(head, body);
  document.getElementById('confusion-subtitle').textContent =
    `${model.name}, ${displayName(community)}, ${formatRange(from, to)}, ${pluralize(items.length, noun)}. ` +
    `Rows are the actual ${label.toLowerCase()}, columns the predicted one; darker cells hold more; recall is the share of each row predicted correctly.`;
};

// ---------------------------------------------------------------------------
// Community picker for the chart and confusion matrix: communities without predictions for the
// current task are listed but disabled
// ---------------------------------------------------------------------------
const fillChartCommunities = () => {
  subredditSelect.replaceChildren(...state.subreddits.map(subreddit => {
    const has = Boolean(entryFor(subreddit.name, state.task)?.predictions);
    const option = new Option(has ? subreddit.display_name : `${subreddit.display_name} (no predictions)`, subreddit.name);
    option.disabled = !has;
    return option;
  }));
  const keep = entryFor(state.community, state.task)?.predictions ? state.community : null;
  state.community = keep ?? state.subreddits.find(subreddit => entryFor(subreddit.name, state.task)?.predictions)?.name ??
    state.subreddits[0]?.name ?? null;
  subredditSelect.value = state.community;
  subredditSelect.disabled = state.subreddits.length === 0;
};

subredditSelect.addEventListener('change', () => {
  state.community = subredditSelect.value;
  updatePredictionsSection();
});

for (const input of document.querySelectorAll('input[name="model-task"]')) {
  input.addEventListener('change', () => {
    state.task = input.value;
    renderModelPerformance();
    fillChartCommunities();
    updatePredictionsSection();
  });
}

// ---------------------------------------------------------------------------
// Topic Map: one point per post or comment at the topic model's 2-D coordinates. Colored by
// topic, community, post or comment, post type or poster type. Coloring by topic uses the five
// largest topics' colors (the palette has five) and gray for the rest, with every topic's label
// at its center. Hover for details; click opens the post or comment on Reddit.
// ---------------------------------------------------------------------------
const TOPIC_COLORS = CATEGORY_COLORS.length;
const NO_TOPIC = -1;
const topicMap = {points: [], topics: new Map(), chart: null, communities: []};

const withAlpha = (hex, alpha) => {
  const channels = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${channels.join(', ')}, ${alpha})`;
};

// Category of a point and the categories in legend order, for each "Color by" choice
const colorSchemes = () => {
  const topicsBySize = [...topicMap.topics.values()].filter(topic => topic.topic !== NO_TOPIC).sort((a, b) => b.count - a.count);
  const largest = topicsBySize.slice(0, TOPIC_COLORS).map(topic => topic.label);
  const communityColors = new Map(topicMap.communities.map((community, index) => [community.display_name, CATEGORY_COLORS[index] || NEUTRAL_COLOR]));
  const whatOrder = unique(topicMap.communities.flatMap(community => community.whatOrder));
  const whoOrder = unique(topicMap.communities.flatMap(community => [...community.whoOrder, ...community.commentWhoOrder]));
  const whatColors = colorsFor(whatOrder);
  const whoColors = colorsFor(whoOrder);
  return {
    topic: {
      categoryOf: point => point.topic === NO_TOPIC ? 'No topic' : largest.includes(point.topicLabel) ? point.topicLabel : 'Other topics',
      categories: [...largest.map(name => ({name, color: CATEGORY_COLORS[largest.indexOf(name)]})),
        {name: 'Other topics', color: NEUTRAL_COLOR}, {name: 'No topic', color: NEUTRAL_COLOR, faint: true}]
    },
    community: {
      categoryOf: point => point.communityName,
      categories: [...communityColors].map(([name, color]) => ({name, color}))
    },
    kind: {
      categoryOf: point => point.kind === 'post' ? 'Posts' : 'Comments',
      categories: [{name: 'Posts', color: CATEGORY_COLORS[2]}, {name: 'Comments', color: CATEGORY_COLORS[3]}]
    },
    what: {
      categoryOf: point => point.kind === 'post' ? point.item.what[0] ?? 'Unknown' : 'Comments',
      categories: [...whatOrder.map(name => ({name, color: whatColors.get(name)})), {name: 'Comments', color: NEUTRAL_COLOR, faint: true}]
    },
    who: {
      categoryOf: point => point.item.who ?? 'Not labeled',
      categories: [...whoOrder.map(name => ({name, color: whoColors.get(name)})), {name: 'Not labeled', color: NEUTRAL_COLOR, faint: true}]
    }
  };
};

// Draws each topic's label at the median position of its visible points (when coloring by topic)
const topicLabelsPlugin = {
  id: 'topicLabels',
  afterDatasetsDraw(chart) {
    const labels = chart.$topicLabels ?? [];
    const {ctx, scales: {x, y}} = chart;
    ctx.save();
    ctx.font = `600 ${Chart.defaults.font.size}px ${Chart.defaults.font.family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = coreui.Utils.getStyle('--cui-body-bg') || '#fff';
    ctx.fillStyle = bodyColor();
    // Largest topics first; a label that would overlap one already drawn is skipped (its
    // points still name the topic on hover)
    const placed = [];
    const height = Chart.defaults.font.size + 4;
    for (const label of labels) {
      const px = x.getPixelForValue(label.x);
      const py = y.getPixelForValue(label.y);
      const width = ctx.measureText(label.text).width + 8;
      const box = {left: px - (width / 2), right: px + (width / 2), top: py - (height / 2), bottom: py + (height / 2)};
      if (placed.some(other => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)) {
        continue;
      }
      placed.push(box);
      ctx.strokeText(label.text, px, py);
      ctx.fillText(label.text, px, py);
    }
    ctx.restore();
  }
};

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const updateTopicMap = () => {
  const colorBy = document.getElementById('topic-map-color').value;
  const communityFilter = document.getElementById('topic-map-community').value;
  const points = topicMap.points.filter(point => !communityFilter || point.community === communityFilter);
  const scheme = colorSchemes()[colorBy];
  const byCategory = new Map(scheme.categories.map(category => [category.name, []]));
  for (const point of points) {
    const category = scheme.categoryOf(point);
    if (!byCategory.has(category)) {
      byCategory.set(category, []);
      scheme.categories.push({name: category, color: NEUTRAL_COLOR});
    }
    byCategory.get(category).push(point);
  }
  // Gray categories are drawn first so the colored points sit on top
  const drawOrder = [...scheme.categories].sort((a, b) => Number(b.color === NEUTRAL_COLOR) - Number(a.color === NEUTRAL_COLOR) || Number(Boolean(b.faint)) - Number(Boolean(a.faint)));
  topicMap.chart.data.datasets = drawOrder.map(category => ({
    label: category.name,
    data: byCategory.get(category.name),
    backgroundColor: withAlpha(category.color, category.faint ? 0.25 : category.color === NEUTRAL_COLOR ? 0.45 : 0.75),
    borderWidth: 0,
    pointRadius: 2.5,
    pointHoverRadius: 6,
    pointHoverBackgroundColor: category.color
  }));
  topicMap.chart.$topicLabels = colorBy === 'topic' ?
    [...topicMap.topics.values()]
      .filter(topic => topic.topic !== NO_TOPIC)
      .map(topic => ({topic, inTopic: points.filter(point => point.topic === topic.topic)}))
      .filter(({inTopic}) => inTopic.length >= 5)
      .sort((a, b) => b.inTopic.length - a.inTopic.length)
      .map(({topic, inTopic}) => ({text: topic.label, x: median(inTopic.map(point => point.x)), y: median(inTopic.map(point => point.y))})) :
    [];
  topicMap.chart.update();

  const legend = document.getElementById('topic-map-legend');
  legend.replaceChildren(...scheme.categories.filter(category => byCategory.get(category.name).length > 0).map(category => {
    const item = createElement('span');
    item.append(swatch(withAlpha(category.color, category.faint ? 0.4 : 1)), `${category.name} (${byCategory.get(category.name).length.toLocaleString('en-US')})`);
    return item;
  }));

  const posts = points.filter(point => point.kind === 'post').length;
  const times = points.map(point => point.item.time);
  const names = unique(points.map(point => point.communityName));
  document.getElementById('topic-map-subtitle').textContent = points.length === 0 ? 'No points' :
    `${pluralize(posts, 'post')} and ${pluralize(points.length - posts, 'comment')} from ${listFormat.format(names)}, ` +
    `${formatRange(Math.min(...times), Math.max(...times))}. Each point is a post or comment, placed by the topic model; ` +
    `points close together were assigned similar topics.${colorBy === 'topic' ? ' Labels mark topic centers (where they would overlap, only the larger topic is labeled).' : ''}`;
};

const createTopicMapChart = () => new Chart(document.getElementById('topic-map-chart'), {
  type: 'scatter',
  data: {datasets: []},
  plugins: [topicLabelsPlugin],
  options: {
    maintainAspectRatio: false,
    animation: false,
    plugins: {
      legend: {display: false},
      tooltip: {
        mode: 'nearest',
        intersect: true,
        external: detailsTooltip,
        callbacks: {
          title: items => {
            const point = items[0].raw;
            return point.kind === 'post' ? point.item.title :
              `Comment: ${point.item.body.length > 90 ? `${point.item.body.slice(0, 90).trim()}…` : point.item.body}`;
          },
          label: item => item.dataset.label
        }
      }
    },
    scales: {
      x: {display: false},
      y: {display: false}
    },
    onHover: (event, elements, chart) => {
      chart.canvas.style.cursor = elements.length > 0 ? 'pointer' : 'default';
    },
    interaction: {mode: 'nearest', intersect: true},
    // Opens the point the tooltip shows (where points overlap, that's the nearest one)
    onClick: (event, elements, chart) => {
      const active = chart.tooltip.getActiveElements()[0] ?? elements[0];
      const point = active && chart.data.datasets[active.datasetIndex].data[active.index];
      if (point?.url) {
        window.open(point.url, '_blank', 'noopener');
      }
    }
  }
});

const setupTopicMap = async () => {
  let file;
  let data;
  try {
    [file, data] = await Promise.all([fetchJSON('data/topic_map.json'), loadCommunities({comments: true})]);
  } catch (error) {
    showLoadErrors([error.message]);
    return;
  }
  if (!data) {
    return;
  }
  topicMap.communities = [...data.loaded.values()];
  for (const topic of file.topics) {
    topicMap.topics.set(topic.topic, topic);
  }
  const itemsById = new Map();
  for (const community of topicMap.communities) {
    for (const post of community.posts) {
      itemsById.set(`${community.name}/post/${post.id}`, post);
    }
    for (const comment of community.comments ?? []) {
      itemsById.set(`${community.name}/comment/${comment.id}`, comment);
    }
  }
  topicMap.points = file.points.flatMap(([id, community, kind, x, y, topic]) => {
    const item = itemsById.get(`${community}/${kind}/${id}`);
    if (!item) {
      return [];
    }
    const url = kind === 'post' ? item.url :
      item.post?.url ? `${item.post.url}${item.id}/` : `https://www.reddit.com/comments/${item.post_id}/_/${item.id}/`;
    return [{x, y, id, community, communityName: displayName(community), kind, topic, topicLabel: topicMap.topics.get(topic)?.label ?? `Topic ${topic}`, item, url}];
  });
  if (topicMap.points.length === 0) {
    return;
  }

  const communitySelect = document.getElementById('topic-map-community');
  communitySelect.replaceChildren(new Option('All communities', ''),
    ...unique(topicMap.points.map(point => point.community)).map(name => new Option(displayName(name), name)));
  document.getElementById('topic-map-empty').classList.add('d-none');
  document.getElementById('topic-map-controls').classList.remove('d-none');
  document.getElementById('topic-map-content').classList.remove('d-none');
  topicMap.chart = createTopicMapChart();
  topicMap.chart.$details = dataPoint => {
    const point = dataPoint.raw;
    const typeName = point.kind === 'post' ? 'Post type' : 'Comment type';
    return [
      `${point.communityName}, ${point.kind}, ${formatDate(point.item.time, {month: 'short', day: 'numeric', year: 'numeric'})}`,
      // The colored line above already names the topic when coloring by topic
      ...(dataPoint.dataset.label === point.topicLabel ? [] : [`Topic: ${point.topicLabel}`]),
      ...(point.item.who ? [`${point.kind === 'post' ? 'Poster' : 'Commenter'} type: ${point.item.who}`] : []),
      ...(point.item.what.length > 0 ? [`${typeName}: ${point.item.what.join(', ')}`] : [])
    ];
  };
  for (const id of ['topic-map-color', 'topic-map-community']) {
    document.getElementById(id).addEventListener('change', updateTopicMap);
  }
  updateTopicMap();
};

// ---------------------------------------------------------------------------
// Start: data/subreddits.json and data/models/index.json, then the results it lists
// ---------------------------------------------------------------------------
const init = async () => {
  try {
    [state.subreddits, state.index] = await Promise.all([fetchJSON('data/subreddits.json'), fetchJSON('data/models/index.json')]);
  } catch (error) {
    showLoadErrors([`${error.message}. Serve the dashboard with "python3 -m http.server" and run scripts/build_models.py.`]);
    subredditSelect.replaceChildren(new Option('No data'));
    return;
  }
  state.subreddits = state.subreddits.filter(subreddit => subreddit.ready);
  const loaded = await Promise.allSettled(state.index.results.map(async entry => {
    const results = await fetchJSON(`data/models/${encodeURIComponent(entry.community)}/${entry.task}/model_results.json`);
    state.results.set(keyOf(entry.community, entry.task), results);
  }));
  const errors = loaded.filter(result => result.status === 'rejected').map(result => result.reason.message);
  if (errors.length > 0) {
    showLoadErrors(errors);
  }

  document.getElementById('task-toggle').classList.toggle('d-none', !state.index.results.some(entry => entry.task === 'comments'));
  renderModelPerformance();
  fillChartCommunities();
  updatePredictionsSection();
  if (state.index.topic_map) {
    setupTopicMap();
  }
};

init();
