// SPDX-License-Identifier: AGPL-3.0-only
import {createFallback} from './fallback.mjs';
try{const {ChartRenderer}=await import('./renderer.mjs');window.GaugeRenderer=new ChartRenderer();}catch(error){window.GaugeRenderer=createFallback('Three.js could not initialize');}
export const ready=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./app.js';script.onload=resolve;script.onerror=()=>{document.getElementById('renderer-status').textContent=' · Synthetic chart application could not load; no session is running.';reject(new Error('Synthetic chart application could not load'));};document.head.append(script);});
