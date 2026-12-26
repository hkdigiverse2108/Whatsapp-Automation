import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileText,
  FlaskConical,
  HelpCircle,
  LayoutDashboard,
  Megaphone,
  Menu,
  Moon,
  QrCode,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { PageId, WhatsAppStatus } from '../types';

interface AppLayoutProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  demoMode: boolean;
  onToggleDemo: () => void;
  whatsappStatus: WhatsAppStatus | null;
  appName: string;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: PageId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'whatsapp', label: 'WhatsApp Connection', icon: QrCode },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'batches', label: 'Daily Batches', icon: CalendarClock },
  { id: 'templates', label: 'Message Templates', icon: FileText },
  { id: 'logs', label: 'Activity Logs', icon: Activity },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'help', label: 'Help & Documentation', icon: HelpCircle },
];

export const AppLayout: React.FC<AppLayoutProps> = ({
  activePage,
  onNavigate,
  darkMode,
  onToggleTheme,
  demoMode,
  onToggleDemo,
  whatsappStatus,
  appName,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const pageTitle = NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard';

  const handleNav = (id: PageId) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-[#F5F7FA] dark:bg-[#0B1220] text-slate-900 dark:text-slate-100">
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen flex flex-col bg-[#075E54] dark:bg-[#0D1628] border-r border-[#064d45] dark:border-slate-800 text-white transition-all duration-200 ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-white/10">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="flex items-center gap-3 min-w-0"
          >
            <div className="w-9 h-9 rounded-xl bg-[#25D366] text-[#075E54] flex items-center justify-center font-bold text-sm shrink-0 shadow-sm">
              HK
            </div>
            {!collapsed && (
              <div className="text-left min-w-0">
                <div className="font-bold text-sm tracking-tight truncate">{appName || 'HK Connect'}</div>
                <div className="text-[11px] text-white/70 truncate">Campaign Manager</div>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg hover:bg-white/10"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive
                    ? 'bg-white text-[#075E54] dark:bg-[#128C7E] dark:text-white shadow-sm'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Collapse toggle */}
        <div className="hidden lg:flex items-center justify-between px-3 py-3 border-t border-white/10">
          {!collapsed && <span className="text-[11px] text-white/60 px-2">Local • v1.0</span>}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-white/75 hover:bg-white/10 hover:text-white ml-auto"
            aria-label="Toggle sidebar width"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Demo mode persistent banner */}
        {demoMode && (
          <div className="bg-amber-500 text-slate-950 px-4 py-1.5 text-xs font-semibold flex items-center justify-center gap-2">
            <FlaskConical className="w-3.5 h-3.5" />
            <span>
              DEMO MODE ACTIVE — Showing isolated synthetic data (1,000 contacts, 15 batches). No messages are ever sent to WhatsApp.
            </span>
          </div>
        )}

        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-16 bg-white/90 dark:bg-[#0D1628]/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-lg font-semibold tracking-tight truncate">{pageTitle}</h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* WhatsApp status pill */}
            <button
              type="button"
              onClick={() => handleNav('whatsapp')}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  whatsappStatus?.is_connected
                    ? 'bg-[#25D366]'
                    : whatsappStatus?.status === 'awaiting_qr_or_confirmation'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
                }`}
              />
              <span>
                {whatsappStatus?.is_connected
                  ? 'WhatsApp Connected'
                  : whatsappStatus?.status === 'awaiting_qr_or_confirmation'
                  ? 'Awaiting QR'
                  : 'WhatsApp Disconnected'}
              </span>
            </button>

            {/* Demo mode toggle */}
            <button
              type="button"
              onClick={onToggleDemo}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                demoMode
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Toggle isolated Demo Mode with 1,000 synthetic contacts"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{demoMode ? 'Exit Demo' : 'Demo Mode'}</span>
            </button>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              aria-label="Toggle dark mode"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Page container */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
