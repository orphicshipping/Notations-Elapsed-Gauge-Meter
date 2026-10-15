import {initializeSetupUI} from './setup-controller.mjs';
try {const api=await import('../src/setup-profile.mjs');initializeSetupUI(api,document,window);}
catch {document.getElementById('setup-status').textContent='Offline setup could not load. Existing Gauge and Evidence views remain available.';document.getElementById('setup-apply').disabled=true;}
