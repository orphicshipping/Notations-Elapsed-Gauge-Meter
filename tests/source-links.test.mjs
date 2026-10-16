import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderSourceLink, sourceIdentity} from '../scripts/build.mjs';
const sha='7d85772a9f7013cea286807145d9cc111f983c2c';
test('build source link identifies exact revision and discloses modified builds',()=>{
 assert.match(renderSourceLink({revision:sha,dirty:false}),new RegExp('/tree/'+sha));
 assert.match(renderSourceLink({revision:sha,dirty:false}),/Source revision/);
 assert.match(renderSourceLink({revision:sha,dirty:true}),/local modifications/);
 assert.doesNotMatch(renderSourceLink({revision:sha,dirty:true}),/release tag/i);
});
test('unknown or malformed revisions cannot create misleading source links',()=>{
 for(const revision of [null,'main','v1','<script>','a'.repeat(39)]) {
  const html=renderSourceLink({revision,dirty:false});
  assert.match(html,/Source revision unavailable/);assert.doesNotMatch(html,/href=/);
 }
});
test('project and third-party licence links are usable without storefront routing',async()=>{
 const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');
 for(const href of ['../LICENSE.txt','./fonts/LICENSE.txt','./fonts/PIXELFONTS-LICENSE.txt','./vendor/THREE-LICENSE.txt'])
  assert(html.includes('href="'+href+'"'));
 assert.match(html,/data-build-source/);
});
test('AGPL source-code link to the public repository is visible in the footer and its inlined copy',async()=>{
 const link='href="https://github.com/notationsystems/Notations-MicroGauge-Demo"';
 for(const p of ['../web/index.html','../web/partials/footer.html']) assert((await readFile(new URL(p,import.meta.url),'utf8')).includes(link),p);
});

test('source identity requires readable Git revision and status; failures remain unknown',()=>{
 const root='/fixture';
 const run=(_cmd,args)=>args[0]==='rev-parse'?sha+'\n':'';
 assert.deepEqual(sourceIdentity(root,run),{revision:sha,dirty:false});
 assert.deepEqual(sourceIdentity(root,(_cmd,args)=>args[0]==='rev-parse'?sha:' M web/index.html'),{revision:sha,dirty:true});
 for(const failed of ['rev-parse','status']) {
  assert.deepEqual(sourceIdentity(root,(_cmd,args)=>{if(args[0]===failed)throw new Error('Git unavailable');return sha;}),{revision:null,dirty:false});
 }
});
