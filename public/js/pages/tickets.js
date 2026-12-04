import * as api from '../api.js';
import { getUser, renderNav } from '../session.js';
import { createQrSvg } from '../qr.js';
import { el, clear, formatMoney, formatDate, formatCountdown } from '../ui.js';

renderNav(document.querySelector('#site-nav'));

const status = document.querySelector('#status');
const list = document.querySelector('#bookings');
const waitlistSection = document.querySelector('#waitlist-section');
const waitlistList = document.querySelector('#waitlist');
let timers = [];

function clearTimers() {
  for (const t of timers) clearInterval(t);
  timers = [];
}

function waitlistCard(entry) {
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const title = entry.event?.title ?? 'Waitlist';
  const items = [
    el('h3', { text: `${title} — ${entry.tierName ?? 'Tier'}` }),
    el('p', { class: 'meta', text: `${entry.quantity} seat(s) · Status: ${entry.status}` }),
  ];

  if (entry.status === 'offered' && entry.offerExpiresAt) {
    const countdown = el('p', { class: 'countdown', role: 'timer', text: '' });
    const acceptBtn = el('button', {
      type: 'button',
      class: 'primary',
      text: 'Accept offer',
      onclick: async () => {
        errorBox.textContent = '';
        acceptBtn.disabled = true;
        try {
          await api.acceptWaitlistOffer(entry.id);
          await load();
        } catch (error) {
          errorBox.textContent = error.message;
          acceptBtn.disabled = false;
        }
      },
    });

    const expiresMs = new Date(entry.offerExpiresAt).getTime();
    const tick = () => {
      const secs = Math.ceil((expiresMs - Date.now()) / 1000);
      if (secs <= 0) {
        countdown.textContent = 'Offer expired.';
        acceptBtn.disabled = true;
        return;
      }
      countdown.textContent = `Offer expires in ${formatCountdown(secs)}`;
    };
    tick();
    timers.push(setInterval(tick, 1000));
    items.push(countdown, el('div', { class: 'row-actions' }, [acceptBtn]));
  }

  items.push(errorBox);
  return el('li', { class: 'card' }, items);
}

function bookingCard(booking) {
  const errorBox = el('p', { role: 'alert', class: 'error', text: '' });
  const cancelConfirmBox = el('div', { class: 'row-actions' });
  const title = booking.event?.title ?? 'Event booking';
  const when = booking.event?.startsAt ? formatDate(booking.event.startsAt) : formatDate(booking.createdAt);

  const items = [
    el('h2', { text: title }),
    el('p', { class: 'meta', text: `Reference: ${booking.reference} · Status: ${booking.status}` }),
    el('p', { class: 'meta', text: `${booking.quantity} ticket(s) · ${when}` }),
    el('p', { class: 'price', text: formatMoney(booking.amountCents) }),
  ];

  if (booking.refundCents !== undefined) {
    items.push(el('p', { class: 'meta', text: `Refunded: ${formatMoney(booking.refundCents)}` }));
  }

  if (booking.status === 'paid' && booking.qrToken) {
    items.push(
      el('div', { class: 'qr-box' }, [
        createQrSvg(booking.qrToken),
        el('p', { class: 'meta', text: `Ticket code: ${booking.qrToken}` }),
      ]),
    );
  }

  const actions = [];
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
    actions.push(select, payBtn);
  }

  if (booking.status === 'pending' || booking.status === 'paid') {
    const cancelBtn = el('button', {
      type: 'button',
      text: 'Cancel booking',
      onclick: async () => {
        errorBox.textContent = '';
        cancelBtn.disabled = true;
        try {
          const preview = await api.cancelPreview(booking.reference);
          cancelConfirmBox.replaceChildren(
            el('span', { class: 'meta', text: `Refund amount: ${formatMoney(preview.refundCents)} (${preview.percent}%).` }),
            el('button', {
              type: 'button',
              class: 'primary',
              text: 'Confirm cancel',
              onclick: async () => {
                errorBox.textContent = '';
                try {
                  await api.cancelBooking(booking.reference);
                  await load();
                } catch (err) {
                  errorBox.textContent = err.message;
                }
              },
            }),
            el('button', {
              type: 'button',
              text: 'Keep booking',
              onclick: () => {
                cancelConfirmBox.replaceChildren();
                cancelBtn.disabled = false;
              },
            }),
          );
        } catch (error) {
          errorBox.textContent = error.message;
          cancelBtn.disabled = false;
        }
      },
    });
    actions.push(cancelBtn);
  }

  if (actions.length) items.push(el('div', { class: 'row-actions' }, actions));
  items.push(cancelConfirmBox, errorBox);
  return el('li', { class: 'card' }, items);
}

async function load() {
  clearTimers();
  const user = getUser();
  if (!user) {
    waitlistSection.hidden = true;
    clear(list);
    status.replaceChildren('Please ', el('a', { href: '/login.html', text: 'log in' }), ' to see your tickets.');
    return;
  }
  if (user.role !== 'attendee') {
    waitlistSection.hidden = true;
    clear(list);
    status.textContent = `Signed in as ${user.role}. Only attendee accounts have tickets.`;
    return;
  }

  status.textContent = 'Loading your tickets…';
  clear(list);
  clear(waitlistList);
  try {
    const [{ bookings }, { entries }] = await Promise.all([api.listMyBookings(), api.listMyWaitlist()]);
    const activeEntries = entries.filter((e) => e.status === 'waiting' || e.status === 'offered');
    waitlistSection.hidden = activeEntries.length === 0;
    if (activeEntries.length > 0) {
      waitlistList.append(...activeEntries.map(waitlistCard));
    }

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
