import React, { useEffect, useRef } from 'react';
import { Award, Clock, AlertTriangle, Download, Play, X } from 'lucide-react';
import { SessionSummary } from '../types';

interface SessionSummaryModalProps {
  summary: SessionSummary | null;
  isOpen: boolean;
  onClose: () => void;
  onRestartSession: () => void;
}

export const SessionSummaryModal: React.FC<SessionSummaryModalProps> = ({
  summary,
  isOpen,
  onClose,
  onRestartSession,
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!isOpen || !element || element.open) return;
    element.showModal();
    return () => element.close();
  }, [isOpen]);

  if (!isOpen || !summary) return null;

  const score = summary.safety_score;
  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}m ${s}s`;
  };

  const handleExportJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(summary, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `${summary.session_id}_summary.json`);
    dlAnchor.click();
  };

  return (
    <dialog ref={dialog} className="ds-dialog" aria-labelledby="session-debrief-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="relative">
        <button
          aria-label="Close session debrief"
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 mb-6">
          <div className="p-3 bg-cyan-950 border border-cyan-800 rounded-2xl">
            <Award className="w-6 h-6 text-cyan-400" />
          </div>
          <div>
            <h2 id="session-debrief-title" className="pr-8 text-xl font-semibold text-white">Drive Session Debrief</h2>
            <p className="break-all text-xs text-slate-400 font-mono">Session ID: {summary.session_id}</p>
          </div>
        </div>

        {/* Safety Score Card */}
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-5 mb-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Heuristic session score
            </span>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-4xl font-black font-mono text-white">{score?.toFixed(0) ?? 'Unavailable'}</span>
              {score!==null && <span className="text-sm text-slate-400 font-medium">/ 100</span>}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Based on logged alerts. Recorded session time may include unobserved periods.
            </p>
          </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-3 mb-6 text-xs">
          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="flex items-center space-x-1.5 text-slate-400 mb-1">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              <span>Recorded session time</span>
            </div>
            <div className="text-base font-bold font-mono text-white">
              {formatDuration(summary.duration_seconds)}
            </div>
          </div>

          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="flex items-center space-x-1.5 text-slate-400 mb-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              <span>Longest Alert</span>
            </div>
            <div className="text-base font-bold font-mono text-white">
              {summary.longest_alert_duration.toFixed(1)}s
            </div>
          </div>

          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="text-slate-400 mb-1">Drowsy / Yawn Events</div>
            <div className="text-base font-bold font-mono text-amber-400">
              {summary.total_drowsy_events}
            </div>
          </div>

          <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
            <div className="text-slate-400 mb-1">Distraction / Phone Events</div>
            <div className="text-base font-bold font-mono text-orange-400">
              {summary.total_distracted_events}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center space-x-3">
          <button
            onClick={handleExportJSON}
            className="flex-1 flex items-center justify-center space-x-2 py-2.5 px-4 bg-slate-800 hover:bg-slate-750 text-slate-200 border border-slate-700 rounded-xl font-semibold text-xs transition"
          >
            <Download className="w-4 h-4" />
            <span>Export Log JSON</span>
          </button>

          <button
            onClick={onRestartSession}
            className="flex-1 flex items-center justify-center space-x-2 py-2.5 px-4 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white rounded-xl font-bold text-xs shadow-lg shadow-cyan-950 transition active:scale-95"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Start Fresh Session</span>
          </button>
        </div>
      </div>
    </dialog>
  );
};
