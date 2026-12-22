// ---------- live readings ----------
let shownWeight = 0;
function countTo(target) {
  const from = shownWeight;
  shownWeight = target;
  if (reduced || Math.abs(target - from) < 1) return setText('weight', Math.round(target));
  const start = performance.now();
  (function tick(now) {
    const p = Math.min(1, (now - start) / 900);
    setText('weight', Math.round(from + (target - from) * (1 - (1 - p) ** 3)));
    if (p < 1 && shownWeight === target) requestAnimationFrame(tick);
  })(start);
}

async function loadSensors() {
  let now;
  try {
    now = await getJson('/feeder/data');
  } catch (e) {
    setText('statusHeadline', 'The feeder is not answering. Trying again.');
    return;
  }
  if (!now) return setText('statusHeadline', 'No readings from the feeder yet');

  const weight = now.food_weight ?? 0;
  const locked = now.food_spoiled;
  countTo(weight);
  byId('ringFill').style.strokeDashoffset = 1 - Math.min(1, weight / 60);
  setText('bowlState', { Empty: 'Nearly empty', Full: 'Full', Partial: 'Partly full' }[now.bowl_state] || now.bowl_state);
  setText('temp', now.temperature === null ? 'No reading' : `${now.temperature.toFixed(1)} °C`);
  setText('hum', now.humidity === null ? 'No reading' : `${Math.round(now.humidity)}%`);
  setText('servo', now.servo_state);
  setText('updated', new Date(now.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  byId('statusCard').classList.toggle('locked', locked);
  setText('statusHeadline', locked ? 'Dispensing blocked' : 'System operating normally');
  setText('statusTip', locked ? 'Humidity is high, so dispensing is blocked to protect food quality.'
    : now.bowl_state === 'Empty' ? 'The bowl is nearly empty. The feeder will refill it soon.'
    : now.bowl_state === 'Full' ? 'The bowl is full. No action needed.' : 'The bowl is partly full. Monitoring consumption.');
}

// ---------- charts ----------
const charts = {};
const ink = '#3f3d2e';
const grid = '#ece6dc';
Chart.defaults.font.family = 'Poppins, sans-serif';
Chart.defaults.font.size = 12;
Chart.defaults.color = '#6b6f66';

const crosshair = {
  id: 'crosshair',
  afterDatasetsDraw(chart) {
    const [point] = chart.tooltip?.getActiveElements() ?? [];
    if (!point) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(point.element.x, chartArea.top);
    ctx.lineTo(point.element.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};
const limitLine = {
  id: 'limit',
  afterDatasetsDraw({ ctx, chartArea, scales, options }) {
    const limit = options.plugins.limit?.at;
    if (!limit) return;
    const y = scales.y.getPixelForValue(limit);
    ctx.save();
    ctx.strokeStyle = '#b4472f';
    ctx.fillStyle = '#9c3a24';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(chartArea.left, y);
    ctx.lineTo(chartArea.right, y);
    ctx.stroke();
    ctx.font = '600 13px Poppins, sans-serif';
    ctx.fillText('Locks at 70%', chartArea.left + 6, y - 7);
    ctx.restore();
  },
};

function drawLine(id, rows, key, unit, color, fill, y, limit) {
  const labels = rows.map((r) => new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  const data = rows.map((r) => r[key]);
  if (charts[id]) {
    Object.assign(charts[id].data, { labels });
    charts[id].data.datasets[0].data = data;
    return charts[id].update('none');
  }
  charts[id] = new Chart(byId(id), {
    type: 'line',
    data: { labels, datasets: [{ data, borderColor: color, backgroundColor: fill, fill: true, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: color, pointHoverBorderColor: '#fff', pointHoverBorderWidth: 2 }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: reduced ? false : { duration: 900 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false }, limit: { at: limit },
        tooltip: { displayColors: false, backgroundColor: ink, padding: 10, callbacks: { label: (c) => `${Math.round(c.raw)}${unit}` } },
      },
      scales: {
        x: { grid: { display: false }, border: { color: grid }, ticks: { autoSkip: true, maxTicksLimit: 6, maxRotation: 0 } },
        y: { ...y, grid: { color: grid }, border: { display: false }, ticks: { maxTicksLimit: 5 } },
      },
    },
    plugins: [crosshair, limitLine],
  });
}

async function loadTrends() {
  try {
    const rows = await getJson('/feeder/history');
    if (!rows.length) return;
    drawLine('weightChart', rows, 'food_weight', ' g', '#c9722c', '#f0a96e33', { min: 0, suggestedMax: 50 });
    drawLine('humidityChart', rows, 'humidity', '%', '#5f7f5f', '#8ca98c33', { suggestedMin: 30, suggestedMax: 90 }, 70);
  } catch (e) { console.error(e); }
}

// ---------- demo controls ----------
async function press(button, url) {
  button.disabled = true;
  try {
    const result = await getJson(url, { method: 'POST' });
    toast(result.message);
    if (url.endsWith('dispense')) {
      if (!result.ok && !reduced) button.animate([0, -5, 5, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 380);
    }
    setTimeout(loadSensors, result.ok ? 650 : 0);
  } catch (e) {
    toast(e.message);
  } finally {
    setTimeout(() => (button.disabled = false), 700);
  }
}
byId('dispense')?.addEventListener('click', (e) => press(e.currentTarget, '/feeder/dispense'));
byId('damp')?.addEventListener('click', (e) => press(e.currentTarget, '/feeder/damp'));

// ---------- camera ----------
// The Pi is offline in the demo, so show its most recent captures in turn
async function showCaptures() {
  const frames = byId('frames');
  if (!frames) return;
  let visits = [];
  try { visits = await getJson('/insights/data'); } catch (e) { console.error(e); }
  const seen = new Set();
  visits = visits.filter((v) => v.image_path && !seen.has(v.image_path) && seen.add(v.image_path)).slice(0, 5);
  if (!visits.length) return setText('caption', 'No captures yet');

  const slides = visits.map((v) => {
    const slide = document.createElement('div');
    const src = PHOTO_BASE + encodeURIComponent(v.image_path);
    for (const alt of ['', `Camera capture of ${v.cat_name}`]) slide.append(Object.assign(new Image(), { src, alt }));
    return slide;
  });
  const dots = visits.map((v, i) => {
    const dot = Object.assign(document.createElement('button'), { type: 'button', onclick: () => show(i) });
    dot.setAttribute('aria-label', `Show ${v.cat_name}, ${timeAgo(v.at)}`);
    return dot;
  });
  frames.replaceChildren(...slides);
  byId('dots').replaceChildren(...dots);
  let timer;
  function show(i) {
    slides.forEach((s, n) => s.classList.toggle('on', n === i));
    dots.forEach((d, n) => d.toggleAttribute('aria-current', n === i));
    setText('caption', `Capture: ${visits[i].cat_name} (${visits[i].breed}), ${timeAgo(visits[i].at)}`);
    clearTimeout(timer);
    if (!reduced) timer = setTimeout(() => show((i + 1) % slides.length), 5000);
  }
  show(0);
}

loadSensors();
loadTrends();
showCaptures();
setInterval(loadSensors, 2000);
setInterval(loadTrends, 30000);
