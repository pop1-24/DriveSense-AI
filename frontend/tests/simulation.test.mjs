import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceSpeed, liveScenario, safetyResponse } from '../src/services/simulation.ts';

test('manual ignition, warning and critical policies produce explicit virtual requests', () => {
  assert.equal(safetyResponse('critical', false, 90).request, null);
  assert.equal(safetyResponse('normal', true, 90).request, 90);
  assert.equal(safetyResponse('drowsy', true, 90).request, 82);
  assert.equal(safetyResponse('critical', true, 90).request, 0);
  assert.equal(safetyResponse('unavailable', true, 90).request, null);
  assert.equal(safetyResponse('phone', true, 90, true).severity, 'Escalated warning');
  assert.equal(advanceSpeed(50, 0, .2, true), 48.7);
  assert.equal(advanceSpeed(2, null, .2, true), 2);
});

test('live mode requires an active, fresh, webcam-derived driver state', () => {
  const packet = { session_active: true, source: 'webcam', monitoring_status: 'ready', timestamp: 25, driver_state: 'DROWSY', active_alert: { event_type: 'DROWSY_YAWN' } };
  assert.equal(liveScenario(packet, true, 26), 'yawn');
  assert.equal(liveScenario(packet, true, 29), 'unavailable');
  assert.equal(liveScenario(packet, false, 26), 'unavailable');
  assert.equal(liveScenario({ ...packet, session_active: false }, true, 26), 'unavailable');
  assert.equal(liveScenario({ ...packet, source: 'synthetic' }, true, 26), 'unavailable');
  assert.equal(liveScenario({ ...packet, driver_state: 'UNAVAILABLE' }, true, 26), 'unavailable');
});
