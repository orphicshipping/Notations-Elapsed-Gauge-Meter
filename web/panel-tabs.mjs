import {initializePanelTabs} from './panel-controller.mjs';
initializePanelTabs({document,window,loadCharts:async()=>{const module=await import('./boot.mjs');await module.ready;}});
