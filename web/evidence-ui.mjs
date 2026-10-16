// SPDX-License-Identifier: AGPL-3.0-only
import {initializeEvidenceUI} from './evidence-controller.mjs';
try {
 const adapter=await import('../src/browser.mjs');
 initializeEvidenceUI(adapter,document,window);
} catch {
 document.getElementById('evidence-import-status').textContent='The offline analysis module could not load. Reload the page or check the local build. No analysis is available.';
 document.getElementById('evidence-mode').textContent='ANALYSIS UNAVAILABLE';
 document.getElementById('evidence-empty').hidden=false;
 for(const id of ['evidence-demo','evidence-file','evidence-clear'])document.getElementById(id).disabled=true;
}
