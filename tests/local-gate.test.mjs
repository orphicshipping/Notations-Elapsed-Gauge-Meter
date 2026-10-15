import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('local verify gate uses installed tooling and no implicit browser or remote actions', async () => {
 const script=await readFile(new URL('../tools/verify.sh',import.meta.url),'utf8');
 assert.match(script,/set -eu/);assert.match(script,/npm test/);assert.match(script,/npm run build/);
 assert.match(script,/git diff --check/);assert.match(script,/not run/);
 assert.doesNotMatch(script,/npm (?:install|ci)|npx|git (?:push|fetch)|curl|wget|playwright install/);
});
