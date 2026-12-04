import * as api from '../api.js';
import { setSession, renderNav } from '../session.js';

renderNav(document.querySelector('#site-nav'));

const loginForm = document.querySelector('#login-form');
const loginStatus = document.querySelector('#login-status');
const signupForm = document.querySelector('#signup-form');
const signupStatus = document.querySelector('#signup-status');

function afterAuth(result) {
  setSession({ token: result.token, user: result.user });
  if (result.user.role === 'organizer') {
    location.href = '/organizer.html';
  } else if (result.user.role === 'attendee') {
    location.href = '/tickets.html';
  } else if (result.user.role === 'staff') {
    location.href = '/checkin.html';
  } else {
    location.href = '/';
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginStatus.textContent = '';
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  const data = new FormData(loginForm);
  try {
    const result = await api.login({
      email: String(data.get('email') ?? ''),
      password: String(data.get('password') ?? ''),
    });
    afterAuth(result);
  } catch (error) {
    loginStatus.textContent = error.message;
    button.disabled = false;
  }
});

signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  signupStatus.textContent = '';
  const button = signupForm.querySelector('button[type="submit"]');
  button.disabled = true;
  const data = new FormData(signupForm);
  try {
    const result = await api.signup({
      name: String(data.get('name') ?? ''),
      email: String(data.get('email') ?? ''),
      password: String(data.get('password') ?? ''),
      role: String(data.get('role') ?? 'attendee'),
    });
    afterAuth(result);
  } catch (error) {
    signupStatus.textContent = error.message;
    button.disabled = false;
  }
});
