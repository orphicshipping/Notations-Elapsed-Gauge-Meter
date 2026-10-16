// SPDX-License-Identifier: AGPL-3.0-only
/** Owner-designated origin. This configuration does not assert route availability. */
export const STOREFRONT_ORIGIN = 'https://notation.systems';

/** Reject placeholders and URL components that could disguise another destination. */
export function validateStorefrontOrigin(value) {
  if (typeof value !== 'string' || value !== 'https://notation.systems') {
    throw new TypeError('Invalid storefront origin: expected the owner-designated HTTPS origin');
  }
  return value;
}
validateStorefrontOrigin(STOREFRONT_ORIGIN);
