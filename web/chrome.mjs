import {STOREFRONT_ORIGIN} from './storefront-origin.mjs';

const origin = String(STOREFRONT_ORIGIN).replace(/\/$/, '');
for (const link of document.querySelectorAll('[data-path]')) {
  const path = link.getAttribute('data-path') || '/';
  link.href = origin + (path.startsWith('/') ? path : `/${path}`);
}

const menu = document.getElementById('menu-toggle');
const mobile = document.getElementById('mobile-nav');
if (menu && mobile) {
  const setOpen = open => {
    mobile.toggleAttribute('hidden', !open);
    menu.setAttribute('aria-expanded', String(open));
  };
  menu.addEventListener('click', () => setOpen(mobile.hasAttribute('hidden')));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || mobile.hasAttribute('hidden')) return;
    setOpen(false);
    menu.focus();
  });
}
