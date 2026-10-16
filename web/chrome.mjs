// SPDX-License-Identifier: AGPL-3.0-only
import {STOREFRONT_ORIGIN, validateStorefrontOrigin} from './storefront-origin.mjs';

validateStorefrontOrigin(STOREFRONT_ORIGIN);
// No storefront routes have been verified. Keep static and scripted navigation
// unavailable rather than sending visitors to a parked domain or invented paths.
for (const link of document.querySelectorAll('[data-path]')) {
  link.removeAttribute('href');
  link.setAttribute('role', 'link');
  link.setAttribute('aria-disabled', 'true');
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
