// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {STOREFRONT_ORIGIN, validateStorefrontOrigin} from '../storefront-origin.mjs';

test('storefront origin is the owner-designated HTTPS origin', () => {
  assert.equal(STOREFRONT_ORIGIN, 'https://notation.systems');
  assert.equal(validateStorefrontOrigin(STOREFRONT_ORIGIN), STOREFRONT_ORIGIN);
});

test('storefront origin refuses placeholders, credentials, paths and unexpected hosts', () => {
  for (const value of [
    'https://storefront-origin.example.invalid', 'https://example.com',
    'https://localhost', 'http://notation.systems',
    'https://notation.systems.evil.example', 'https://evil.example/notation.systems',
    'https://user:password@notation.systems', 'https://notation.systems:444',
    'https://notation.systems/collections/all', 'https://notation.systems/?next=shop',
    'https://notation.systems/#shop', '', null,
  ]) assert.throws(() => validateStorefrontOrigin(value), /storefront origin/i);
});

import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const read = name => readFile(new URL('../'+name, import.meta.url), 'utf8');
test('inlined and partial navigation is unavailable even without JavaScript', async () => {
  for (const file of ['index.html','partials/header.html','partials/footer.html']) {
    const html=await read(file);
    const links=[...html.matchAll(/<a\b[^>]*data-path="[^"]+"[^>]*>/g)];
    assert(links.length>0);
    for(const [tag] of links) {
      assert.doesNotMatch(tag,/\bhref=/);
      assert.match(tag,/role="link"/);
      assert.match(tag,/aria-disabled="true"/);
      assert.match(tag,/title="Storefront unavailable/);
    }
    if(file!=='partials/footer.html') assert.match(html,/Storefront unavailable<\/span>/);
  }
});
test('chrome cannot activate unverified paths, including a hostile data-path', async () => {
  const links=['/','/collections/all','//example.com'].map(path=>({
    attributes:{'data-path':path,href:'https://example.com'},
    removeAttribute(key){delete this.attributes[key];},
    setAttribute(key,value){this.attributes[key]=value;}
  }));
  const source=(await read('chrome.mjs')).replace(/^(\/\/[^\n]*\n)?import[^\n]+\n/,'$1');
  vm.runInNewContext(source,{
    STOREFRONT_ORIGIN,validateStorefrontOrigin,
    document:{querySelectorAll:()=>links,getElementById:()=>null}
  });
  for(const link of links){assert.equal(link.attributes.href,undefined);assert.equal(link.attributes['aria-disabled'],'true');}
});
