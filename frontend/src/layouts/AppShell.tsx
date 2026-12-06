import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { NavLink, Outlet, useLocation, useOutletContext } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Brand } from '../components/Brand';
import { Button, Status } from '../components/ui';
import { useBackendHealth } from '../hooks/useBackendHealth';
import { navigation } from '../navigation';
import { browserMode } from '../services/mode';
import { stopBrowserMonitoring, useBrowserStream } from '../vision/browserRuntime';
import { monitoringLabel } from '../services/backend';

export function useShellBackend() {
  return useOutletContext<ReturnType<typeof useBackendHealth>>();
}

function AppNavigation({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return <nav aria-label="Application" className="grid gap-1.5">
    {navigation.map(({ to, label, short, icon: Icon }) =>
      <NavLink key={to} to={to} aria-label={label} title={collapsed ? label : undefined} onClick={onNavigate}
        className={({ isActive }) => 'ds-nav-link ' + (collapsed ? 'ds-nav-compact ' : '') + (isActive ? 'ds-nav-active' : '')}>
        <Icon className="size-[18px] shrink-0" aria-hidden="true" />
        {!collapsed && <span>{short}</span>}
      </NavLink>
    )}
  </nav>;
}

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  const backend = useBackendHealth();
  const stream = useBrowserStream();
  const reducedMotion = useReducedMotion();
  const current = navigation.find(({ to }) => to === pathname);
  const tracking = backend.health?.monitoring_status;

  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  return <div className="min-h-screen bg-ev-bg text-ev-text lg:flex">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:m-3 focus:rounded-md focus:bg-ev-card focus:p-3">Skip to content</a>
    <aside className={'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-ev-border bg-[#101827] lg:flex ' + (collapsed ? 'w-[76px]' : 'w-[232px]')}>
      <div className={'flex h-[68px] items-center border-b border-ev-border ' + (collapsed ? 'justify-center' : 'px-5')}><Brand compact={collapsed} /></div>
      <div className="px-3 py-5"><AppNavigation collapsed={collapsed} /></div>
      <div className="mt-auto border-t border-ev-border p-3">
        <Button variant="ghost" className={collapsed ? 'w-full px-0' : 'w-full justify-start'} onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : undefined}>
          {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /> Collapse sidebar</>}
        </Button>
      </div>
    </aside>
    <dialog ref={drawer} aria-label="Application navigation" className="ds-drawer">
      <div className="flex h-[68px] items-center justify-between border-b border-ev-border px-4">
        <Brand /><Button aria-label="Close navigation" variant="ghost" onClick={() => drawer.current?.close()}><X className="size-5" /></Button>
      </div>
      <div className="p-3"><AppNavigation onNavigate={() => drawer.current?.close()} /></div>
    </dialog>
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-20 flex min-h-[68px] flex-wrap items-center justify-between gap-2 border-b border-ev-border bg-ev-bg/95 px-4 py-2 sm:px-7 lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" aria-label="Open navigation" aria-haspopup="dialog" className="lg:hidden" onClick={() => drawer.current?.showModal()}><Menu className="size-5" /></Button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
            <span className="hidden text-ev-muted sm:inline">Workspace</span>
            <ChevronRight className="hidden size-3.5 text-ev-muted sm:inline" aria-hidden="true" />
            <span className="truncate font-medium" aria-current="page">{current?.short ?? 'Workspace'}</span>
          </nav>
        </div>
        <div className="flex flex-wrap gap-2" role="status" aria-label="System status">
          {browserMode ? <><Status label="Browser AI Mode" tone="info" />
            {stream && <Button onClick={() => stopBrowserMonitoring()}>Stop camera</Button>}</> : <><Status label={backend.state === 'online' ? 'Backend online' : backend.state === 'checking' ? 'Checking backend' : 'Backend offline'}
            tone={backend.state === 'online' ? 'success' : backend.state === 'offline' ? 'critical' : 'neutral'} />
          <div className="hidden md:block"><Status label={monitoringLabel(tracking)} tone={tracking === 'ready' ? 'success' : 'neutral'} /></div></>}
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1480px] px-4 py-6 sm:px-7 sm:py-8 lg:px-8">
        <motion.div key={pathname} initial={reducedMotion ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : 0.16 }}>
          <Outlet context={backend} />
        </motion.div>
      </main>
    </div>
  </div>;
}
