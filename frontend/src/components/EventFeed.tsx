import React from 'react';
import { History, ShieldAlert, CheckCircle, AlertTriangle } from 'lucide-react';
import { LoggedEvent } from '../types';

interface EventFeedProps {
  events: LoggedEvent[];
}

export const EventFeed: React.FC<EventFeedProps> = ({ events }) => {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col h-full">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
        <div className="flex items-center space-x-2">
          <History className="w-4 h-4 text-cyan-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Session Safety Event Log
          </h2>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono font-semibold">
          {events.length} {events.length === 1 ? 'Incident' : 'Incidents'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto space-y-2.5 max-h-56 pr-1">
        {events.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
            <CheckCircle className="w-8 h-8 text-emerald-500/60 mb-2" />
            <p className="text-xs font-semibold text-slate-400">Zero Inattentive Incidents</p>
            <p className="text-[11px] text-slate-600 mt-0.5">Continuous road focus maintained.</p>
          </div>
        ) : (
          events
            .slice()
            .reverse()
            .map((evt) => {
              const isCritical = evt.event_type.includes('CRITICAL');
              const isDrowsy = evt.event_type.includes('DROWSY');

              return (
                <div
                  key={evt.id || Math.random()}
                  className={`p-3 rounded-xl border flex items-center justify-between transition ${
                    isCritical
                      ? 'bg-rose-950/40 border-rose-800/60 text-rose-200'
                      : isDrowsy
                      ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
                      : 'bg-orange-950/40 border-orange-800/60 text-orange-200'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <div className="p-1.5 rounded-lg bg-black/40">
                      {isCritical ? (
                        <ShieldAlert className="w-4 h-4 text-rose-400" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-bold font-mono tracking-tight">
                        {evt.event_type}
                      </div>
                      <div className="text-[11px] opacity-80 mt-0.5 line-clamp-1">
                        {evt.description || 'Driver state breached threshold'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right font-mono">
                    <div className="text-xs font-bold">
                      {evt.duration_sec.toFixed(1)}s
                    </div>
                    <div className="text-[10px] opacity-70">
                      {evt.vehicle_speed > 0 ? `${evt.vehicle_speed.toFixed(0)} km/h` : '0 km/h'}
                    </div>
                  </div>
                </div>
              );
            })
        )}
      </div>
    </div>
  );
};
