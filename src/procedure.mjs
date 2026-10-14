/** Independently authored, data-only description of the current backend method.
 * Revision changes must accompany changed arithmetic, gates or selection semantics.
 */
function freeze(value) {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
}
export const PROCEDURE = freeze({
  id: 'microgauge.temperature-summary.v1',
  encoding: 'microgauge-json-v1',
  inputSchema: 'microgauge-scientific/1',
  evidenceSchema: 'microgauge-evidence/1',
  temperature: {unit: '°C', rejectAtOrAbove: 80, rejectBelow: 0},
  suppliedSensorAge: {
    maximumMs: 2000,
    boundary: 'Inclusive; age = bracket.end minus supplied sensorTimestamp, using Date.parse milliseconds.',
    required: 'Supplied sensorTimestamp and sensorEvidenceId; negative age is refused.',
    meaning: 'Unverified supplied-metadata check only. Missing age stays unknown. Polls and value changes never establish freshness.'
  },
  requiredMetrics: ['gpu.temperature', 'cpu.temperature'],
  eligibility: 'Every frame must have no recorded gap, a qualified provider assertion with evidence IDs, required metrics, and every reading valid, qualified, nonnegative, below the thermal limit and within the supplied-age limit. Assertions remain unverified.',
  selection: 'Whole-frame exclusion; an ineligible frame contributes no samples to any summary.',
  grouping: ['metric', 'resourceId', 'unit'],
  ordering: 'Original frame and reading order; groups in first-encounter order.',
  weighting: 'One weight per retained included reading; duplicates and unchanged values retain their weight.',
  arithmetic: 'ECMAScript Number binary64. Mean starts at 0 and updates mean + (value - mean) / (index + 1) in retained sample order; Math.min/Math.max extrema.',
  emptyGroup: 'Zero included samples gives null minimum, maximum and mean.',
  globalStatus: 'refused if any frame is refused; otherwise offline-checks-only.',
  excluded: ['interpolation', 'time-weighting', 'resampling', 'energy-integration', 'causal-attribution', 'hardware-authorization'],
  authority: 'Content identity is not origin authentication, independent scientific verification, or permission to act.'
});
