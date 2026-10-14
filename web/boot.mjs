import {createFallback} from './fallback.mjs';
try{const {ChartRenderer}=await import('./renderer.mjs');window.GaugeRenderer=new ChartRenderer();}catch(error){window.GaugeRenderer=createFallback('Three.js could not initialize');}
const script=document.createElement('script');script.src='./app.js';script.onerror=()=>{document.getElementById('renderer-status').textContent=' · Application could not load; no session is running.';};document.head.append(script);
