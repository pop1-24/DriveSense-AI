import { ScanLine } from 'lucide-react';
import { Link } from 'react-router-dom';

export function Brand({ compact = false }: { compact?: boolean }) {
  return <Link to="/" aria-label="DriveSense AI home" className="inline-flex items-center gap-3 rounded-md font-semibold tracking-tight">
    <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-ev-accent/35 bg-ev-accent/10 text-ev-accent"><ScanLine className="size-5" aria-hidden="true" /></span>
    {!compact && <span className="whitespace-nowrap text-lg">DriveSense <span className="text-ev-accent">AI</span></span>}
  </Link>;
}
