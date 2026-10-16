// SPDX-License-Identifier: AGPL-3.0-only
import {initializeSetupUI} from './setup-controller.mjs';
try {const api=await import('../src/setup-profile.mjs');initializeSetupUI(api,document,window);}
catch {document.getElementById('setup-status').textContent='Offline setup could not load. Existing Gauge and Evidence views remain available.';document.getElementById('setup-apply').disabled=true;}
