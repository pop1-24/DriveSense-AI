import { AlertOctagon, AlertTriangle, CheckCircle2, Eye, Radio, Smartphone } from 'lucide-react';
import type { DriverState } from '../types';

type AlertBannerProps = {
  state: DriverState;
  message: string;
  eyeClosedDuration: number;
  distractionDuration: number;
  phoneDetected: boolean;
};

const presentation = {
  UNAVAILABLE: { title: 'Monitoring unavailable', icon: Radio, color: 'border-ev-border bg-ev-card text-ev-muted' },
  NORMAL: { title: 'No active alert', icon: CheckCircle2, color: 'border-ev-success/25 bg-ev-success/10 text-ev-success' },
  DROWSY: { title: 'Drowsiness warning', icon: Eye, color: 'border-ev-warning/30 bg-ev-warning/10 text-ev-warning' },
  DISTRACTED: { title: 'Distraction warning', icon: AlertTriangle, color: 'border-ev-warning/30 bg-ev-warning/10 text-ev-warning' },
  CRITICAL: { title: 'Critical alert', icon: AlertOctagon, color: 'border-ev-danger/40 bg-ev-danger/10 text-red-300' },
};

export function AlertBanner({ state, message, eyeClosedDuration, distractionDuration, phoneDetected }: AlertBannerProps) {
  const { title, icon, color } = presentation[state];
  const Icon = state === 'DISTRACTED' && phoneDetected ? Smartphone : icon;
  const duration = state === 'DROWSY' ? eyeClosedDuration : state === 'DISTRACTED' ? distractionDuration :
    state === 'CRITICAL' ? Math.max(eyeClosedDuration, distractionDuration) : 0;

  return <div className={'flex items-start gap-3 rounded-xl border p-4 ' + color}>
    <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
    <div className="min-w-0 flex-1"><p role="status" className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-sm text-ev-text/85">{state === 'NORMAL' ? 'No alert from the monitored signals.' : message}</p>
    </div>
    {duration > 0 && <span className="whitespace-nowrap font-mono text-sm">{duration.toFixed(1)} s</span>}
  </div>;
}
