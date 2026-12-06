import type { DateRange } from './dashboard';

export interface Preferences {
  audible: boolean;
  volume: number;
  cooldown: number;
  showAlertDuration: boolean;
  chartSeconds: 30 | 60 | 120;
  dashboardRange: DateRange;
}

export const preferenceDefaults: Preferences = {
  audible: false, volume: 0.8, cooldown: 1.5, showAlertDuration: true, chartSeconds: 30, dashboardRange: '7d',
};
const key = 'drivesense-preferences';

export function readPreferences(): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '{}');
    return {
      audible: data.audible === true,
      volume: Number.isFinite(data.volume) ? Math.min(1, Math.max(0, data.volume)) : preferenceDefaults.volume,
      cooldown: Number.isFinite(data.cooldown) ? Math.min(10, Math.max(1.5, data.cooldown)) : preferenceDefaults.cooldown,
      showAlertDuration: data.showAlertDuration !== false,
      chartSeconds: data.chartSeconds === 60 || data.chartSeconds === 120 ? data.chartSeconds : 30,
      dashboardRange: data.dashboardRange === 'today' || data.dashboardRange === '30d' || data.dashboardRange === 'all' ? data.dashboardRange : '7d',
    };
  } catch { return { ...preferenceDefaults }; }
}

export function storePreferences(value: Preferences) {
  localStorage.setItem(key, JSON.stringify(value));
}
