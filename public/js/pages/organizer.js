import * as api from '../api.js';
import { getUser, renderNav } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

renderNav(document.querySelector('#site-nav'));

const status = document.querySelector('#status');
const createSection = document.querySelector('#create-section');
const eventsSection = document.querySelector('#events-section');
const createForm = document.querySelector('#create-event-form');
const createError = document.querySelector('#create-error');
const myEventsList = document.querySelector('#my-events');

function eventCard(event) {
  const cardError = el('p', { role: 'alert', class: 'error', text: '' });
  const isPublished = event.status === 'published';

  const toggleBtn = el('button', {
    type: 'button',
    class: isPublished ? '' : 'primary',
    text: isPublished ? 'Unpublish' : 'Publish',
    onclick: async () => {
      cardError.textContent = '';
      toggleBtn.disabled = true;
      try {
        if (isPublished) await api.unpublishEvent(event.id);
        else await api.publishEvent(event.id);
        await load();
      } catch (error) {
        cardError.textContent = error.message;
        toggleBtn.disabled = false;
      }
    },
  });

  const nameId = `tier-name-${event.id}`;
  const priceId = `tier-price-${event.id}`;
  const capId = `tier-cap-${event.id}`;
  const tierName = el('input', { id: nameId, name: 'name', type: 'text', required: true, placeholder: 'General' });
  const tierPrice = el('input', { id: priceId, name: 'priceNaira', type: 'number', min: 0, step: 1, required: true, placeholder: '5000' });
  const tierCap = el('input', { id: capId, name: 'capacity', type: 'number', min: 1, step: 1, required: true, placeholder: '100' });

  const tierForm = el('form', { class: 'filters' }, [
    el('div', { class: 'field' }, [el('label', { for: nameId, text: 'Tier name' }), tierName]),
    el('div', { class: 'field' }, [el('label', { for: priceId, text: 'Price (₦)' }), tierPrice]),
    el('div', { class: 'field' }, [el('label', { for: capId, text: 'Capacity' }), tierCap]),
    el('button', { type: 'submit', text: 'Add tier' }),
  ]);

  tierForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    cardError.textContent = '';
    const submitBtn = tierForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    try {
      await api.addTier(event.id, {
        name: tierName.value,
        priceCents: Math.round(Number(tierPrice.value) * 100),
        capacity: Number(tierCap.value),
      });
      await load();
    } catch (error) {
      cardError.textContent = error.message;
      submitBtn.disabled = false;
    }
  });

  const tiersList = event.tiers?.length
    ? el(
        'ul',
        { class: 'meta' },
        event.tiers.map((t) =>
          el('li', { text: `${t.name} — ${formatMoney(t.priceCents)} (${t.seatsLeft} / ${t.capacity} left)` }),
        ),
      )
    : el('p', { class: 'meta', text: 'No ticket tiers yet. Add one before publishing.' });

  return el('li', { class: 'card' }, [
    el('h3', { text: event.title }),
    el('p', {
      class: `badge ${isPublished ? 'badge-published' : 'badge-draft'}`,
      text: event.status,
    }),
    el('p', { class: 'meta', text: `${event.city}${event.venue ? ` · ${event.venue}` : ''} · ${formatDate(event.startsAt)}` }),
    tiersList,
    el('div', { class: 'row-actions' }, [toggleBtn]),
    tierForm,
    cardError,
  ]);
}

createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  createError.textContent = '';
  const submitBtn = createForm.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  const data = new FormData(createForm);
  const rawDate = String(data.get('startsAt') ?? '');
  try {
    await api.createEvent({
      title: String(data.get('title') ?? ''),
      city: String(data.get('city') ?? ''),
      venue: String(data.get('venue') ?? ''),
      startsAt: rawDate ? new Date(rawDate).toISOString() : '',
    });
    createForm.reset();
    await load();
  } catch (error) {
    createError.textContent = error.message;
  } finally {
    submitBtn.disabled = false;
  }
});

async function load() {
  const user = getUser();
  if (!user) {
    createSection.hidden = true;
    eventsSection.hidden = true;
    status.replaceChildren('Please ', el('a', { href: '/login.html', text: 'log in as an organizer' }), ' to manage events.');
    return;
  }
  if (user.role !== 'organizer') {
    createSection.hidden = true;
    eventsSection.hidden = true;
    status.textContent = `Signed in as ${user.role}. Only organizer accounts can create and manage events.`;
    return;
  }

  createSection.hidden = false;
  eventsSection.hidden = false;
  status.textContent = 'Loading your events…';
  clear(myEventsList);
  try {
    const { events } = await api.listMyEvents();
    status.textContent = events.length ? `${events.length} event(s)` : 'No events yet. Create your first draft below.';
    myEventsList.append(...events.map(eventCard));
  } catch (error) {
    status.textContent = `Could not load events: ${error.message}`;
  }
}

load();
