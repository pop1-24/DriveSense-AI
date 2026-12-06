export const defaults = {
  ear_threshold:.22, ear_time_threshold_sec:1.5, ear_critical_time_sec:3.5, mar_threshold:.65,
  mar_time_threshold_sec:1.8, yaw_threshold_deg:22, pitch_down_threshold_deg:20,
  pitch_up_threshold_deg:-20, pose_time_threshold_sec:2, distraction_critical_sec:4.5,
  phone_conf_threshold:.4, phone_time_threshold_sec:1.2, faceHz:12, phoneHz:3,
  chartHz:5, width:640, mesh:true, boxes:true, camera:'',
  neutral:null as null | {ear:number; mar:number; yaw:number; pitch:number; roll:number},
};
export type BrowserSettings = typeof defaults;
const key = 'drivesense-browser-settings-v1';

export const numericLimits = {
  ear_threshold:[.05,.6,.01],ear_time_threshold_sec:[.2,8,.1],ear_critical_time_sec:[.2,15,.1],
  mar_threshold:[.15,1.2,.01],mar_time_threshold_sec:[.2,8,.1],yaw_threshold_deg:[8,60,1],
  pitch_down_threshold_deg:[8,60,1],pitch_up_threshold_deg:[-60,-8,1],
  pose_time_threshold_sec:[.2,8,.1],distraction_critical_sec:[.2,15,.1],
  phone_conf_threshold:[.1,.95,.01],phone_time_threshold_sec:[.2,8,.1],
  faceHz:[5,20,1],phoneHz:[2,6,1],chartHz:[2,10,1],
} as const;

export function validateSettings(value: BrowserSettings) {
  for (const key of Object.keys(numericLimits) as (keyof typeof numericLimits)[]) {
    const [min,max] = numericLimits[key];
    if (!Number.isFinite(value[key]) || value[key]<min || value[key]>max) throw new Error('Review the supported range for '+key.replaceAll('_',' ')+'.');
  }
  if (value.ear_critical_time_sec<value.ear_time_threshold_sec || value.distraction_critical_sec<value.pose_time_threshold_sec)
    throw new Error('Critical durations must be at least as long as their warning durations.');
  if (![480,640,960].includes(value.width) || typeof value.camera!=='string' || typeof value.mesh!=='boolean' || typeof value.boxes!=='boolean')
    throw new Error('Invalid camera or overlay settings.');
  if (value.neutral && (Object.keys(value.neutral).length!==5 || !['ear','mar','yaw','pitch','roll'].every(
    key=>Number.isFinite(value.neutral?.[key as keyof NonNullable<BrowserSettings['neutral']>])))) throw new Error('Invalid neutral reference.');
}

export function readBrowserSettings(): BrowserSettings {
  try {
    const value = {...defaults,...JSON.parse(localStorage.getItem(key) ?? '{}')} as BrowserSettings;
    validateSettings(value);
    return value;
  } catch { return {...defaults}; }
}

export function saveBrowserSettings(value: BrowserSettings) {
  validateSettings(value);
  localStorage.setItem(key,JSON.stringify(value));
}
