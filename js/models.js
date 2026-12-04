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
 * Model Performance table (data/model_results.json), then Post Categories: Actual vs. Predicted
 * for the community picked in the card's dropdown.
 * Loads posts.json (for the community's date range) and predictions.json, not comments.json.
 */

// ---------------------------------------------------------------------------
// Model Performance: one column group per community in data/subreddits.json, one column per
// metric. Missing values show as "—"; the best value in each column is bold.
// ---------------------------------------------------------------------------
const MISSING = '—';

const renderModelPerformance = (results, subreddits) => {
  const {metrics, models} = results;
  const columns = subreddits.flatMap(subreddit => metrics.map(metric => ({subreddit, metric})));
  const valueOf = (model, {subreddit, metric}) => model.results?.[subreddit.name]?.[metric.id] ?? null;
  const best = columns.map(column => {
    const values = models.map(model => valueOf(model, column)).filter(value => value !== null);
    return values.length > 0 ? Math.max(...values) : null;
  });

  const modelHeader = createElement('th', 'align-bottom', 'Model');
  modelHeader.scope = 'col';
  modelHeader.rowSpan = 2;
  const groupRow = createElement('tr');
  groupRow.append(modelHeader, ...subreddits.map(subreddit => {
    const th = createElement('th', 'text-center', subreddit.display_name);
    th.scope = 'colgroup';
    th.colSpan = metrics.length;
    return th;
  }));
  const metricRow = createElement('tr');
  metricRow.append(...columns.map(({metric}) => {
    const th = createElement('th', 'text-end', metric.name);
    th.scope = 'col';
    return th;
  }));

  const rows = models.map(model => {
    const nameCell = createElement('th', 'fw-normal', model.name);
    nameCell.scope = 'row';
    const row = createElement('tr');
    row.append(nameCell, ...columns.map((column, index) => {
      const value = valueOf(model, column);
      const cell = createElement('td', 'text-end', value === null ? MISSING : value.toFixed(3));
      if (value !== null && value === best[index]) {
        cell.classList.add('fw-bold');
      }
      return cell;
    }));
    return row;
  });

  const table = document.getElementById('model-performance-table');
  table.tHead.replaceChildren(groupRow, metricRow);
  table.tBodies[0].replaceChildren(...rows);
  document.getElementById('model-performance-subtitle').textContent =
    `${results.task} classification, scores on each community's test set. Best value in each column in bold; ${MISSING} means not available yet.`;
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
const subredditSelect = document.getElementById('subreddit-select');
const loaded = new Map(); // name → community data
let current = null; // the community shown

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

const updatePredictionsSection = () => {
  const community = current;
  const hasPredictions = Boolean(community.predictions?.posts.length);
  predictionsControls.classList.toggle('d-none', !hasPredictions);
  predictionsContent.classList.toggle('d-none', !hasPredictions);
  predictionsEmpty.classList.toggle('d-none', hasPredictions);
  if (!hasPredictions) {
    predictionsEmpty.textContent = 'No model predictions for this community yet.';
    predictionsSubtitle.textContent = community.display_name;
    return;
  }
  predictionsModelSelect.replaceChildren(...community.predictions.models.map((model, index) => new Option(model.name, String(index))));
  predictionsDateRange.setBounds(community.range);
};


subredditSelect.addEventListener('change', () => {
  current = loaded.get(subredditSelect.value);
  updatePredictionsSection();
});

const loadModelPerformance = async subreddits => {
  try {
    renderModelPerformance(await fetchJSON('data/model_results.json'), subreddits);
  } catch (error) {
    document.getElementById('model-performance-subtitle').textContent = error.message;
  }
};

const init = async () => {
  const data = await loadCommunities({predictions: true});
  if (data) {
    loadModelPerformance(data.subreddits);
  }
  const first = fillCommunitySelect(subredditSelect, data);
  if (!first) {
    return;
  }
  for (const [name, community] of data.loaded) {
    loaded.set(name, community);
  }
  current = first;
  updatePredictionsSection();
};

init();
