// Real-browser principal-panel assertions. No launch, publication or external target.
// Caller must provide a fresh synthetic demo page; do not run against user evidence.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
async function assertPanelTabs(page,{outputDir}={}){
 if(outputDir)await fs.mkdir(outputDir,{recursive:true});
 const tab=key=>page.locator('#tab-'+key),panel=key=>page.locator('#panel-'+key);
 const waitFrame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 async function checkActive(active){
  for(const key of ['setup','signals','evidence']){
   assert.equal(await tab(key).getAttribute('role'),'tab');
   assert.equal(await tab(key).getAttribute('aria-controls'),'panel-'+key);
   assert.equal(await panel(key).getAttribute('role'),'tabpanel');
   assert.equal(await panel(key).getAttribute('aria-labelledby'),'tab-'+key);
   assert.equal(await tab(key).getAttribute('aria-selected'),String(key===active));
   assert.equal(await tab(key).evaluate(el=>el.tabIndex),key===active?0:-1);
   assert.equal(await panel(key).isVisible(),key===active);
  }
  assert(await tab(active).evaluate(el=>el===document.activeElement),'Active tab should retain keyboard focus');
 }
 await page.waitForFunction(()=>document.getElementById('evidence-mode').textContent.includes('SYNTHETIC'));
 assert.equal(await page.evaluate(()=>typeof window.GaugeApp),'undefined','Charts must not initialize before first selection');
 assert.equal(await page.locator('script[src="./app.js"]').count(),0,'Application must remain lazy');
 await tab('setup').focus();await checkActive('setup');
 await page.keyboard.press('End');await checkActive('evidence');
 const originalHash=await page.locator('#evidence-input-hash').textContent();
 await page.locator('#evidence-next').click();
 await page.locator('#evidence-play').click();
 await tab('evidence').focus();await page.keyboard.press('ArrowLeft');await checkActive('signals');
 const evidencePosition=await page.locator('#evidence-position').textContent();
 assert.equal(await page.locator('#evidence-play').getAttribute('aria-pressed'),'false','Hidden evidence playback must pause');
 await page.waitForFunction(()=>window.GaugeApp&&document.querySelector('#thermal-chart svg'));
 await page.waitForTimeout(1300);
 assert.equal(await page.locator('#evidence-position').textContent(),evidencePosition,'Hidden frame position must remain stable');
 const initial=await page.evaluate(()=>window.GaugeApp.snapshot());
 assert.equal(initial.running,false);
 await page.locator('#gpu').uncheck();
 await page.locator('#inspect').focus();await page.keyboard.press('ArrowLeft');
 const selected=await page.evaluate(()=>window.GaugeApp.snapshot().selected);
 await page.locator('#run').click();
 await page.waitForFunction(count=>window.GaugeApp.snapshot().samples>count,initial.samples);
 await tab('signals').focus();await page.keyboard.press('Home');await checkActive('setup');
 await page.keyboard.press('End');await checkActive('evidence');
 const paused=await page.evaluate(()=>window.GaugeApp.snapshot());
 assert.equal(paused.running,false,'Hidden chart simulation must pause');
 await page.waitForTimeout(1100);
 assert.equal(await page.evaluate(()=>window.GaugeApp.snapshot().samples),paused.samples,'Hidden chart samples must remain stable');
 assert.equal(await page.locator('#evidence-input-hash').textContent(),originalHash);
 assert.equal(await page.locator('#evidence-position').textContent(),evidencePosition);
 await page.keyboard.press('ArrowLeft');await checkActive('signals');
 assert.equal(await page.evaluate(()=>window.GaugeApp.snapshot().samples),paused.samples);
 assert.equal(await page.evaluate(()=>window.GaugeApp.snapshot().selected),selected);
 assert.equal(await page.locator('#gpu').isChecked(),false);
 assert.equal(await page.locator('script[src="./app.js"]').count(),1,'Returning must not initialize a second application');
 await page.keyboard.press('ArrowRight');await checkActive('evidence');
 // Each pane gets an independent scroll position; sticky tabs remain reachable.
 await page.evaluate(()=>window.scrollTo({top:350,behavior:'instant'}));await waitFrame();
 const evidenceY=await page.evaluate(()=>window.scrollY);
 await tab('signals').click();await waitFrame();
 await page.evaluate(()=>window.scrollTo({top:650,behavior:'instant'}));await waitFrame();
 const signalY=await page.evaluate(()=>window.scrollY);
 await tab('evidence').click();await waitFrame();assert(Math.abs(await page.evaluate(()=>scrollY)-evidenceY)<=1,'Evidence scroll position not restored');
 await tab('signals').click();await waitFrame();assert(Math.abs(await page.evaluate(()=>scrollY)-signalY)<=1,'Signal scroll position not restored');
 for(const width of [375,1440]){
  await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
  for(const key of ['setup','signals','evidence']){
   await tab(key).click();await checkActive(key);await waitFrame();
   await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await waitFrame();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}px ${key}: document overflow`);
   assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).scrollBehavior),'auto','Reduced-motion scroll behavior');
   const buttons=await page.locator('[role=tab]').evaluateAll(els=>els.map(el=>{const b=el.getBoundingClientRect();return{width:b.width,height:b.height,left:b.left,right:b.right};}));
   assert(buttons.every(b=>b.height>=44&&b.left>=0&&b.right<=width+1),'Panel switcher must remain usable on screen');
   assert(buttons.every(b=>Math.abs(buttons[0].width-b.width)<=1),'All three panel buttons should align symmetrically');
   if(key==='signals')assert(await page.locator('#thermal-chart').evaluate(el=>el.clientWidth>0),'Visible chart cannot retain zero width');
   if(outputDir)await page.screenshot({path:path.join(outputDir,`microgauge-tabs-${key}-${width}.png`),fullPage:true});
  }
 }
 await tab('evidence').click();await checkActive('evidence');
 assert.equal(await page.locator('#evidence-input-hash').textContent(),originalHash);
 assert.equal(await page.locator('script[src="./app.js"]').count(),1);
 console.log('PASS real-browser three tabs: default Setup, ARIA/keyboard/focus, one lazy chart initialization, independent scroll positions, preserved source/frame/chart selection, hidden playback pauses, mobile controls and reduced-motion checks.');
}
module.exports={assertPanelTabs};
