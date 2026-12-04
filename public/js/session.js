// Client-side session storage (token + user profile) and shared header navigation.
const STORAGE_KEY = 'ticketing_session';

export function getSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getToken() {
  return getSession()?.token ?? null;
}

export function getUser() {
  return getSession()?.user ?? null;
}

export function setSession({ token, user }) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
}

export function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
}

export function renderNav(navEl) {
  if (!navEl) return;
  const user = getUser();
  navEl.replaceChildren();

  const addLink = (href, text) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    navEl.append(a);
  };

  addLink('/', 'Events');
  if (user?.role === 'attendee') addLink('/tickets.html', 'My tickets');
  if (user?.role === 'organizer') addLink('/organizer.html', 'Organizer');
  if (user?.role === 'staff') addLink('/checkin.html', 'Check-in');
  addLink('/docs', 'API docs');

  if (user) {
    const who = document.createElement('span');
    who.className = 'nav-user';
    who.textContent = `${user.email} (${user.role})`;
    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'nav-logout';
    logoutBtn.textContent = 'Log out';
    logoutBtn.addEventListener('click', () => {
      clearSession();
      location.href = '/';
    });
    navEl.append(who, logoutBtn);
  } else {
    addLink('./login.html', 'Log in');
  }
}
