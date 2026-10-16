// SPDX-License-Identifier: AGPL-3.0-only
/** Accessible local view switching. Data belongs to the existing panel controllers. */
export function initializePanelTabs({document:doc,window:win,loadCharts}) {
 const keys=['setup','signals','evidence'],tabs=keys.map(key=>doc.getElementById(`tab-${key}`)),panels=keys.map(key=>doc.getElementById(`panel-${key}`));
 const positions={setup:0,evidence:0,signals:0};let active='setup',chartsPromise=null,version=0,pendingRestore=null;
 const announce=()=>win.dispatchEvent(new win.CustomEvent('gaugepanelchange',{detail:{active}}));
 function select(key,{focus=true,restore=true}={}) {
  if(!keys.includes(key))return;
  const changed=key!==active;
  if(changed){if(pendingRestore===null)positions[active]=win.scrollY;active=key;version++;}
  keys.forEach((name,index)=>{const selected=name===active;tabs[index].setAttribute('aria-selected',String(selected));tabs[index].tabIndex=selected?0:-1;panels[index].hidden=!selected;});
  if(focus)tabs[keys.indexOf(active)].focus({preventScroll:true});
  if(changed)announce();
  const current=version;
  if(changed&&restore){pendingRestore=current;win.requestAnimationFrame(()=>{if(current===version){win.scrollTo({top:positions[active],behavior:'instant'});pendingRestore=null;}});}
  if(active==='signals'){
   if(!chartsPromise){
    const status=doc.getElementById('signals-load-status');status.textContent='Preparing synthetic charts locally…';
    chartsPromise=Promise.resolve().then(loadCharts).then(()=>{
     status.textContent='Invented chart data. Playback pauses when you switch panels.';
     announce();if(active==='signals')win.dispatchEvent(new win.Event('gaugechartresize'));
    }).catch(()=>{status.textContent='The synthetic charts could not load. Evidence remains available in its tab. Export your source before reloading to retry.';});
   }else win.dispatchEvent(new win.Event('gaugechartresize'));
  }
 }
 tabs.forEach((tab,index)=>{
  tab.addEventListener('click',()=>select(keys[index]));
  tab.addEventListener('keydown',event=>{
   let next;
   if(event.key==='ArrowRight')next=(index+1)%keys.length;
   if(event.key==='ArrowLeft')next=(index-1+keys.length)%keys.length;
   if(event.key==='Home')next=0;if(event.key==='End')next=keys.length-1;
   if(next===undefined)return;event.preventDefault();select(keys[next]);
  });
 });
 win.addEventListener('gaugeviewrequest',event=>select(event.detail.active));
 select(active,{focus:false,restore:false});
 return {select,snapshot:()=>({active,positions:{...positions},chartsStarted:!!chartsPromise}),ready:()=>chartsPromise??Promise.resolve()};
}
