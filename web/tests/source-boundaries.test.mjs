// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
test('accepted renderer, geometry, model and PixelFonts retain original bytes',async()=>{
 const expected={
'model.js':'919cf6eff7389fb5dcf1173accbf9e0fc521984180fa05429ae3f8c7aa453057',
'geometry.mjs':'62c4d6454484a9c512eeb8e94297ed8071e9cb17866a6264b096a470978793e6',
'renderer.mjs':'af6beb01c61c84de9352667ae24b7e07d1a1633388aa7da223bf945f58709491',
'fonts/pixel-7x5_thin.ttf':'827d82efb5286ca9f6a78313dc2e4c08fc03fe84cbb3fab3da909cf5d8a7559a',
'fonts/pixel-11x5_thin.ttf':'0d21ad12cefbf3b9bf5c0b08527f9e7db49cc3467ccda8017d137d322cc53c2f',
'fonts/pixel-13x7_semibold.ttf':'488c11455f6fa25636ed1d570380a4a303168e809d0f85e04e67342b10079391'};
 for(const [file,hash] of Object.entries(expected))assert.equal(createHash('sha256').update(await readFile(new URL('../'+file,import.meta.url))).digest('hex'),hash,file);
});
test('public UI omits legacy owner context and keeps local-only CSP',async()=>{
 for(const name of ['index.html','app.js','evidence-controller.mjs']){
  const content=await readFile(new URL('../'+name,import.meta.url),'utf8');
  assert.doesNotMatch(content,/owner-reported|preparation artifacts|serial number|reader readiness|private capture/i,name);
 }
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/connect-src 'none'/);assert.match(html,/object-src 'none'/);
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]);assert.equal(new Set(ids).size,ids.length,'IDs unique');
 assert.equal((html.match(/<main[ >]/g)||[]).length,1);assert.equal((html.match(/<\/main>/g)||[]).length,1);
 assert.match(html,/class="skip-link" href="#tab-setup"/);
});
test('hash-pinned first-party files are licensed via REUSE.toml, not by editing their bytes',async()=>{
 const toml=await readFile(new URL('../../REUSE.toml',import.meta.url),'utf8');
 assert.match(toml,/SPDX-License-Identifier = "AGPL-3.0-only"/);
 for(const f of ['web/model.js','web/geometry.mjs','web/renderer.mjs']){assert(toml.includes('"'+f+'"'),f);assert.doesNotMatch((await readFile(new URL('../../'+f,import.meta.url),'utf8')).slice(0,200),/SPDX/,f);}
});
