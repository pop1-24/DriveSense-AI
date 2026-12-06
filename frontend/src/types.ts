export type DriverState = 'NORMAL' | 'DROWSY' | 'DISTRACTED' | 'CRITICAL' | 'UNAVAILABLE';

export interface EVTelemetry {
  speed_kph: number;
  target_speed_kph: number;
  battery_pct: number;
  range_km: number;
  gear: string;
  drive_mode: string;
  power_kw: number;
  hazard_lights: boolean;
  hazard_blink_state: boolean;
  autonomous_braking: boolean;
  safety_intervention: string;
}

export interface MonitorPerformance {
  capture_fps: number | null;
  jpeg_fps: number | null;
  face_inference_hz: number | null;
  phone_inference_hz: number | null;
  processing_ms: number | null;
  processing_p95_ms?: number | null;
  mjpeg_parts_hz?: number | null;
  stream_clients?: number | null;
  cpu_percent_one_core?: number | null;
  rss_mib?: number | null;
  dropped_frames?: number | null;
  input_buffer_capacity?: number | null;
  camera_read_ms?: number | null;
}

export interface ActiveAlert {
  event_type: string;
  timestamp: number;
  description: string;
}

export type SignalThresholds = Pick<DMSConfig, 'ear_threshold' | 'mar_threshold' | 'yaw_threshold_deg' | 'pitch_down_threshold_deg'> & {
  pitch_up_threshold_deg: number;
};

export interface TelemetryPacket {
  timestamp: number;
  fps: number;
  session_id: string;
  face_detected: boolean;
  monitoring_status: string;
  session_active: boolean;
  driver_state: DriverState;
  alert_message: string;
  ear: number | null;
  mar: number | null;
  pitch: number | null;
  yaw: number | null;
  roll: number | null;
  eye_closed_duration: number;
  mouth_open_duration: number;
  distraction_duration: number;
  phone_detected: boolean | null;
  source?: 'webcam' | 'browser' | 'synthetic' | 'camera_unavailable';
  raw_signals?: Pick<TelemetryPacket, 'ear' | 'mar' | 'yaw' | 'pitch' | 'roll'> | null;
  perclos_pct?: number | null;
  perclos_valid_seconds?: number | null;
  yawn_count?: number | null;
  phone_near_face?: boolean | null;
  telemetry_receive_hz?: number | null;
  performance_config?: {jpeg_quality: number; video_fps_limit: number; telemetry_hz: number; phone_detect_interval: number};
  phone_confidence?: number | null;
  phone_visible_duration?: number | null;
  risk_cues?: string[];
  active_alert?: ActiveAlert | null;
  thresholds?: SignalThresholds;
  performance?: MonitorPerformance | null;
  session_started_at?: number;
  frame_sequence?: number;
  modules?: { mediapipe: 'available' | 'unavailable' | 'unknown'; yolo: 'available' | 'unavailable' };
  ev: EVTelemetry;
}

export interface LoggedEvent {
  id: number;
  session_id: string;
  timestamp: number;
  event_type: string;
  duration_sec: number;
  peak_metric: number;
  description: string;
  vehicle_speed: number;
}

export interface SessionSummary {
  session_id: string;
  start_time: number;
  end_time?: number;
  duration_seconds: number;
  safety_score: number | null;
  total_drowsy_events: number;
  total_distracted_events: number;
  total_critical_events: number;
  longest_alert_duration: number;
  status: string;
  events?: LoggedEvent[];
  event_count?: number;
}

export interface DMSConfig {
  ear_threshold: number;
  ear_time_threshold_sec: number;
  ear_critical_time_sec: number;
  mar_threshold: number;
  mar_time_threshold_sec: number;
  yaw_threshold_deg: number;
  pitch_down_threshold_deg: number;
  pose_time_threshold_sec: number;
  distraction_critical_sec: number;
}

export interface StreamerToggles {
  show_mesh: boolean;
  show_pose_axes: boolean;
  show_yolo: boolean;
  force_synthetic: boolean;
}
