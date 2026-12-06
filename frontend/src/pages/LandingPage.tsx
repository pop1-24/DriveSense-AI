import { browserMode } from '../services/mode';
import { Activity, ArrowDown, ArrowRight, Camera, ChevronRight, Eye, ScanFace, ShieldCheck, Smartphone, Zap } from 'lucide-react';
import { Brand } from '../components/Brand';
import { ButtonLink, Panel } from '../components/ui';

const features = [
  { icon: Eye, title: 'Drowsiness detection', description: 'Eye opening and mouth movement are measured over time to flag sustained closure and signs of yawning.' },
  { icon: ScanFace, title: 'Head-pose tracking', description: 'Pitch, yaw, and roll estimate head orientation and help identify sustained head turns outside the configured range.' },
  { icon: Smartphone, title: 'Visible phone detection', description: browserMode ? 'EfficientDet checks for phones visible in the browser camera feed.' : 'YOLOv8n identifies visible mobile phones in the camera feed and flags sustained presence.' },
];

const pipeline = [
  { icon: Camera, title: 'Capture', description: browserMode ? 'Your browser provides timestamped frames after camera permission.' : 'A connected webcam provides timestamped frames through OpenCV.' },
  { icon: ScanFace, title: 'Measure', description: browserMode ? 'MediaPipe and EfficientDet extract facial and phone signals on device.' : 'MediaPipe landmarks and YOLOv8n extract facial and phone signals.' },
  { icon: Activity, title: 'Assess', description: 'Timed thresholds and signal smoothing determine when to raise an alert.' },
  { icon: ShieldCheck, title: 'Respond', description: 'The cockpit surfaces alerts, logs events, and sends risk signals to the simulator.' },
];

const rvce = 'https://rvce.edu.in/sites/default/files/COE%20IN%20E-MOBILITY.pdf';

export function LandingPage() {
  return <div className="min-h-screen bg-ev-bg text-ev-text">
    <a href="#landing-content" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:m-3 focus:rounded-md focus:bg-ev-card focus:p-3">Skip to content</a>
    <header className="border-b border-ev-border bg-[#101827]">
      <div className="landing-container flex min-h-[72px] flex-wrap items-center justify-between gap-3 py-3">
        <Brand />
        {browserMode && <span className="text-xs font-medium text-ev-accent">Browser AI Mode</span>}
        <nav aria-label="Landing" className="order-3 flex w-full items-center gap-5 border-t border-ev-border pt-3 text-xs font-medium text-ev-muted sm:order-none sm:w-auto sm:gap-7 sm:border-0 sm:pt-0 sm:text-sm">
          <a href="#capabilities">Capabilities</a><a href="#pipeline">Pipeline</a><a href="#project">Project</a>
        </nav>
        <ButtonLink to="/dashboard" variant="secondary">Launch Dashboard <ArrowRight className="size-4" aria-hidden="true" /></ButtonLink>
      </div>
    </header>
    <main id="landing-content">
      <section className="landing-hero relative isolate overflow-hidden bg-[#101827] border-b border-ev-border">
        <img src="/images/drivesense-hero.webp" alt="" className="landing-hero-image" fetchPriority="high" onError={(event) => { event.currentTarget.hidden = true; }} />
        <div className="landing-hero-scrim" />
        <div className="landing-container relative flex min-h-[520px] items-center py-14 sm:min-h-[580px]">
          <div className="max-w-[650px]">
            <p className="mb-6 inline-flex items-center gap-2.5 font-mono text-[11px] font-medium uppercase tracking-[.18em] text-ev-accent">
              <span className="h-px w-6 bg-ev-accent" /> Driver monitoring system
            </p>
            <h1 className="max-w-[9em] text-[clamp(2.65rem,6vw,4.55rem)] font-semibold leading-[1.02] tracking-[-.065em]">
              Driver awareness for <span className="text-ev-accent">electric mobility.</span>
            </h1>
            <p className="mt-6 max-w-[35ch] text-[15px] leading-7 text-[#b4c3d6] sm:text-base">
              {browserMode ? 'Use your webcam for on-device driver monitoring. Camera access starts only when you request it, and EV responses are simulated.' : 'DriveSense AI uses local computer vision to detect signs of driver drowsiness and distraction and demonstrate EV safety responses in simulation.'}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink to="/dashboard">Launch Dashboard <ArrowRight className="size-4" aria-hidden="true" /></ButtonLink>
              <a href="#pipeline" className="ds-button ds-button-ghost">How it works <ArrowDown className="size-4" aria-hidden="true" /></a>
            </div>
          </div>
        </div>
      </section>
      <section aria-label="Technology overview" className="border-b border-ev-border bg-[#101827]">
        <div className="landing-container flex flex-wrap items-center gap-x-8 gap-y-3 py-5 text-sm">
          <span className="font-mono text-xs uppercase tracking-widest text-ev-muted">Core technologies</span>
          {(browserMode?['Web Camera API','MediaPipe','EfficientDet-Lite0','WebAssembly','React']:['OpenCV', 'MediaPipe', 'YOLOv8n', 'FastAPI', 'SQLite']).map((item) => <span key={item} className="font-semibold text-ev-text/85">{item}</span>)}
        </div>
      </section>
      <section id="capabilities" className="landing-container landing-section">
        <div className="max-w-xl">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">What the camera measures</h2>
          <p className="mt-3 leading-7 text-ev-muted">DriveSense AI combines visual cues over time to distinguish brief movements from sustained signs of drowsiness or distraction.</p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {features.map(({ icon: Icon, title, description }) => <Panel key={title} className="p-6">
            <div className="mb-5 grid size-10 place-items-center rounded-lg border border-ev-accent/20 bg-ev-accent/10 text-ev-accent"><Icon className="size-5" aria-hidden="true" /></div>
            <h3 className="font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-ev-muted">{description}</p>
          </Panel>)}
        </div>
      </section>
      <section id="pipeline" className="border-y border-ev-border bg-[#101827]">
        <div className="landing-container landing-section">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">From camera frame to alert</h2>
          <ol className="mt-8 grid overflow-hidden rounded-xl border border-ev-border sm:grid-cols-2 lg:grid-cols-4">
            {pipeline.map(({ icon: Icon, title, description }, index) => <li key={title} className="border-b border-ev-border p-5 last:border-0 sm:border-r sm:[&:nth-last-child(-n+2)]:border-b-0 lg:border-b-0">
              <div className="mb-5 flex items-center justify-between text-ev-accent"><Icon className="size-5" aria-hidden="true" />{index < 3 && <ChevronRight className="size-4 opacity-50" aria-hidden="true" />}</div>
              <h3 className="font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-ev-muted">{description}</p>
            </li>)}
          </ol>
        </div>
      </section>
      <section className="landing-container landing-section grid gap-5 md:grid-cols-2">
        <Panel className="p-6 sm:p-8">
          <Zap className="mb-5 size-6 text-ev-accent" aria-hidden="true" />
          <h2 className="text-2xl font-semibold tracking-tight">Simulated EV safety response</h2>
          <p className="mt-3 text-sm leading-7 text-ev-muted">The cockpit shows how a driver alert can change simulated speed, power, and hazard lights. All interventions stay in software.</p>
          <div className="mt-5"><ButtonLink to="/simulator" variant="secondary">Explore the simulator <ArrowRight className="size-4" /></ButtonLink></div>
        </Panel>
        <Panel className="p-6 sm:p-8">
          <h2 id="project" className="text-2xl font-semibold tracking-tight">RVCE Centre of Excellence in e-Mobility</h2>
          <p className="mt-3 text-sm leading-7 text-ev-muted">DriveSense AI explores driver monitoring in the context of electric mobility. RV College of Engineering’s centre supports industry and academic collaboration in EV technology, including control systems and connected vehicles.</p>
          <a href={rvce} className="mt-5 inline-flex items-center gap-2 rounded text-sm font-semibold text-ev-accent hover:underline">About the RVCE centre <ArrowRight className="size-4" aria-hidden="true" /></a>
        </Panel>
      </section>
    </main>
    <footer className="border-t border-ev-border bg-[#101827]">
      <div className="landing-container flex flex-wrap items-center justify-between gap-5 py-7">
        <Brand /><p className="text-sm text-ev-muted">Driver monitoring research and software simulation</p>
        <ButtonLink to="/dashboard" variant="ghost">Launch Dashboard <ArrowRight className="size-4" /></ButtonLink>
      </div>
    </footer>
  </div>;
}
