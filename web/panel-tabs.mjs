// SPDX-License-Identifier: AGPL-3.0-only
import {initializePanelTabs} from './panel-controller.mjs';
initializePanelTabs({document,window,loadCharts:async()=>{const module=await import('./boot.mjs');await module.ready;}});
