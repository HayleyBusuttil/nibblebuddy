const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const photo = (v) => esc(PHOTO_BASE + encodeURIComponent(v.image_path || ''));
const most = (list) => {
  const n = {};
  list.forEach((x) => (n[x] = (n[x] || 0) + 1));
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
};
// A missing photo falls back to the cat icon
const mendPhotos = (el) => el.querySelectorAll('img').forEach((img) => (img.onerror = () => { img.onerror = null; img.src = document.querySelector('link[rel=icon]').href; }));
let logSize = 5;
let lastKey = '';
let current = [];

function group(visits) {
  const cats = new Map();
  for (const v of visits) {
    const cat = cats.get(v.cat_name) || { name: v.cat_name, breed: v.breed, info: v.insights || {}, visits: 0, grams: 0, last: v };
    cat.visits += 1;
    cat.grams += v.grams;
    cats.set(v.cat_name, cat);
  }
  return [...cats.values()];
}

function card(cat, i) {
  const f = cat.info;
  const known = f.min_weight && f.max_weight;
  const low = f.min_weight / 2.205; // the breed API reports pounds
  const high = f.max_weight / 2.205;
  const play = 30 + (Number(f.playfulness) || 3) * 5;
  const friendly = Number(f.children_friendly) || 3;
  const tip = friendly >= 4 ? 'Loves company. Great for active families.' : friendly === 3 ? 'Friendly, but enjoys quiet time now and then.' : 'Prefers calm spaces. Keep play sessions gentle.';
  return `<article class="card cat-card" style="--n:${i}">
    <div class="photo"><img src="${photo(cat.last)}" alt="${esc(cat.name)} at the feeder"><div><h2>${esc(cat.name)}</h2><p>${esc(cat.breed)}</p></div></div>
    <div class="cat-body">
      <p class="seen"><span>Last seen ${esc(timeAgo(cat.last.at))}</span><span class="badge">${esc(cat.last.behaviour)}</span></p>
      <dl><div><dt>Origin</dt><dd>${esc(f.origin || 'Unknown')}</dd></div>
        <div><dt>Lifespan</dt><dd>${esc(f.min_life_expectancy || '?')} to ${esc(f.max_life_expectancy || '?')} yrs</dd></div>
        <div><dt>Weight range</dt><dd>${known ? `${low.toFixed(1)} to ${high.toFixed(1)} kg` : 'Unknown'}</dd></div>
        <div><dt>Energy</dt><dd>${esc(f.energy_level || '?')}/5</dd></div></dl>
      <div class="care"><h3>Daily care (estimate)</h3><p>About ${play} minutes of play${known ? `, with a typical weight of ${((low + high) / 2).toFixed(1)} kg` : ''}.</p></div>
      <div class="care tip"><h3>Personal tip</h3><p>${tip}</p></div>
    </div>
  </article>`;
}

function drawBars(cats) {
  const ranked = [...cats].sort((a, b) => b.grams - a.grams);
  const max = Math.max(...ranked.map((c) => c.grams), 1);
  byId('bars').innerHTML = ranked.map((c) => `<div class="bar" title="${esc(c.name)}: ${Math.round(c.grams)} g over ${c.visits} visits">
    <span>${esc(c.name)}</span><b>${Math.round(c.grams)} g</b><div class="track"><i style="width:${((c.grams / max) * 100).toFixed(1)}%"></i></div></div>`).join('');
}

function drawLog() {
  byId('log').innerHTML = current.slice(0, logSize).map((v) => `<li><img src="${photo(v)}" alt="" width="52" height="52" loading="lazy">
    <div><b>${esc(v.cat_name)}</b> ${esc(did(v))}<span>${esc(timeAgo(v.at))}</span></div></li>`).join('');
  mendPhotos(byId('log'));
  byId('more').hidden = current.length <= logSize;
}

async function refresh() {
  try {
    current = await getJson('/insights/data');
  } catch (e) {
    return setText('summaryHeadline', 'The feeder is not answering. Trying again.');
  }
  if (!current.length) {
    setText('summaryHeadline', 'No detections yet');
    return setText('summarySub', 'Cats appear here after their first visit.');
  }
  const last = current[0];
  const topCat = most(current.map((v) => v.cat_name));
  setText('summaryHeadline', `You have ${current.length} total detections`);
  setText('summarySub', `${last.cat_name} ${did(last)}, ${timeAgo(last.at)}.`);
  setText('sumVisits', current.length);
  setText('sumTopCat', topCat);
  setText('sumTopBehaviour', most(current.map((v) => v.behaviour)));
  setText('sumLastSeen', timeAgo(last.at));
  const key = `${current.length} ${last.at}`;
  if (key === lastKey) return; // nothing new, so don't replay the entrance
  lastKey = key;
  const cats = group(current);
  byId('cats').innerHTML = cats.map(card).join('');
  mendPhotos(byId('cats'));
  drawBars(cats);
  drawLog();
}
byId('more').onclick = () => { logSize += 10; drawLog(); };
refresh();
setInterval(refresh, 15000);
