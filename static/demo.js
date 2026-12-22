// Browser-only stand-in for the Flask routes, used on GitHub Pages.
// It follows the same rules as demo_data.py. What a visitor changes is kept
// in their own browser.
(function () {
  const CYCLE = 4 * 3600; // seconds between automatic refills
  const PORTION = 40;
  const SERVO_TIME = 8;
  const EXTRA_PORTION = 5;
  const BOWL_LIMIT = 60;
  const HUMIDITY_LIMIT = 70;
  const DAMP_TIME = 60;

  const CATS = {
    Milo: {
      breed: 'Bombay', images: ['Milo_20251108_160646.jpg', 'Milo_20251108_161349.jpg', 'Milo_20251119_200756.jpg'],
      insights: { origin: 'United States', min_life_expectancy: 12, max_life_expectancy: 16, min_weight: 8, max_weight: 11, energy_level: 3, playfulness: 4, children_friendly: 4 },
    },
    Luna: {
      breed: 'Birman', images: ['Luna_20251108_160722.jpg', 'Luna_20251119_201017.jpg'],
      insights: { origin: 'Burma', min_life_expectancy: 12, max_life_expectancy: 16, min_weight: 7, max_weight: 12, energy_level: 2, playfulness: 3, children_friendly: 5 },
    },
    Freja: {
      breed: 'Bengal', images: ['Freja_20251108_161449.jpg'],
      insights: { origin: 'United States', min_life_expectancy: 12, max_life_expectancy: 16, min_weight: 8, max_weight: 15, energy_level: 5, playfulness: 5, children_friendly: 3 },
    },
  };

  // ---------- visitor state ----------
  const KEY = 'nibblebuddy.demo';
  let state = {};
  try { state = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage blocked: changes last until the page closes */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* as above */ } };

  const seconds = () => Date.now() / 1000;
  const iso = (t) => new Date(t * 1000).toISOString();
  const round1 = (n) => Math.round(n * 10) / 10;

  // Small seeded generator (mulberry32): the same cycle always gives the same visits
  function seeded(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const known = new Map();
  function visitsIn(cycle) {
    if (known.has(cycle)) return known.get(cycle);
    const rnd = seeded(cycle);
    const between = (a, b) => a + rnd() * (b - a);
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const start = cycle * CYCLE;
    const names = Object.keys(CATS);
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    const grams = names.map(() => between(10, 15));
    const scale = between(36, 38) / grams.reduce((a, b) => a + b);
    const visits = names.map((cat, i) => {
      const begin = start + ([14, 72, 131][i] + between(0, 28)) * 60;
      return { cat, start: begin, end: begin + between(100, 210), grams: grams[i] * scale, behaviour: 'Eating' };
    });
    const begin = start + (190 + between(0, 35)) * 60;
    visits.push({ cat: pick(names), start: begin, end: begin + between(15, 60), grams: 0, behaviour: pick(['Sitting', 'Passing By', 'Standing']) });
    visits.forEach((v) => (v.image = pick(CATS[v.cat].images)));
    known.set(cycle, visits);
    return visits;
  }

  // ---------- sensors ----------
  function weightAt(t) {
    const cycle = Math.floor(t / CYCLE);
    const start = cycle * CYCLE;
    const leftOver = Math.max(0, PORTION - visitsIn(cycle - 1).reduce((sum, v) => sum + v.grams, 0));
    let weight = leftOver + (PORTION - leftOver) * Math.min(1, (t - start) / SERVO_TIME);
    for (const v of visitsIn(cycle)) weight -= v.grams * Math.min(1, Math.max(0, (t - v.start) / (v.end - v.start)));
    for (const at of state.extra || []) if (start <= at && at <= t) weight += EXTRA_PORTION;
    return round1(Math.max(0, weight));
  }

  function humidityAt(t) {
    let value = 53 + 5 * Math.sin((t / 86400) * 2 * Math.PI) + 1.6 * Math.sin(t / 1900) + 0.5 * Math.sin(t / 37);
    const age = t - (state.damp ?? -1e9);
    if (age >= 0 && age < DAMP_TIME) value += (84 - value) * Math.min(1, age / 4, (DAMP_TIME - age) / 8);
    return round1(value);
  }

  function rowAt(t) {
    const weight = weightAt(t);
    const humidity = humidityAt(t);
    const open = t % CYCLE < SERVO_TIME || (state.extra || []).some((at) => t - at >= 0 && t - at < 4);
    return {
      at: iso(t),
      temperature: round1(21.4 + 1.3 * Math.sin((t / 86400) * 2 * Math.PI - 1) + 0.2 * Math.sin(t / 700)),
      humidity,
      food_weight: weight,
      bowl_state: weight < 5 ? 'Empty' : weight > 30 ? 'Full' : 'Partial',
      servo_state: open ? 'Open' : 'Closed',
      food_spoiled: humidity > HUMIDITY_LIMIT,
    };
  }

  function history() {
    const now = seconds();
    return Array.from({ length: 289 }, (_, i) => rowAt(now - (288 - i) * 300));
  }

  function catVisits() {
    const now = seconds();
    const from = now - 48 * 3600;
    const found = [];
    for (let cycle = Math.floor(from / CYCLE); cycle <= Math.floor(now / CYCLE); cycle++) {
      for (const v of visitsIn(cycle)) {
        if (v.start < from || v.end > now) continue;
        found.push({
          cat_name: v.cat, breed: CATS[v.cat].breed, image_path: v.image, at: iso(v.start), ended_at: iso(v.end),
          behaviour: v.behaviour, grams: round1(v.grams), insights: CATS[v.cat].insights,
        });
      }
    }
    return found.reverse();
  }

  // ---------- controls ----------
  function dispense() {
    const now = rowAt(seconds());
    if (now.food_spoiled) return { ok: false, message: 'The air is too damp, so the feeder is keeping the food sealed.' };
    if (now.food_weight + EXTRA_PORTION > BOWL_LIMIT) return { ok: false, message: 'The bowl is full. Let someone eat first.' };
    const t = seconds();
    // Yesterday's presses still show in the 24-hour chart, so keep them that long
    state.extra = [...(state.extra || []).filter((at) => at > t - 90000), t];
    save();
    return { ok: true, message: '5 g on its way.' };
  }

  function damp() {
    state.damp = seconds();
    save();
    return { ok: true, message: 'Damp air on the way. Watch the safety lock.' };
  }

  // ---------- calendar ----------
  function events() {
    const plan = [
      [-9, 10, 30, 'Freja: nail trim'], [-4, 16, 0, 'Clean the feeder'], [1, 9, 30, 'Milo: yearly check-up'],
      [3, 18, 0, 'Food delivery'], [6, 11, 0, 'Luna: grooming'], [10, 16, 0, 'Clean the feeder'],
      [13, 15, 15, 'Freja: booster vaccine'], [20, 9, 0, 'Flea treatment, all cats'],
      [24, 16, 0, 'Clean the feeder'], [34, 10, 0, 'Luna: dental check'],
    ];
    const builtIn = plan.map(([days, hour, minute, title]) => {
      const start = new Date();
      start.setDate(start.getDate() + days);
      start.setHours(hour, minute, 0, 0);
      return { id: `demo-${days}`, title, start: start.toISOString(), end: new Date(start.getTime() + 45 * 60000).toISOString() };
    });
    return [...builtIn, ...(state.events || []).map((e) => ({ ...e, removable: true }))];
  }

  function addEvent({ summary, start, end }) {
    if (!start || !end) throw new Error('Enter a start and an end time.');
    if (!summary) throw new Error('Give the appointment a name.');
    if (new Date(start) >= new Date(end)) throw new Error('The end has to be after the start.');
    state.events = [...(state.events || []), { id: `mine-${Date.now()}`, title: summary.slice(0, 60), start, end }];
    save();
    return { ok: true };
  }

  const routes = {
    'GET /feeder/data': () => rowAt(seconds()),
    'GET /feeder/history': history,
    'GET /insights/data': catVisits,
    'GET /events': events,
    'POST /feeder/dispense': dispense,
    'POST /feeder/damp': damp,
    'POST /add': (body) => addEvent(JSON.parse(body)),
  };

  window.getJson = async (url, { method = 'GET', body } = {}) => {
    if (method === 'DELETE') {
      const id = decodeURIComponent(url.split('/').pop());
      state.events = (state.events || []).filter((e) => e.id !== id);
      save();
      return { ok: true };
    }
    return routes[`${method} ${url}`](body);
  };
})();
