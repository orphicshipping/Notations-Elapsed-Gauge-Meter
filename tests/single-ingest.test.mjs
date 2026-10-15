import test from 'node:test';
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import * as nodeAdapter from '../src/scientific.mjs';
import * as browser from '../src/browser.mjs';

test('ingested records produce unchanged reports in both adapters and cannot be forged', async () => {
  for (const scenario of browser.SCENARIOS) {
    const raw = browser.syntheticText(scenario), expected = nodeAdapter.analyze(raw);
    const n = nodeAdapter.ingest(raw), b = await browser.ingestText(raw);
    assert.deepEqual(nodeAdapter.analyzeSource(n), expected);
    assert.deepEqual(await browser.analyzeSource(b), expected);
    assert.equal(expected.inputSha256, n.sha256);
    assert.equal(expected.inputSha256, b.sha256);
    assert.throws(()=>nodeAdapter.analyzeSource({...n}), /ingested/);
    await assert.rejects(browser.analyzeSource({...b}), /ingested/);
    await assert.rejects(browser.analyzeSource(n), /ingested/);
    assert.throws(()=>nodeAdapter.analyzeSource(b), /ingested/);
  }
});

test('browser ingest then analysis parses original document and hashes source only once', async () => {
  const raw = browser.syntheticText('mixed');
  const parse = JSON.parse.bind(JSON), digest = crypto.subtle.digest.bind(crypto.subtle);
  let parses=0, sourceHashes=0, totalHashes=0;
  const p=mock.method(JSON,'parse',function(text,...args){if(text===raw)parses++;return parse(text,...args);});
  const d=mock.method(crypto.subtle,'digest',function(algorithm,bytes){totalHashes++;if(new TextDecoder().decode(bytes)===raw)sourceHashes++;return digest(algorithm,bytes);});
  try {
    const record=await browser.ingestText(raw), report=await browser.analyzeSource(record);
    assert.equal(report.inputSha256,record.sha256);
    assert.equal(parses,1);assert.equal(sourceHashes,1);assert.equal(totalHashes,3);
  } finally {p.mock.restore();d.mock.restore();}
});
