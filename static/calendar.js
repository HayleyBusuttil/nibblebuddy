const modal = byId('eventModal');
let events = [];

const calendar = new FullCalendar.Calendar(byId('calendar'), {
  initialView: 'dayGridMonth',
  timeZone: 'local',
  height: 'auto',
  firstDay: 1,
  headerToolbar: { left: 'title', right: 'today prev,next' },
  buttonText: { today: 'Today' },
  displayEventTime: false, // the list beside it shows times
  dayMaxEvents: 2,
  events: (info, ok) => ok(events),
  dateClick: (info) => openModal(info.date),
});
calendar.render();

async function refresh() {
  try {
    events = await getJson('/events');
  } catch (e) {
    return toast(e.message);
  }
  calendar.refetchEvents();
  const now = new Date();
  const upcoming = events.map((e) => ({ ...e, at: new Date(e.start) })).filter((e) => e.at >= now).sort((a, b) => a.at - b.at).slice(0, 7);
  byId('eventList').replaceChildren(...(upcoming.length ? upcoming.map(row) : [Object.assign(document.createElement('li'), { textContent: 'Nothing planned. Pick a day to add something.' })]));
}

function row(e, i) {
  const li = document.createElement('li');
  li.style.setProperty('--n', i);
  const day = document.createElement('time');
  day.dateTime = e.start;
  day.append(Object.assign(document.createElement('b'), { textContent: e.at.getDate() }), e.at.toLocaleDateString([], { month: 'short' }));
  const text = document.createElement('div');
  text.append(Object.assign(document.createElement('strong'), { textContent: e.title }),
    `${e.at.toLocaleDateString([], { weekday: 'long' })} at ${e.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  li.append(day, text);
  if (e.removable) {
    const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Remove' });
    remove.setAttribute('aria-label', `Remove ${e.title}`);
    remove.onclick = async () => {
      try {
        await getJson(`/events/${encodeURIComponent(e.id)}`, { method: 'DELETE' });
        toast('Appointment removed');
        refresh();
      } catch (err) { toast(err.message); }
    };
    li.append(remove);
  }
  return li;
}

// datetime-local wants local time without a zone
const forInput = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function openModal(date = new Date(Date.now() + 86400000)) {
  const start = new Date(date);
  start.setHours(10, 0, 0, 0);
  byId('eventForm').reset();
  setText('eventError', '');
  byId('eventStart').value = forInput(start);
  byId('eventEnd').value = forInput(new Date(start.getTime() + 45 * 60000));
  modal.showModal();
  byId('eventTitle').focus();
}
byId('addEventBtn').onclick = () => openModal();
byId('closeModalBtn').onclick = () => modal.close();
modal.onclick = (e) => { if (e.target === modal) modal.close(); };

byId('eventForm').onsubmit = async (e) => {
  e.preventDefault();
  const iso = (id) => (byId(id).value ? new Date(byId(id).value).toISOString() : null);
  const button = e.submitter;
  if (button) button.disabled = true;
  try {
    await getJson('/add', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary: byId('eventTitle').value.trim(), start: iso('eventStart'), end: iso('eventEnd') }),
    });
    modal.close();
    toast('Appointment added');
    refresh();
  } catch (err) {
    setText('eventError', err.message);
  } finally {
    if (button) button.disabled = false;
  }
};

refresh();
setInterval(refresh, 60000);
