import { useState } from 'react';
import { Flag, Play, Settings, Volume2, VolumeX } from 'lucide-react';
import { Button } from './ui';
import { audioAlert } from '../utils/audioAlert';

export function MonitoringActions({ connected, active, pending, onSession, onSettings }: {
  connected: boolean;
  active: boolean;
  pending: boolean;
  onSession: () => void;
  onSettings: () => void;
}) {
  const [audioStatus, setAudioStatus] = useState('');
  const [muted, setMuted] = useState(audioAlert.isMuted);

  async function toggleAudio() {
    if (muted) await audioAlert.enable();
    else {
      audioAlert.isMuted = true;
      audioAlert.stopAll();
    }
    setMuted(audioAlert.isMuted);
  }

  return <>
    <Button onClick={toggleAudio} aria-pressed={!muted} aria-label={muted ? 'Enable alert audio' : 'Mute alert audio'}>
      {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
    </Button>
    <Button onClick={async () => setAudioStatus(await audioAlert.testAudio() ? 'Audio test played' : 'Audio test unavailable')}>Test audio</Button>
    {audioStatus && <span role="status" className="self-center text-xs text-ev-muted">{audioStatus}</span>}
    <Button onClick={onSettings}><Settings className="size-4" /> Calibration</Button>
    <Button variant={active ? 'secondary' : 'primary'} disabled={!connected || pending} onClick={onSession}>
      {active ? <Flag className="size-4" /> : <Play className="size-4" />} {active ? 'End Session' : 'Start Session'}
    </Button>
  </>;
}
