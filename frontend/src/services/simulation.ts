export const scenarios = {
  normal: 'Attentive', drowsy: 'Drowsiness', yawn: 'Yawning', head: 'Head-pose distraction',
  phone: 'Phone-related distraction', critical: 'Critical combined risk', unavailable: 'Driver state unavailable',
};
export type Scenario = keyof typeof scenarios;
type DriverInput = { session_active?: boolean; source?: string; monitoring_status: string; timestamp: number;
  driver_state: string; active_alert?: { event_type: string } | null; risk_cues?: string[] };

export function liveScenario(packet: DriverInput | null, connected: boolean, now: number): Scenario {
  if (!connected || !packet?.session_active || !['webcam','browser'].includes(packet.source ?? '') ||
      !['ready','phone_unavailable'].includes(packet.monitoring_status) ||
      (packet.monitoring_status === 'phone_unavailable' && packet.driver_state === 'NORMAL') ||
      now - packet.timestamp > 3 || packet.driver_state === 'UNAVAILABLE') return 'unavailable';
  if (packet.driver_state === 'CRITICAL') return 'critical';
  if (packet.driver_state === 'DROWSY') return packet.active_alert?.event_type === 'DROWSY_YAWN' ? 'yawn' : 'drowsy';
  if (packet.driver_state === 'DISTRACTED') return packet.active_alert?.event_type === 'DISTRACTED_PHONE' ? 'phone' : 'head';
  return packet.driver_state === 'NORMAL' ? 'normal' : 'unavailable';
}

export function safetyResponse(scenario: Scenario, ignition: boolean, cruise: number, combined = false) {
  if (!ignition) return { severity: 'Inactive', response: 'Standby', reason: 'Virtual ignition is off.', request: null };
  if (scenario === 'unavailable') return { severity: 'Unavailable', response: 'Monitoring unavailable', reason: 'A trustworthy driver-state input is missing. No speed request is issued.', request: null };
  if (scenario === 'critical') return { severity: 'Critical', response: 'Simulated slowdown and hazards', reason: 'The critical input requests a controlled virtual slowdown.', request: 0 };
  if (scenario === 'normal') return { severity: 'Normal', response: 'Normal cruise', reason: 'No attention alert is active.', request: cruise };
  if (combined) return { severity: 'Escalated warning', response: 'Visual and audible warning', reason: 'Multiple sustained cues are active; the demo escalates the warning.', request: Math.max(0, cruise - 8) };
  return { severity: 'Warning', response: scenario === 'drowsy' || scenario === 'yawn' ? 'Visual and audible warning' : 'Visual attention warning',
    reason: scenarios[scenario] + ' triggered the attention advisory.', request: Math.max(0, cruise - 8) };
}

export function advanceSpeed(current: number, target: number | null, seconds: number, critical: boolean) {
  if (target === null) return current;
  const dt = Math.min(Math.max(seconds, 0), .25);
  return current > target ? Math.max(target, current - (critical ? 6.5 : 2) * dt) : Math.min(target, current + 4 * dt);
}
