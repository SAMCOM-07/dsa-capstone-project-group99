import * as api from '../api.js';
import { getUser, renderNav } from '../session.js';
import { el, formatDate } from '../ui.js';

renderNav(document.querySelector('#site-nav'));

const status = document.querySelector('#status');
const section = document.querySelector('#checkin-section');
const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#event-select');
const resultBox = document.querySelector('#result');
const errorBox = document.querySelector('#error');

async function loadEvents() {
  try {
    const { events } = await api.listEvents();
    eventSelect.append(...events.map((ev) => el('option', { value: ev.id, text: `${ev.title} (${ev.city})` })));
  } catch {
    // Optional filter; staff can still check in without selecting an event.
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  resultBox.textContent = '';
  errorBox.textContent = '';
  const submitBtn = form.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  const data = new FormData(form);
  try {
    const res = await api.checkIn({
      token: String(data.get('token') ?? ''),
      eventId: String(data.get('eventId') ?? '') || undefined,
    });
    resultBox.textContent = `Admitted: ${res.reference} (${res.quantity} ticket(s), ${res.tierName ?? 'tier'}) at ${formatDate(res.checkedInAt)}`;
    form.querySelector('#ticket-token').value = '';
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    submitBtn.disabled = false;
  }
});

const user = getUser();
if (!user) {
  status.replaceChildren('Please ', el('a', { href: '/login.html', text: 'log in as staff' }), ' to check in tickets.');
} else if (user.role !== 'staff') {
  status.textContent = `Signed in as ${user.role}. Only staff accounts can check in tickets.`;
} else {
  section.hidden = false;
  loadEvents();
}
