import * as api from '../api.js';
import { getUser, renderNav } from '../session.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';

renderNav(document.querySelector('#site-nav'));

const status = document.querySelector('#status');
const list = document.querySelector('#bookings');

function bookingCard(booking) {
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const title = booking.event?.title ?? 'Event booking';
  const when = booking.event?.startsAt ? formatDate(booking.event.startsAt) : formatDate(booking.createdAt);

  const items = [
    el('h2', { text: title }),
    el('p', { class: 'meta', text: `Reference: ${booking.reference} · Status: ${booking.status}` }),
    el('p', { class: 'meta', text: `${booking.quantity} ticket(s) · ${when}` }),
    el('p', { class: 'price', text: formatMoney(booking.amountCents) }),
  ];

  if (booking.status === 'pending') {
    const select = el('select', { 'aria-label': `Payment method for ${booking.reference}` }, [
      el('option', { value: 'tok_success', text: 'Test card that works' }),
      el('option', { value: 'tok_declined', text: 'Test card that is declined' }),
    ]);
    const payBtn = el('button', {
      type: 'button',
      class: 'primary',
      text: 'Pay now',
      onclick: async () => {
        errorBox.textContent = '';
        payBtn.disabled = true;
        try {
          await api.pay(booking.reference, select.value);
          await load();
        } catch (error) {
          errorBox.textContent = error.message;
          payBtn.disabled = false;
        }
      },
    });
    const cancelBtn = el('button', {
      type: 'button',
      text: 'Cancel booking',
      onclick: async () => {
        errorBox.textContent = '';
        cancelBtn.disabled = true;
        try {
          await api.cancelBooking(booking.reference);
          await load();
        } catch (error) {
          errorBox.textContent = error.message;
          cancelBtn.disabled = false;
        }
      },
    });
    items.push(el('div', { class: 'row-actions' }, [select, payBtn, cancelBtn]));
  }

  items.push(errorBox);
  return el('li', { class: 'card' }, items);
}

async function load() {
  const user = getUser();
  if (!user) {
    clear(list);
    status.replaceChildren('Please ', el('a', { href: '/login.html', text: 'log in' }), ' to see your tickets.');
    return;
  }
  if (user.role !== 'attendee') {
    clear(list);
    status.textContent = `Signed in as ${user.role}. Only attendee accounts have tickets.`;
    return;
  }

  status.textContent = 'Loading your tickets…';
  clear(list);
  try {
    const { bookings } = await api.listMyBookings();
    if (bookings.length === 0) {
      status.replaceChildren('You have no bookings yet. ', el('a', { href: '/', text: 'Browse events' }));
      return;
    }
    status.textContent = `${bookings.length} booking(s)`;
    list.append(...bookings.map(bookingCard));
  } catch (error) {
    status.textContent = `Could not load tickets: ${error.message}`;
  }
}

load();
