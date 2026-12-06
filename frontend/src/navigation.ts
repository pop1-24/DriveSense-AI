import { Activity, Camera, BarChart3, ClipboardList, FlaskConical, Gauge, Settings } from 'lucide-react';

export const navigation = [
  { to: '/dashboard', label: 'Overview Dashboard', short: 'Overview', icon: Activity },
  { to: '/monitor', label: 'Live Monitoring', short: 'Live Monitoring', icon: Camera },
  { to: '/analytics', label: 'Analytics', short: 'Analytics', icon: BarChart3 },
  { to: '/simulator', label: 'EV Safety Simulator', short: 'EV Simulator', icon: Gauge },
  { to: '/history', label: 'Event History', short: 'Event History', icon: ClipboardList },
  { to: '/evaluation', label: 'Testing and Evaluation', short: 'Testing & Evaluation', icon: FlaskConical },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: Settings },
];
