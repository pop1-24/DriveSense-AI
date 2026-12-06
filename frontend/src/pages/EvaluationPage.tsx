import { useEffect, useRef, useState } from 'react';
import { Activity, Camera, ClipboardList, Download, FlaskConical, Timer } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, ChartPanel, DataTable, EmptyState, ErrorState, LoadingState, MetricCard, PageHeader, Panel, Status, TextInput } from '../components/ui';
import { useResource } from '../hooks/useResource';
import { alertLabel } from '../services/dashboard';
import { requestJson } from '../services/history';

interface Counts {
  tp: number; fp: number; tn: number; fn: number; samples: number;
  accuracy: number | null; precision: number | null; recall: number | null; f1: number | null; false_positive_rate: number | null;
}
interface Sample { time_sec: number; state: string; ear: number | null; mar: number | null; yaw: number | null; pitch: number | null; roll: number | null }
interface ReplayEvent { event_type: string; start_time: number; end_time: number; duration_sec: number; description: string }
interface Report {
  frames: number; duration_sec: number; video_fps: number; processing_fps: number; average_processing_ms: number;
  average_face_ms: number; average_phone_ms: number | null; face_calls: number; phone_calls: number;
  samples: Sample[]; events: ReplayEvent[];
  metrics: { status: 'evaluated' | 'not_evaluated'; sampled_frames: number; labelled_frames: number;
    fully_comparable_frames: number; exact_match_accuracy: number | null; micro: Counts; categories: Record<string, Counts> };
}
interface Job {
  id: string; state: string; condition: string; size: number; frames: number; expected_frames: number | null;
  uploaded_bytes: number; error: string | null; report: Report | null;
}
interface Limits { max_bytes: number; max_frames: number; max_seconds: number; extensions: string[] }
const active = ['awaiting_upload','uploading','processing','cancelling'];
const savedJobKey = 'drivesense-last-evaluation';
const percent = (value: number | null) => value === null ? '—' : (value * 100).toFixed(1) + '%';
const value = (number: number | null, digits: number) => number == null ? '—' : number.toFixed(digits);

function ReplayResults({ job }: { job: Job & { report: Report } }) {
  const { report } = job;
  const { metrics } = report;
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(report.samples.length / 20));
  return <div className="space-y-4">
    <Panel className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div><h2 className="font-semibold">Replay results</h2><p className="mt-1 text-xs text-ev-muted">{job.condition || 'No condition entered'} · {report.frames} decoded frames · {report.duration_sec.toFixed(2)} seconds</p></div>
      <Status label={metrics.status === 'evaluated' ? 'Evaluated against supplied labels' : 'Not Yet Evaluated'} tone={metrics.status === 'evaluated' ? 'info' : 'neutral'} />
    </Panel>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <MetricCard icon={Timer} label="Replay throughput" value={report.processing_fps + ' fps'} detail="Decoded frames per elapsed replay second" />
      <MetricCard icon={Activity} label="Processing latency" value={report.average_processing_ms + ' ms'} detail="Mean post-decode processing per frame" />
      <MetricCard icon={Camera} label="Face inference" value={report.average_face_ms + ' ms'} detail={report.face_calls + ' model calls'} />
      <MetricCard icon={Camera} label="Phone inference" value={report.average_phone_ms == null ? '—' : report.average_phone_ms + ' ms'} detail={report.phone_calls + ' model calls'} />
    </div>
    <ChartPanel title="Sampled facial signals" description="Offline video timestamps · missing measurements stay blank">
      {report.samples.some((sample) => sample.ear !== null || sample.mar !== null) ? <div className="h-52">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}><LineChart data={report.samples}>
          <CartesianGrid stroke="#2C3A50" vertical={false} /><XAxis dataKey="time_sec" type="number" tickFormatter={(x) => x + ' s'} />
          <YAxis /><Tooltip /><Legend />
          <Line dataKey="ear" name="EAR" stroke="#38BDF8" dot={false} connectNulls={false} isAnimationActive={false} />
          <Line dataKey="mar" name="MAR" stroke="#2DD4BF" dot={false} connectNulls={false} isAnimationActive={false} />
        </LineChart></ResponsiveContainer>
      </div> : <EmptyState icon={Activity} title="No valid facial measurements" description="The video was processed. No usable face and pose signals were found in the sampled frames." />}
    </ChartPanel>
    <ChartPanel title="Timestamped predictions and head pose" description="Up to five observed samples per video second">
      <DataTable caption="Replay predictions" columns={['Time', 'Driver state', 'EAR', 'MAR', 'Yaw', 'Pitch', 'Roll']} empty="No samples"
        rows={report.samples.slice(page*20, (page+1)*20).map((sample) => ({ id: String(sample.time_sec), cells: [
          sample.time_sec.toFixed(2) + ' s', sample.state, value(sample.ear,3), value(sample.mar,3), value(sample.yaw,1), value(sample.pitch,1), value(sample.roll,1),
        ] }))} />
      <div className="mt-3 flex flex-wrap justify-between gap-2"><p className="text-xs text-ev-muted">Page {page+1} of {pages} · angles in degrees</p>
        <div className="flex gap-2"><Button disabled={page===0} onClick={() => setPage(page-1)}>Previous</Button><Button disabled={page+1>=pages} onClick={() => setPage(page+1)}>Next</Button></div></div>
    </ChartPanel>
    <ChartPanel title="Detected intervals" description="Completed detector events on the clip timeline. Export includes the full list.">
      <DataTable caption="Detected replay intervals" columns={['Start', 'End', 'Event', 'Duration']} empty="No sustained events detected."
        rows={report.events.slice(0, 50).map((event,index) => ({ id:String(index), cells: [
          event.start_time.toFixed(2)+' s', event.end_time.toFixed(2)+' s', alertLabel(event.event_type), event.duration_sec.toFixed(2)+' s',
        ] }))} />
    </ChartPanel>
    <ChartPanel title="Annotation metrics" description={metrics.labelled_frames + ' labeled / ' + metrics.sampled_frames + ' sampled frames · ' + metrics.fully_comparable_frames + ' fully comparable'}>
      {metrics.status !== 'evaluated' ? <EmptyState icon={ClipboardList} title="Not Yet Evaluated" description="Supply interval labels that cover frames with valid detector signals." /> : <>
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">{[
          ['Exact-match frame accuracy',metrics.exact_match_accuracy],['Micro accuracy',metrics.micro.accuracy],['Micro precision',metrics.micro.precision],
          ['Micro recall',metrics.micro.recall],['Micro F1',metrics.micro.f1],['Micro false-positive rate',metrics.micro.false_positive_rate],
        ].map(([label, result]) => <div key={String(label)} className="rounded-lg border border-ev-border bg-ev-bg p-3">
          <p className="text-xs text-ev-muted">{label}</p><p className="mt-1 font-mono">{percent(typeof result==='number' ? result : null)}</p></div>)}</div>
        <p className="mb-3 text-xs text-ev-muted">Micro metrics pool {metrics.micro.samples} valid category decisions. Each row is a binary confusion matrix. A dash indicates an undefined denominator.</p>
        <DataTable caption="Per-category confusion matrices and metrics" columns={['Category', 'Decisions', 'TP', 'TN', 'FP', 'FN', 'Accuracy', 'Precision', 'Recall', 'F1', 'FPR']} empty="No categories"
          rows={Object.entries(metrics.categories).map(([label,counts]) => ({ id:label, cells:[
            label.replace(/_/g,' '), counts.samples, counts.tp, counts.tn, counts.fp, counts.fn,
            percent(counts.accuracy), percent(counts.precision), percent(counts.recall), percent(counts.f1), percent(counts.false_positive_rate),
          ] }))} />
      </>}
    </ChartPanel>
  </div>;
}

export default function EvaluationPage() {
  const limits = useResource<Limits>('/api/evaluation/limits');
  const [file,setFile] = useState<File | null>(null);
  const [annotations,setAnnotations] = useState('');
  const [condition,setCondition] = useState('');
  const [jobId,setJobId] = useState<string | null>(() => {
    try { return sessionStorage.getItem(savedJobKey); } catch { return null; }
  });
  const [job,setJob] = useState<Job | null>(null);
  const [submitting,setSubmitting] = useState(false);
  const [error,setError] = useState('');
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);

  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function poll() {
      try {
        const result = await requestJson<Job>('/api/evaluation/jobs/' + jobId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setJob(result);
        if (active.includes(result.state)) timer = window.setTimeout(poll, 650);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError((failure as Error).message);
          if (String((failure as Error).message).includes('unavailable')) {
            setJobId(null);
            try { sessionStorage.removeItem(savedJobKey); } catch { /* Browser storage may be disabled. */ }
          } else timer = window.setTimeout(poll, 1700);
        }
      }
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [jobId]);

  async function run() {
    if (!file || !limits.data || upload.current) return;
    setError('');
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!limits.data.extensions.includes(extension) || file.size === 0 || file.size > limits.data.max_bytes) {
      setError('Choose a supported non-empty video within the upload limit.');
      return;
    }
    const controller = new AbortController();
    upload.current = controller;
    setSubmitting(true);
    try {
      const ready = await requestJson<Job>('/api/evaluation/jobs', {
        method:'POST', headers:{'Content-Type':'application/json'}, signal:controller.signal,
        body:JSON.stringify({ filename:file.name,size:file.size,annotations,condition }),
      });
      setJobId(ready.id);
      setJob(ready);
      try { sessionStorage.setItem(savedJobKey,ready.id); } catch { /* The current page can still poll. */ }
      await requestJson<Job>('/api/evaluation/jobs/' + ready.id + '/video', {
        method:'PUT', headers:{'Content-Type':'application/octet-stream'}, body:file,signal:controller.signal,
      });
    } catch (failure) {
      if (!controller.signal.aborted) setError((failure as Error).message);
    } finally {
      upload.current = null;
      setSubmitting(false);
    }
  }

  async function cancel() {
    if (!jobId) return;
    try {
      setJob(await requestJson<Job>('/api/evaluation/jobs/' + jobId,{ method:'DELETE' }));
      upload.current?.abort();
    } catch (failure) { setError((failure as Error).message); }
  }

  function download() {
    if (!job?.report) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(job.report,null,2)],{ type:'application/json' }));
    const link = document.createElement('a');
    link.href=url;
    link.download='drivesense-evaluation-' + job.id + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url),1000);
  }

  const running = submitting || !!job && active.includes(job.state);
  return <div className="space-y-5">
    <PageHeader title="Testing and Evaluation" description="Process a local clip offline, inspect detections, and score them against your own interval labels."
      actions={job?.report && <Button onClick={download}><Download className="size-4" />Export report</Button>} />
    {limits.error && <div className="space-y-2"><ErrorState message={limits.error} /><Button onClick={limits.retry}>Retry limits</Button></div>}
    {!limits.data && !limits.error && <LoadingState label="Loading replay limits…" />}
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel className="space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><FlaskConical className="size-5 text-ev-accent" />Offline video</h2>
        <label className="grid gap-2 text-sm">Local video clip<input type="file" accept={limits.data?.extensions.join(',') || 'video/*'} className="ds-input"
          disabled={running} onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
        {limits.data && <p className="text-xs text-ev-muted">Up to {Math.round(limits.data.max_bytes/1048576)} MB, {limits.data.max_seconds} seconds, and {limits.data.max_frames} decoded frames. Uploaded video is temporary.</p>}
        <TextInput id="evaluation-condition" label="Test conditions (optional)" value={condition} maxLength={160} disabled={running}
          placeholder="Example: dusk, frontal camera" onChange={(event) => setCondition(event.target.value)} />
        <div className="flex gap-2"><Button variant="primary" disabled={!file || !limits.data || running} onClick={() => void run()}>Run offline evaluation</Button>
          {running && jobId && <Button onClick={() => void cancel()}>Cancel job</Button>}</div>
      </Panel>
      <Panel className="space-y-3 p-5">
        <h2 className="font-semibold">Ground-truth intervals</h2>
        <p className="text-xs leading-5 text-ev-muted">Use CSV header <code>start_sec,end_sec,label</code>. Times are relative to the clip, with exclusive end times. Labels: normal, eye_closure, mouth_opening, head_deviation, phone_presence. Unsafe labels may overlap. Unlabeled time is excluded.</p>
        <label className="grid gap-2 text-sm">Load annotation CSV<input className="ds-input" type="file" accept=".csv,text/csv" disabled={running} onChange={async (event) => {
          const csv=event.target.files?.[0];
          if (csv && csv.size<=220000) setAnnotations(await csv.text());
          else if (csv) setError('Annotation file exceeds 220 KB.');
        }} /></label>
        <label className="grid gap-2 text-sm">Annotations (optional)<textarea className="ds-input min-h-24" value={annotations} disabled={running} maxLength={220000}
          onChange={(event) => setAnnotations(event.target.value)} placeholder="start_sec,end_sec,label" /></label>
      </Panel>
    </div>
    {error && <ErrorState message={error} />}
    {job && <Panel className="space-y-2 p-4">
      <p role="status" className="text-sm font-semibold">Evaluation {job.state.replace(/_/g,' ')}</p>
      {['awaiting_upload','uploading'].includes(job.state) && <progress className="w-full accent-ev-accent" aria-label="Upload progress" value={job.uploaded_bytes} max={job.size} />}
      {['processing','cancelling'].includes(job.state) && <><progress className="w-full accent-ev-accent" aria-label="Frame processing progress" max={job.expected_frames ?? undefined}
        value={job.expected_frames ? job.frames : undefined} /><p className="text-xs text-ev-muted">{job.frames} decoded frames{job.expected_frames ? ' / ' + job.expected_frames : ''}</p></>}
      {job.error && <ErrorState message={job.error} />}
    </Panel>}
    {job?.report ? <ReplayResults key={job.id} job={{ ...job,report:job.report }} /> : !running && <Panel><EmptyState icon={FlaskConical}
      title="Not Yet Evaluated" description="Upload a clip to inspect detections. Metrics require supplied labels and comparable signals." /></Panel>}
  </div>;
}
