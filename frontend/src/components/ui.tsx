import { AlertCircle, Loader2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';

type Tone = 'neutral' | 'success' | 'warning' | 'critical' | 'info';
type Variant = 'primary' | 'secondary' | 'ghost';
const buttonVariants: Record<Variant, string> = {
  primary: 'ds-button-primary', secondary: 'ds-button-secondary', ghost: 'ds-button-ghost',
};

const tones: Record<Tone, string> = {
  neutral: 'text-ev-muted border-ev-border bg-ev-bg',
  success: 'text-ev-success border-ev-success/25 bg-ev-success/10',
  warning: 'text-ev-warning border-ev-warning/25 bg-ev-warning/10',
  critical: 'text-red-300 border-ev-danger/25 bg-ev-danger/10',
  info: 'text-ev-accent border-ev-accent/25 bg-ev-accent/10',
};

export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={clsx('ds-button', buttonVariants[variant], className)} {...props} />;
}

export function ButtonLink({ to, children, variant = 'primary' }: { to: string; children: ReactNode; variant?: Variant }) {
  return <Link className={clsx('ds-button', buttonVariants[variant])} to={to}>{children}</Link>;
}

export function TextInput({ label, id, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string }) {
  return <label htmlFor={id} className="grid gap-2 text-sm font-medium">
    {label}
    <input id={id} className="ds-input" {...props} />
  </label>;
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={clsx('ds-panel', className)}>{children}</section>;
}

export function Status({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  return <span className={clsx('inline-flex items-center gap-2 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-semibold', tones[tone])}>
    <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />{label}
  </span>;
}

export function PageHeader({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return <div className="flex flex-wrap items-end justify-between gap-5">
    <div>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-ev-muted sm:text-base">{description}</p>
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>;
}

export function MetricCard({ icon: Icon, label, value, detail }: { icon: LucideIcon; label: string; value: string; detail: string }) {
  return <Panel className="p-5">
    <div className="flex items-center gap-3 text-sm font-medium text-ev-muted"><Icon className="size-4 text-ev-accent" aria-hidden="true" />{label}</div>
    <div className="mt-5 break-words font-mono text-xl font-semibold text-ev-text">{value}</div>
    <p className="mt-2 text-xs leading-5 text-ev-muted">{detail}</p>
  </Panel>;
}

export function ChartPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <Panel className="min-w-0">
    <div className="border-b border-ev-border px-5 py-4">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-ev-muted">{description}</p>
    </div>
    <div className="p-5">{children}</div>
  </Panel>;
}

export function DataTable({ caption, columns, rows, empty }: { caption: string; columns: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: ReactNode }) {
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[22rem] text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead className="bg-ev-bg/60 text-xs text-ev-muted"><tr>{columns.map((column) => <th key={column} scope="col" className="px-4 py-3 font-medium">{column}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map((row) => <tr key={row.id} className="border-t border-ev-border">{row.cells.map((cell, index) => <td key={columns[index]} className="px-4 py-3">{cell}</td>)}</tr>) :
        <tr><td colSpan={columns.length} className="px-4 py-5 text-ev-muted">{empty}</td></tr>}</tbody>
    </table>
  </div>;
}

export function EmptyState({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description: string; children?: ReactNode }) {
  return <div className="flex min-h-40 flex-col items-center justify-center gap-3 px-4 py-7 text-center">
    <span className="grid size-11 place-items-center rounded-lg border border-ev-border bg-ev-bg text-ev-accent"><Icon className="size-5" aria-hidden="true" /></span>
    <h3 className="text-sm font-semibold">{title}</h3>
    <p className="max-w-md text-sm leading-6 text-ev-muted">{description}</p>
    {children}
  </div>;
}

export function LoadingState({ label }: { label: string }) {
  return <p role="status" className="flex items-center gap-2 rounded-lg border border-ev-border bg-ev-card p-4 text-sm text-ev-muted">
    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{label}
  </p>;
}

export function ErrorState({ message }: { message: string }) {
  return <p role="alert" className="flex items-center gap-2 rounded-lg border border-ev-danger/30 bg-ev-danger/10 p-4 text-sm text-red-200">
    <AlertCircle className="size-4 shrink-0" aria-hidden="true" />{message}
  </p>;
}
