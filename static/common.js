// Shared helpers
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const byId = (id) => document.getElementById(id);
const setText = (id, value) => { const el = byId(id); if (el && el.textContent !== String(value)) el.textContent = value; };
async function getJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'NibbleBuddy is not answering.');
  return data;
}
function timeAgo(iso) {
  const mins = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(iso).toLocaleDateString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' });
}
const did = (v) => v.behaviour === 'Eating' ? `ate ${Math.round(v.grams)} g`
  : v.behaviour === 'Passing By' ? 'passed by' : v.behaviour === 'Unknown' ? 'came by' : `was ${v.behaviour.toLowerCase()} nearby`;
let toastTimer;
function toast(message) {
  const el = byId('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3600);
}
