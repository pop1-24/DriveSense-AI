import { browserMode } from '../services/mode';
import { useEffect, useState } from 'react';
import type { TelemetryPacket } from '../types';
import { audioAlert } from '../utils/audioAlert';
import { telemetryUrl } from '../services/backend';

export interface HistoryPoint {
  timestamp: number;
  ear: number | null;
  mar: number | null;
  yaw: number | null;
  pitch: number | null;
  severity: number | null;
}

const severity = { NORMAL: 0, DROWSY: 1, DISTRACTED: 1, CRITICAL: 2, UNAVAILABLE: null };
const maxHistory = 605;

export function useWebSocket(enabled = true, useAudio = true) {
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'connecting' | 'disconnected'>('connecting');

  useEffect(() => {
    if (!enabled || browserMode) {
      setTelemetry(null);
      setHistory([]);
      setConnectionStatus('connecting');
      return;
    }
    let active = true;
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let lastSession: string | undefined;
    let lastSample = 0;
    let lastMessage = performance.now();
    let rateStarted = performance.now();
    let received = 0;
    let rate: number | null = null;
    let lastRender = -Infinity;
    let lastPacket: TelemetryPacket | undefined;

    function reconnect() {
      if (!active) return;
      setConnectionStatus('disconnected');
      setTelemetry(null);
      setHistory([]);
      if (useAudio) audioAlert.stopAll();
      lastSample = 0;
      lastPacket = undefined;
      lastRender = -Infinity;
      retry = window.setTimeout(connect, 2000);
    }

    function connect() {
      try {
        lastMessage = performance.now();
        rateStarted = lastMessage;
        received = 0;
        rate = null;
        const current = new WebSocket(telemetryUrl());
        socket = current;
        current.onopen = () => { if (active) setConnectionStatus('connected'); };
        current.onmessage = (event) => {
          if (!active) return;
          try {
            const data = JSON.parse(event.data) as TelemetryPacket;
            const now = performance.now();
            lastMessage = now;
            received++;
            if (now - rateStarted >= 1000) {
              rate = received * 1000 / (now - rateStarted);
              received = 0;
              rateStarted = now;
            }
            data.telemetry_receive_hz = rate;
            const changed = !lastPacket || data.driver_state !== lastPacket.driver_state ||
              data.monitoring_status !== lastPacket.monitoring_status ||
              data.session_id !== lastPacket.session_id || data.session_active !== lastPacket.session_active;
            if (changed || now - lastRender >= 195) {
              setTelemetry(data);
              lastRender = now;
              lastPacket = data;
            }
            if (useAudio) audioAlert.playAlert(data.driver_state);

            if (data.session_id !== lastSession) {
              lastSession = data.session_id;
              lastSample = 0;
              setHistory([]);
            }
            if (data.monitoring_status === 'stale') {
              if (changed) setHistory([]);
              return;
            }
            if (data.timestamp <= lastSample || (!changed && data.timestamp - lastSample < 0.195)) return;
            lastSample = data.timestamp;
            const sample = { timestamp: data.timestamp, ear: data.ear, mar: data.mar, yaw: data.yaw, pitch: data.pitch, severity: severity[data.driver_state] };
            setHistory((previous) => {
              const bounded = previous.filter(({ timestamp }) => timestamp >= sample.timestamp - 120);
              const last = bounded[bounded.length - 1];
              if (last && sample.timestamp - last.timestamp > 1.5) {
                bounded.push({ timestamp: last.timestamp + 0.001, ear: null, mar: null, yaw: null, pitch: null, severity: null });
              }
              return [...bounded, sample].slice(-maxHistory);
            });
          } catch (error) {
            console.error('Invalid telemetry message', error);
          }
        };
        current.onclose = reconnect;
        current.onerror = () => current.close();
      } catch {
        reconnect();
      }
    }

    retry = window.setTimeout(connect, 0);
    const watchdog = window.setInterval(() => {
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) &&
        performance.now() - lastMessage > 6000) socket.close();
    }, 1000);
    return () => {
      active = false;
      window.clearTimeout(retry);
      window.clearInterval(watchdog);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      if (useAudio) audioAlert.stopAll();
    };
  }, [enabled, useAudio]);

  return { telemetry, history, connectionStatus };
}
