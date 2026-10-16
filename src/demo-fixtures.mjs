// SPDX-License-Identifier: AGPL-3.0-only
import {demoEvidence} from './evidence.mjs';
import {SCHEMA, freeze} from './scientific-core.mjs';

export const SCENARIOS = Object.freeze(['mixed', 'passing', 'threshold', 'unknown-age', 'failed-provider']);
/** Entirely invented, deterministic examples. No device identity or collected data. */
export function syntheticEnvelope(scenario = 'mixed') {
  if (!SCENARIOS.includes(scenario)) throw new TypeError('Unknown synthetic scenario');
  const evidence = demoEvidence();
  evidence.sessionId = `synthetic-${scenario}-demo`;
  if (scenario === 'passing') evidence.frames = evidence.frames.slice(0, 2);
  if (scenario === 'threshold') evidence.frames = [evidence.frames[3]];
  if (scenario === 'unknown-age') evidence.frames = [evidence.frames[4]];
  if (scenario === 'failed-provider') {evidence.frames = [evidence.frames[0]]; evidence.provider.status = 'failed';}
  return freeze({schema: SCHEMA,
    provenance: {kind: 'synthetic', sourceId: 'microgauge-invented-demo', sourceRevision: '1', description: `Invented ${scenario} fixture. No measurements, device qualification or action authorization.`},
    evidence});
}
export function syntheticText(scenario = 'mixed') {return JSON.stringify(syntheticEnvelope(scenario), null, 2);}
