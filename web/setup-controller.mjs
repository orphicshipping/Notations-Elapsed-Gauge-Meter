// SPDX-License-Identifier: AGPL-3.0-only
/** Descriptive metadata only. Never changes a scientific envelope or calibrates the generator. */
export function initializeSetupUI(api,doc,win){
 const $=id=>doc.getElementById(`setup-${id}`);let applied=null,previous=null,busy=false,revision=0,epoch=0;
 const nullable=id=>$(id).value.trim()||null;
 const put=(id,value)=>{$(id).textContent=value;};
 const open=active=>win.dispatchEvent(new win.CustomEvent('gaugeviewrequest',{detail:{active}}));
 const snapshot=()=>({schema:'microgauge-local-setup-run/1',run:applied,syntheticChart:win.GaugeApp?.exportSnapshot()??null,notice:'Local descriptive metadata and invented chart samples only. Imported Evidence is separate.'});
 win.GaugeSetup=Object.freeze({current:()=>applied});
 function draft(){
  const dimensions=['length','width','height'].map(id=>nullable(id));
  if(dimensions.some(Boolean)&&!dimensions.every(Boolean))throw Error('Enter all three dimensions or leave all unknown.');
  return {stationLabel:$('station').value.trim(),mode:'synthetic',profile:{id:$('profile').value,revision:1,label:$('label').value.trim(),chipVendor:nullable('chip-vendor'),boardManufacturer:nullable('board-maker'),model:nullable('model'),dimensionsMm:dimensions.every(Boolean)?Object.fromEntries(['length','width','height'].map((key,i)=>[key,Number(dimensions[i])])):null,manufactureDate:nullable('manufactured'),installationDate:nullable('installed')}};
 }
 function render(){
  $('fields').disabled=busy;$('apply').disabled=busy;$('form').setAttribute('aria-busy',String(busy));
  $('no-run').hidden=!!applied;$('applied-details').hidden=!applied;$('export-current').disabled=!applied;
  $('previous').hidden=!previous;
  if(!applied)return;
  const {configuration,configurationSha256}=applied,p=configuration.profile;
  put('run-id',applied.runId);put('revision',String(applied.revision));put('applied-label',`${configuration.stationLabel} / ${p.label}`);
  put('applied-hardware',`${p.chipVendor??'Unknown'} / ${p.boardManufacturer??'Unknown'} / ${p.model??'Unknown'}`);
  put('applied-dimensions',p.dimensionsMm?`${p.dimensionsMm.length} × ${p.dimensionsMm.width} × ${p.dimensionsMm.height} mm (bounding box)`:'Unknown');
  put('applied-dates',`${p.manufactureDate??'Unknown'} / ${p.installationDate??'Unknown'}`);put('config-hash',configurationSha256);
 }
 async function apply(event){
  event?.preventDefault();if(busy)return;
  if(previous&&!$('previous-saved').checked){put('status','Save the previous snapshot and confirm it is saved before applying again. Nothing changed.');return;}
  const request=++epoch;busy=true;render();put('status','Validating the captured draft locally…');
  try{
   const candidate=await api.applyProfile(draft());if(request!==epoch)return;
   const next=api.createRun(candidate,revision+1),old=snapshot();
   if(applied||old.syntheticChart){previous=old;$('previous-saved').checked=false;$('previous-saved').disabled=true;}
   applied=next;revision++;win.dispatchEvent(new win.CustomEvent('gaugesetupapply',{detail:{run:applied}}));
   const label=doc.getElementById('signals-setup-label');label.textContent=`${applied.configuration.stationLabel} / ${applied.configuration.profile.label} · run ${applied.runId} · descriptive metadata only; fixed synthetic generator.`;
   put('status','New local synthetic run created. Profile metadata does not change the generator.');busy=false;render();open('signals');
  }catch(error){if(request!==epoch)return;put('status',`Setup not applied: ${error.message} Existing run and Evidence are unchanged.`);}
  finally{if(request===epoch){busy=false;render();}}
 }
 function download(data,name){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),link=doc.createElement('a');link.href=url;link.download=name;link.click();win.setTimeout(()=>URL.revokeObjectURL(url),1000);}
 $('form').addEventListener('submit',apply);
 $('replay').addEventListener('click',()=>open('evidence'));
 $('profile').addEventListener('change',()=>{for(const id of ['chip-vendor','board-maker','model','length','width','height','manufactured','installed'])$(id).value='';$('label').value=$('profile').value==='fictional-gpu'?'Fictional GPU':'Custom descriptive profile';put('status','Draft profile changed. The applied run is unchanged until Apply.');});
 $('fields').addEventListener('input',()=>put('status','Draft changes are unapplied. Existing run metadata and samples remain unchanged.'));
 $('export-current').addEventListener('click',()=>{if(applied)download(snapshot(),'microgauge-current-local-run.json');});
 $('export-previous').addEventListener('click',()=>{if(previous){download(previous,'microgauge-previous-local-run.json');$('previous-saved').disabled=false;put('status','Previous snapshot download requested. Confirm it is saved before applying another setup.');}});
 function cancelPending(){if(!busy)return;epoch++;busy=false;put('status','Pending Apply cancelled when leaving Setup. Existing run and Evidence are unchanged.');render();}
 win.addEventListener('pagehide',cancelPending);win.addEventListener('gaugepanelchange',event=>{if(event.detail.active!=='setup')cancelPending();});
 render();return {snapshot:()=>({applied,previous,busy,revision}),apply};
}
