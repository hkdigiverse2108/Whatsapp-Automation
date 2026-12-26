import React, { useCallback, useEffect, useState } from 'react';
import { AppLayout } from './layouts/AppLayout';
import { ToastProvider, useToast } from './components/ui/Toast';
import { api } from './services/api';
import { AppSettings, PageId, WhatsAppStatus } from './types';
import { DashboardPage } from './pages/DashboardPage';
import { WhatsAppPage } from './pages/WhatsAppPage';
import { ContactsPage } from './pages/ContactsPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { BatchesPage } from './pages/BatchesPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { LogsPage } from './pages/LogsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { HelpPage } from './pages/HelpPage';
import { AuthPage } from './pages/AuthPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';

const AppInner: React.FC = () => {
  const { notify } = useToast();
  const [authUser, setAuthUser] = useState<any | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [page, setPage] = useState<PageId>('dashboard');
  const [batchNavOpts, setBatchNavOpts] = useState<{ campaignId?: number; batchId?: number }>({});
  const [darkMode, setDarkMode] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [appName, setAppName] = useState('HK Connect');
  const [waStatus, setWaStatus] = useState<WhatsAppStatus | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadBootstrap = useCallback(async () => {
    try {
      const meRes = await api.get<{ user: any }>('/auth/me');
      setAuthUser(meRes.user);
    } catch {
      setAuthUser(null);
    } finally {
      setAuthChecked(true);
    }
    try {
      const [s, wa] = await Promise.all([
        api.get<AppSettings>('/settings'),
        api.get<WhatsAppStatus>('/whatsapp/status'),
      ]);
      setDemoMode(Boolean(s.demo_mode));
      setAppName(s.app_name || 'HK Connect');
      const isDark = s.theme === 'dark';
      setDarkMode(isDark);
      document.documentElement.classList.toggle('dark', isDark);
      setWaStatus(wa);
    } catch {
      // Backend still starting up
    }
  }, []);

  const refreshWa = useCallback(async () => {
    try {
      const wa = await api.get<WhatsAppStatus>('/whatsapp/status');
      setWaStatus(wa);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Real-time Server-Sent Events subscription
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/events');
      const bump = () => setRefreshTick((t) => t + 1);
      es.addEventListener('batch_updated', bump);
      es.addEventListener('activity', bump);
      es.addEventListener('whatsapp_status', () => {
        refreshWa();
        bump();
      });
    } catch {
      // ignore
    }
    return () => {
      es?.close();
    };
  }, [refreshWa]);

  const handleToggleTheme = async () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      await api.put('/settings', { values: { theme: next ? 'dark' : 'light' } });
    } catch {
      // ignore
    }
  };

  const handleEnableDemo = async () => {
    try {
      const res = await api.post<any>('/demo/enable');
      setDemoMode(true);
      setRefreshTick((t) => t + 1);
      notify(
        res.already_seeded
          ? 'Switched to Demo Mode (1,000 synthetic contacts).'
          : 'Demo Mode seeded: 1,000 opted-in contacts → 15 daily batches!',
        'success'
      );
    } catch (err: any) {
      notify(err.message || 'Could not enable Demo Mode', 'error');
    }
  };

  const handleToggleDemo = async () => {
    if (demoMode) {
      await api.post('/demo/disable');
      setDemoMode(false);
      setRefreshTick((t) => t + 1);
      notify('Returned to Live Workspace.', 'info');
    } else {
      await handleEnableDemo();
    }
  };

  const handleNavigate = (target: PageId, opts?: { campaignId?: number; batchId?: number }) => {
    if (opts) setBatchNavOpts(opts);
    else if (target !== 'batches') setBatchNavOpts({});
    setPage(target);
  };

  return (
    <AppLayout
      activePage={page}
      onNavigate={(p) => handleNavigate(p)}
      darkMode={darkMode}
      onToggleTheme={handleToggleTheme}
      demoMode={demoMode}
      onToggleDemo={handleToggleDemo}
      whatsappStatus={waStatus}
      appName={appName}
    >
      {page === 'dashboard' && (
        <DashboardPage
          demoMode={demoMode}
          onNavigate={handleNavigate}
          onEnableDemo={handleEnableDemo}
          refreshTick={refreshTick}
        />
      )}
      {page === 'whatsapp' && <WhatsAppPage status={waStatus} onRefresh={refreshWa} />}
      {page === 'contacts' && <ContactsPage demoMode={demoMode} />}
      {page === 'campaigns' && <CampaignsPage demoMode={demoMode} onNavigate={handleNavigate} />}
      {page === 'batches' && (
        <BatchesPage
          demoMode={demoMode}
          initialCampaignId={batchNavOpts.campaignId}
          initialBatchId={batchNavOpts.batchId}
          refreshTick={refreshTick}
        />
      )}
      {page === 'templates' && <TemplatesPage demoMode={demoMode} />}
      {page === 'logs' && <LogsPage demoMode={demoMode} refreshTick={refreshTick} />}
      {page === 'reports' && <ReportsPage demoMode={demoMode} />}
      {page === 'settings' && <SettingsPage onSettingsChanged={loadBootstrap} />}
      {page === 'help' && <HelpPage />}
    </AppLayout>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <AppInner />
  </ToastProvider>
);

export default App;
