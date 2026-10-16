// SPDX-License-Identifier: AGPL-3.0-only
/** Presentation only. Every verdict and statistic comes from the shared offline backend. */
export function initializeEvidenceUI(adapter, doc, clock) {
 const $=id=>doc.getElementById(`evidence-${id}`);
 let record=null,report=null,position=0,timer=null,revision=0,origin='synthetic',busy=false;
 const node=(tag,value)=>{const el=doc.createElement(tag);el.textContent=value;return el;};
 const put=(id,value)=>{$(id).textContent=value;};
 const list=(id,values)=>$(id).replaceChildren(...values.map(value=>node('li',value)));
 const readingColumns=['identity','value','quality','timestamp','age','evidence'];
 const seriesColumns=['identity','count','minimum','mean','maximum'];
 const row=(values,columns=[])=>{const tr=doc.createElement('tr');values.forEach((value,index)=>{const cell=node('td',value),column=columns[index];if(column){cell.dataset.column=column;if(['value','count','minimum','mean','maximum'].includes(column))cell.className='cell-number';}tr.append(cell);});return tr;};
 const number=value=>value===null?'UNKNOWN':Object.is(value,-0)?'−0':String(value);
 function stop(){clock.clearInterval(timer);timer=null;put('play','PLAY REPLAY');$('play').setAttribute('aria-pressed','false');}
 function controls(){
  for(const id of ['prev','next','play','scrub','download','report-download'])$(id).disabled=busy||!record;
  if(record){$('prev').disabled=busy||position===0;$('next').disabled=busy||position===record.evidence.frames.length-1;}
  $('loaded').setAttribute('aria-busy',String(busy));
 }
 function renderFrame(){
  const frame=record.evidence.frames[position],result=report.frames[position];
  put('identity',frame.id);put('bracket',`${frame.bracket.start} → ${frame.bracket.end}`);
  put('position',`${position+1} / ${report.frameCount}`);$('scrub').max=report.frameCount-1;$('scrub').value=position;
  $('scrub').setAttribute('aria-valuetext',`Frame ${position+1} of ${report.frameCount}: ${frame.id}`);
  put('verdict',result.status==='refused'?'REFUSED · OFFLINE ASSERTIONS':'OFFLINE ASSERTIONS PASS · NO LIVE CLEARANCE');$('verdict').dataset.status=result.status;
  list('reasons',result.reasons.length?result.reasons:['Supplied assertions pass this offline check. They are not independently verified.']);
  put('gap',frame.gapReason?`RECORDED GAP · ${frame.gapReason}`:'No explicit gap marker. Missing required readings still refuse.');
  const rows=result.readings.map(r=>row([`${r.metric} / ${r.resourceId}`,`${number(r.value)} ${r.unit}`,`${r.status} / ${r.qualified?'qualified assertion':'unqualified'}`,r.sensorTimestamp??'UNKNOWN',`${r.ageMs===null?'UNKNOWN':r.ageMs+' ms'} / ${r.freshness}`,r.sensorEvidenceId??'NONE'],readingColumns));
  if(!rows.length){const empty=row([frame.gapReason?'No readings. The explicit recorded gap is preserved.':'No readings supplied. Missing required metrics refuse this frame.']);empty.children[0].colSpan=6;rows.push(empty);}
  $('readings').replaceChildren(...rows);controls();
 }
 function render(){
  $('empty').hidden=!!record;$('loaded').hidden=!record;
  if(!record){put('mode','NO EVIDENCE SELECTED');controls();return;}
  const session=record.evidence,p=record.provenance;
  put('mode',origin==='synthetic'?'SYNTHETIC EXAMPLE · INVENTED':'IMPORTED FILE · UNVERIFIED CLAIMS');
  put('kind',p.kind==='replay'?`replay / ${p.originKind} origin`:p.kind);put('total',report.frameCount);put('refused',report.refusedFrameCount);
  put('session',session.sessionId);put('source',p.sourceId);put('revision',p.sourceRevision);put('description',p.description);
  put('provider',`${session.provider.id} / ${session.provider.status} (unverified)`);put('required',session.requiredMetrics.join(', '));put('claims',session.provider.evidenceIds.join(', ')||'NONE');
  const series=report.series.map(s=>row([`${s.metric} / ${s.resourceId} / ${s.unit}`,`${s.includedCount} / ${s.count}`,number(s.minimum),number(s.mean),number(s.maximum)],seriesColumns));
  $('series').replaceChildren(...series);$('analysis-empty').hidden=report.series.some(s=>s.includedCount>0);
  put('method-id',report.procedure.definition.id);put('input-hash',report.inputSha256);put('method-hash',report.procedure.sha256);put('report-hash',report.reportSha256);list('limitations',report.limitations);renderFrame();
 }
 async function load(read,source){
  const request=++revision;stop();busy=true;controls();put('import-status','Reading and checking locally… Previous results remain visible until this succeeds.');
  try{
   const raw=await read();if(request!==revision)return;
   const candidate=await adapter.ingestText(raw);if(request!==revision)return;
   const analysis=await adapter.analyzeSource(candidate);if(request!==revision)return;
   record=candidate;report=analysis;position=0;origin=source;
   put('import-status',source==='synthetic'?`Synthetic example loaded: ${report.frameCount} frames, ${report.refusedFrameCount} refused. All readings are invented.`:`Imported ${report.frameCount} frames; ${report.refusedFrameCount} refused. Source claims remain unverified.`);
  }catch(error){if(request!==revision)return;put('import-status',`Could not load evidence: ${error.message} ${record?'Previous source and results retained.':'Load a synthetic scenario or a valid scientific envelope to try again.'}`);}
  finally{if(request===revision){busy=false;render();}}
 }
 function move(next){if(!record||busy)return;position=Math.max(0,Math.min(report.frameCount-1,next));renderFrame();}
 $('prev').addEventListener('click',()=>{stop();move(position-1);});$('next').addEventListener('click',()=>{stop();move(position+1);});
 $('scrub').addEventListener('input',event=>{stop();move(Number(event.target.value));});
 $('play').addEventListener('click',()=>{if(!record||busy)return;if(timer){stop();return;}if(position===report.frameCount-1)move(0);put('play','PAUSE REPLAY');$('play').setAttribute('aria-pressed','true');timer=clock.setInterval(()=>{move(position+1);if(position===report.frameCount-1)stop();},1200);});
 const demo=()=>load(()=>adapter.syntheticText($('scenario').value||'mixed'),'synthetic');
 $('demo').addEventListener('click',demo);
 $('file').addEventListener('change',event=>{const file=event.target.files?.[0];if(!file)return;return load(async()=>{if(file.size>1048576)throw Error('File exceeds the 1 MiB limit.');return adapter.decodeEvidenceBytes(new Uint8Array(await file.arrayBuffer()));},'imported');});
 $('clear').addEventListener('click',()=>{revision++;stop();busy=false;record=null;report=null;position=0;$('file').value='';put('import-status','Workbench cleared. Your source file is unchanged.');render();});
 function download(content,name){const url=URL.createObjectURL(new Blob([content],{type:'application/json'})),link=doc.createElement('a');link.href=url;link.download=name;link.click();clock.setTimeout(()=>URL.revokeObjectURL(url),1000);put('import-status','Download requested locally. No data was transmitted.');}
 $('download').addEventListener('click',()=>{if(record&&!busy)download(record.raw,'microgauge-original-source.json');});
 $('report-download').addEventListener('click',()=>{if(report&&!busy)download(JSON.stringify(report,null,2),'microgauge-descriptive-report.json');});
 clock.addEventListener('gaugepanelchange',event=>{if(event.detail.active!=='evidence')stop();});
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)stop();});clock.addEventListener('pagehide',()=>{revision++;stop();if(busy){busy=false;put('import-status','Pending import cancelled when this page was left. Previous results are retained.');render();}});
 render();const ready=demo();return {ready,snapshot:()=>({hasRecord:!!record,busy,position,playing:!!timer,origin}),clear:()=>$('clear').click()};
}
