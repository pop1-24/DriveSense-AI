import React from 'react';
import { Eye, Smile, Compass, Smartphone, Activity } from 'lucide-react';

interface BiometricsCardProps {
  ear: number;
  mar: number;
  pitch: number;
  yaw: number;
  roll: number;
  phoneDetected: boolean | null;
  eyeClosedDuration: number;
  mouthOpenDuration: number;
  distractionDuration: number;
}

export const BiometricsCard: React.FC<BiometricsCardProps> = ({
  ear,
  mar,
  pitch,
  yaw,
  roll,
  phoneDetected,
  eyeClosedDuration,
  mouthOpenDuration,
  distractionDuration,
}) => {
  const earThreshold = 0.22;
  const marThreshold = 0.65;

  const isEyesClosed = ear < earThreshold;
  const isYawning = mar > marThreshold;

  // Calculate crosshair position on head pose compass (-40 to +40 deg maps to 0% to 100%)
  const crosshairX = Math.max(0, Math.min(100, 50 + (yaw / 45) * 50));
  const crosshairY = Math.max(0, Math.min(100, 50 + (pitch / 40) * 50));

  const isHeadDistracted = Math.abs(yaw) > 22 || pitch > 20 || pitch < -20;

  return (
    <div className="bg-ev-card border border-ev-border rounded-xl p-5 shadow-xl flex flex-col justify-between">
      {/* Title */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
        <div className="flex items-center space-x-2">
          <Activity className="w-4 h-4 text-cyan-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Biometric Telemetry
          </h2>
        </div>
        <span className="text-[11px] text-slate-400 font-mono">MediaPipe 478 pts</span>
      </div>

      {/* Gauges Grid */}
      <div className="space-y-4">
        {/* EAR Gauge */}
        <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center space-x-1.5 text-xs font-semibold text-slate-300">
              <Eye className="w-3.5 h-3.5 text-cyan-400" />
              <span>Eye Aspect Ratio (EAR)</span>
            </div>
            <div className="flex items-center space-x-2 font-mono text-xs">
              <span className={isEyesClosed ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                {ear.toFixed(3)}
              </span>
              <span className="text-[10px] text-slate-500">(thr: {earThreshold})</span>
            </div>
          </div>

          {/* EAR progress bar */}
          <div className="relative w-full h-2.5 bg-slate-800 rounded-full overflow-hidden mt-1.5">
            <div
              className={`h-full transition-all duration-150 ${
                isEyesClosed ? 'bg-rose-500' : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.min(100, (ear / 0.45) * 100)}%` }}
            />
            {/* Threshold indicator pin */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-300 shadow-[0_0_4px_#fcd34d]"
              style={{ left: `${(earThreshold / 0.45) * 100}%` }}
              title={`Threshold: ${earThreshold}`}
            />
          </div>

          <div className="flex justify-between items-center text-[10px] text-slate-400 mt-1.5">
            <span>{isEyesClosed ? 'Eyes Closed / Drowsy' : 'Eyes Open & Alert'}</span>
            {eyeClosedDuration > 0 && (
              <span className="text-amber-400 font-mono font-semibold">
                Duration: {eyeClosedDuration.toFixed(1)}s
              </span>
            )}
          </div>
        </div>

        {/* MAR Gauge */}
        <div className="bg-slate-950/70 p-3 rounded-xl border border-slate-800/80">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center space-x-1.5 text-xs font-semibold text-slate-300">
              <Smile className="w-3.5 h-3.5 text-cyan-400" />
              <span>Mouth Aspect Ratio (MAR)</span>
            </div>
            <div className="flex items-center space-x-2 font-mono text-xs">
              <span className={isYawning ? 'text-amber-400 font-bold' : 'text-slate-300 font-bold'}>
                {mar.toFixed(3)}
              </span>
              <span className="text-[10px] text-slate-500">(thr: {marThreshold})</span>
            </div>
          </div>

          {/* MAR progress bar */}
          <div className="relative w-full h-2.5 bg-slate-800 rounded-full overflow-hidden mt-1.5">
            <div
              className={`h-full transition-all duration-150 ${
                isYawning ? 'bg-amber-400' : 'bg-cyan-500'
              }`}
              style={{ width: `${Math.min(100, (mar / 1.0) * 100)}%` }}
            />
            {/* Threshold indicator pin */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-rose-400 shadow-[0_0_4px_#f87171]"
              style={{ left: `${(marThreshold / 1.0) * 100}%` }}
              title={`Threshold: ${marThreshold}`}
            />
          </div>

          <div className="flex justify-between items-center text-[10px] text-slate-400 mt-1.5">
            <span>{isYawning ? 'Yawning / Fatigue Detected' : 'Normal Mouth Contour'}</span>
            {mouthOpenDuration > 0 && (
              <span className="text-amber-400 font-mono font-semibold">
                Duration: {mouthOpenDuration.toFixed(1)}s
              </span>
            )}
          </div>
        </div>

        {/* Head Pose Gaze Compass & Phone detector */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          {/* 2D Gaze Orientation Box */}
          <div className="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80 flex flex-col items-center">
            <div className="flex items-center space-x-1 text-[10px] uppercase font-bold text-slate-400 mb-1.5">
              <Compass className="w-3 h-3 text-cyan-400" />
              <span>Head Gaze Radar</span>
            </div>

            {/* Target Box */}
            <div className="relative w-28 h-20 bg-slate-900 border border-slate-800 rounded-lg flex items-center justify-center overflow-hidden">
              {/* Center Safe Road Zone */}
              <div className="w-12 h-9 border border-dashed border-emerald-500/40 rounded bg-emerald-500/5" />
              {/* Crosshair target dot */}
              <div
                className={`absolute w-3 h-3 rounded-full border-2 transition-all duration-75 transform -translate-x-1/2 -translate-y-1/2 ${
                  isHeadDistracted
                    ? 'bg-rose-500 border-white shadow-[0_0_8px_#f43f5e]'
                    : 'bg-cyan-400 border-slate-950'
                }`}
                style={{ left: `${crosshairX}%`, top: `${crosshairY}%` }}
              />
            </div>

            <div className="text-[10px] font-mono text-slate-400 mt-1.5 text-center">
              P: {pitch > 0 ? `+${pitch.toFixed(0)}` : pitch.toFixed(0)}° | Y: {yaw > 0 ? `+${yaw.toFixed(0)}` : yaw.toFixed(0)}° | R: {roll > 0 ? `+${roll.toFixed(0)}` : roll.toFixed(0)}°
            </div>
          </div>

          {/* YOLO Phone & Distraction Box */}
          <div className="bg-slate-950/70 p-2.5 rounded-xl border border-slate-800/80 flex flex-col justify-between">
            <div>
              <div className="flex items-center space-x-1 text-[10px] uppercase font-bold text-slate-400 mb-2">
                <Smartphone className="w-3 h-3 text-cyan-400" />
                <span>YOLOv8 Detector</span>
              </div>

              <div
                className={`p-2 rounded-lg text-center font-bold text-xs border ${
                  phoneDetected
                    ? 'bg-rose-950/90 text-rose-300 border-rose-600 '
                    : 'bg-slate-900 text-slate-400 border-slate-800'
                }`}
              >
                {phoneDetected ? 'PHONE DETECTED' : phoneDetected === null ? 'Phone detector unavailable' : 'No phone detected'}
              </div>
            </div>

            <div className="text-[10px] text-slate-500 text-center font-mono mt-2">
              {distractionDuration > 0 ? (
                <span className="text-orange-400 font-bold">
                  Off Road: {distractionDuration.toFixed(1)}s
                </span>
              ) : (
                'Gaze Locked Forward'
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
