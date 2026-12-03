import * as api from '../api.js';
import { renderNav } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

renderNav(document.querySelector('#site-nav'));

const form = document.querySelector('#filters');
const list = document.querySelector('#events');
const status = document.querySelector('#status');
const citySelect = document.querySelector('#city');

function readFilters() {
  const data = new FormData(form);
  const maxNaira = data.get('maxPrice');
  return {
    q: data.get('q'),
    city: data.get('city'),
    sort: data.get('sort'),
    // The screen takes naira; the API takes whole cents. Convert once, here.
    maxPriceCents: maxNaira === '' ? undefined : Math.round(Number(maxNaira) * 100),
  };
}

function card(event) {
  const minPriceCents = event.minPriceCents ?? (event.tiers?.length ? Math.min(...event.tiers.map((t) => t.priceCents)) : null);
  const left = event.seatsLeft ?? (event.tiers ? event.tiers.reduce((sum, t) => sum + t.seatsLeft, 0) : 0);
  return el('li', { class: 'card' }, [
    el('h2', {}, [el('a', { href: `./event.html?id=${encodeURIComponent(event.id)}`, text: event.title })]),
    el('p', { class: 'meta', text: event.venue ? `${event.city} · ${event.venue}` : event.city }),
    el('p', { class: 'meta', text: formatDate(event.startsAt) }),
    minPriceCents !== null
      ? el('p', { class: 'price', text: `From ${formatMoney(minPriceCents)}` })
      : el('p', { class: 'meta', text: 'No tiers yet' }),
    left === 0
      ? el('p', { class: 'badge badge-soldout', text: 'Sold out' })
      : el('p', { class: 'meta', text: `${left} seats left` }),
  ]);
}

async function load() {
  status.textContent = 'Loading events…';
  clear(list);
  const filters = readFilters();
  const hasFilters = Boolean(filters.q || filters.city || filters.maxPriceCents !== undefined);
  try {
    const { events } = await api.listEvents(filters);
    if (events.length === 0) {
      status.textContent = hasFilters
        ? 'No events match. Try changing the filters.'
        : 'No published events yet.';
      return;
    }
    status.textContent = `${events.length} event(s) found`;
    list.append(...events.map(card));
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

async function fillCities() {
  const { events } = await api.listEvents();
  const cities = [...new Set(events.map((e) => e.city))].sort();
  citySelect.append(...cities.map((city) => el('option', { value: city, text: city })));
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  load();
});
for (const id of ['city', 'sort']) {
  document.querySelector(`#${id}`).addEventListener('change', load);
}

await fillCities();
load();
