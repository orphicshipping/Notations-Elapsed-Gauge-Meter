import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('UI smoke uses only installed Chrome with sandbox enabled and bounded launch', async () => {
  const source = await readFile(new URL('../scripts/browser-smoke.cjs', import.meta.url), 'utf8');
  const invocation = source.match(/browser = await chromium\.launch\(([^;]+)\);/);
  assert.ok(invocation, 'one explicit launch expression');
  const options = JSON.parse(JSON.stringify(vm.runInNewContext(`(${invocation[1]})`, {process:{env:{}}})));
  assert.deepEqual(options, {channel:'chrome', headless:true, chromiumSandbox:true, timeout:30000});
  assert.equal((source.match(/chromium\.launch\(/g) || []).length, 1);
  assert.doesNotMatch(source, /CHROME_PATH|executablePath|ignoreDefaultArgs|--no-sandbox|--disable-setuid-sandbox/);
});
