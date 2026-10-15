// Independent layout assertions. No browser launch, network target or publication.
// Call only from an authorized real-browser run after opening the built /web/ page.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

async function assertLayout(page, {outputDir} = {}) {
  if (outputDir) await fs.mkdir(outputDir, {recursive:true});
  const raw = await page.evaluate(async () => {
    const {syntheticEnvelope} = await import(new URL('../src/browser.mjs', document.baseURI).href);
    const data = structuredClone(syntheticEnvelope('passing'));
    data.evidence.sessionId = 'layout-synthetic-' + 'session_'.repeat(24);
    data.provenance.sourceId = 'invented-source-' + 'identity_'.repeat(28);
    data.provenance.description = 'Invented layout stress fixture only. Long identities must wrap without shifting numeric columns. No measured evidence or hardware authority.';
    data.evidence.frames[0].id = 'layout-frame-' + 'position_'.repeat(24);
    data.evidence.frames[0].readings[0].resourceId = 'invented-resource-' + 'resource_'.repeat(24);
    data.evidence.frames[0].readings[0].sensorEvidenceId = 'asserted-only-' + 'reference_'.repeat(23);
    data.evidence.frames[0].readings[0].value = 79.99999999999999;
    data.evidence.frames[0].readings[1].value = 0.0000001;
    return JSON.stringify(data);
  });
  await page.locator('#evidence-file').setInputFiles({name:'synthetic-layout-stress.json',mimeType:'application/json',buffer:Buffer.from(raw)});
  await page.waitForFunction(() => document.getElementById('evidence-session').textContent.startsWith('layout-synthetic-') && !document.getElementById('evidence-download').disabled);
  assert.equal(await page.locator('#evidence-readings tr').first().locator('td').nth(1).textContent(), '79.99999999999999 °C');
  assert.match(await page.locator('#evidence-verdict').textContent(), /ASSERTIONS PASS/);
  await page.locator('.evidence-method').evaluate(el => {el.open=true;});
  await page.evaluate(() => document.fonts.ready);
  const reports=[];
  for (const width of [320,375,768,1440]) {
    await page.setViewportSize({width,height:1050});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const geometry = await page.evaluate(() => {
      const box = el => {const b=el.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height};};
      const table = (bodyId,numericColumns) => {
        const tbody=document.getElementById(bodyId),table=tbody.closest('table'),wrap=table.closest('.evidence-table-wrap');
        const headers=[...table.querySelectorAll('thead th')];
        return {table:box(table),wrap:box(wrap),layout:getComputedStyle(table).tableLayout,overflow:getComputedStyle(wrap).overflowX,clientWidth:wrap.clientWidth,scrollWidth:wrap.scrollWidth,
          headers:headers.map(h=>({text:h.textContent.trim(),column:h.dataset.column,scope:h.scope,box:box(h),align:getComputedStyle(h).textAlign})),
          rows:[...tbody.rows].map(row=>[...row.cells].map((cell,i)=>({text:cell.textContent,column:cell.dataset.column,span:cell.colSpan,box:box(cell),align:getComputedStyle(cell).textAlign,clientWidth:cell.clientWidth,scrollWidth:cell.scrollWidth,numeric:numericColumns.includes(i)})))};
      };
      return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,
        reading:table('evidence-readings',[1]),summary:table('evidence-series',[1,2,3,4]),
        inspector:box(document.querySelector('.evidence-inspector')),gate:box(document.querySelector('.evidence-gate')),
        metadata:[...document.querySelectorAll('.evidence-grid dd,.evidence-method dd')].map(el=>({clientWidth:el.clientWidth,scrollWidth:el.scrollWidth})),
        hashLength:document.getElementById('evidence-input-hash').textContent.length};
    });
    if(outputDir) {
      // Normalize capture state after measurements; retain keyboard/focus assertions elsewhere.
      await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo({top:0,behavior:'instant'});});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.screenshot({path:path.join(outputDir,`microgauge-layout-${width}.png`),fullPage:true});
    }
    assert(geometry.documentWidth<=width+1,`${width}px: document overflow ${geometry.documentWidth}`);
    assert.equal(geometry.hashLength,64,'Input hash must remain complete');
    for (const [name,count] of [['reading',6],['summary',5]]) {
      const t=geometry[name];
      assert.equal(t.headers.length,count,`${name}: header count`);
      const columns=name==='reading'?['identity','value','quality','timestamp','age','evidence']:['identity','count','minimum','mean','maximum'];
      assert.deepEqual(t.headers.map(h=>h.column),columns,`${name}: header semantic mapping`);
      assert.equal(t.layout,'fixed',`${name}: deterministic fixed column layout`);
      assert(['auto','scroll'].includes(t.overflow),`${name}: local keyboard-scrollable overflow`);
      assert(t.wrap.left>=-1&&t.wrap.right<=width+1,`${width}px ${name}: wrapper escapes viewport`);
      assert(t.headers.every(h=>h.scope==='col'),`${name}: semantic column scope`);
      for (const row of t.rows) {
        assert.equal(row.length,count,`${name}: row/header column mismatch`);
        row.forEach((cell,i)=>{
          assert.equal(cell.column,columns[i],`${name}[${i}]: data/header semantic mapping`);
          assert.equal(cell.span,1,`${name}: unexpected spanning data cell`);
          assert(Math.abs(cell.box.left-t.headers[i].box.left)<=1,`${width}px ${name}[${i}]: header/data left edge differs`);
          assert(Math.abs(cell.box.right-t.headers[i].box.right)<=1,`${width}px ${name}[${i}]: header/data right edge differs`);
          if(cell.numeric){
            assert.equal(cell.align,'right',`${name}[${i}]: numeric data alignment`);
            assert.equal(t.headers[i].align,'right',`${name}[${i}]: numeric heading alignment`);
            assert(cell.scrollWidth<=cell.clientWidth+1,`${width}px ${name}[${i}]: exact numeric text clips or intrudes into next column`);
          }
        });
      }
    }
    assert(Math.abs(geometry.reading.wrap.left-geometry.summary.wrap.left)<=1,`${width}px: table left gutters differ`);
    assert(Math.abs(geometry.reading.wrap.right-geometry.summary.wrap.right)<=1,`${width}px: table right gutters differ`);
    assert(Math.abs(geometry.reading.headers[0].box.right-geometry.summary.headers[0].box.right)<=1,`${width}px: shared identity-column boundary differs`);
    if(width===1440){
      assert(Math.abs(geometry.inspector.width-geometry.gate.width)<=1,'Desktop panels unequal width');
      assert(Math.abs(geometry.inspector.top-geometry.gate.top)<=1,'Desktop panel tops misaligned');
    } else {
      assert(geometry.gate.top>=geometry.inspector.bottom-1,`${width}px: panels should stack`);
      assert(Math.abs(geometry.inspector.left-geometry.gate.left)<=1,`${width}px: stacked panel edges differ`);
    }
    assert(geometry.metadata.every(item=>item.scrollWidth<=item.clientWidth+1),`${width}px: metadata/hash text escapes its cell`);
    if(width<768){
      for(const id of ['evidence-readings','evidence-series']){
        const wrap=page.locator('#'+id).locator('xpath=ancestor::div[contains(@class,"evidence-table-wrap")][1]');
        await wrap.focus();
        assert(await wrap.evaluate(el=>el===document.activeElement),'Table scroll region not keyboard focusable');
      }
    }
    reports.push({width,documentWidth:geometry.documentWidth,readingsWidth:geometry.reading.table.width,summaryWidth:geometry.summary.table.width});
  }
  console.log('PASS layout geometry: semantic columns, shared gutters, exact numeric values, long identities, responsive panels and scoped overflow at 320/375/768/1440px.');
  return reports;
}
module.exports={assertLayout};
