import React, { useCallback, useEffect, useState } from "react";
import logoMark from "./assets/logo-mark.png";
import defaultFavicon from "./assets/favicon.png";
import { AppLayout } from "./layouts/AppLayout";
import { ToastProvider, useToast } from "./components/ui/Toast";
import { api, setWorkspace } from "./services/api";
import { AppSettings, PageId, WhatsAppStatus } from "./types";
const DashboardPage = React.lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
import { WhatsAppPage } from "./pages/WhatsAppPage";
import { ContactsPage } from "./pages/ContactsPage";
import { CampaignsPage } from "./pages/CampaignsPage";
import { BatchesPage } from "./pages/BatchesPage";
import { RepeatSendPage } from "./pages/RepeatSendPage";
import { BotPage } from "./pages/BotPage";
import { TemplatesPage } from "./pages/TemplatesPage";
import { LogsPage } from "./pages/LogsPage";
import { ReportsPage } from "./pages/ReportsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { AuthPage } from "./pages/AuthPage";
import { TeamPage } from "./pages/TeamPage";
import { InboxPage } from "./pages/InboxPage";
import { Account } from "./types";

const AppInner: React.FC = () => {
  const { notify } = useToast();
  const [authUser, setAuthUser] = useState<Account | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [page, setPage] = useState<PageId>(
    (location.hash.slice(1) || "dashboard") as PageId,
  );
  const [batchNavOpts, setBatchNavOpts] = useState<{
    campaignId?: number;
    batchId?: number;
  }>({});
  const [darkMode, setDarkMode] = useState(false);
  const [appName, setAppName] = useState("HK Connect");
  const [appLogo, setAppLogo] = useState("");
  const [waStatus, setWaStatus] = useState<WhatsAppStatus | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [expiry, deadline] = useState(0);
  const loadBootstrap = useCallback(async () => {
    try {
      const meRes = await api.get<{ user: Account; remaining_ms: number }>(
        "/auth/me",
      );
      const expiresAt = Date.now() + meRes.remaining_ms;
      setWorkspace(meRes.user.workspace_uuid);

      const [s, wa] = await Promise.all([
        api.get<AppSettings>("/settings"),
        meRes.user.features.some((f: string) =>
          ["inbox", "whatsapp"].includes(f),
        )
          ? api.get<WhatsAppStatus>("/whatsapp/status")
          : Promise.resolve(null),
      ]);
      setAppName(s.app_name || "HK Connect");
      setAppLogo(s.app_logo || "");
      const isDark = s.theme === "dark";
      setDarkMode(isDark);
      document.documentElement.classList.toggle("dark", isDark);
      setWaStatus(wa);
      deadline(expiresAt);
      setAuthUser(meRes.user);
    } catch (e: any) {
      setAppName("HK Connect");
      setAppLogo("");
      setAuthUser(null);
      if (e.status !== 401)
        notify(
          "Unable to open the workspace. Check the server and sign in again.",
          "error",
        );
    } finally {
      setAuthChecked(true);
    }
  }, []);

  const refreshWa = useCallback(async () => {
    try {
      const wa = await api.get<WhatsAppStatus>("/whatsapp/status");
      setWaStatus(wa);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const expired = () => {
      setWorkspace("");
      for (const k of [
        "phone-directory",
        "open-chat",
        "find-campaigns",
        "find-contacts",
        "find-templates",
      ])
        sessionStorage.removeItem(k);
      deadline(0);
      setDarkMode(false);
      setBatchNavOpts({});
      document.documentElement.classList.remove("dark");
      setAppName("HK Connect");
      setAppLogo("");
      setAuthUser(null);
      setWaStatus(null);
      setPage("dashboard");
      history.replaceState(null, "", location.pathname);
    };
    const route = () =>
      setPage((location.hash.slice(1) || "dashboard") as PageId);
    window.addEventListener("expired", expired);
    window.addEventListener("hashchange", route);
    return () => {
      window.removeEventListener("expired", expired);
      window.removeEventListener("hashchange", route);
    };
  }, []);
  useEffect(() => {
    if (!authUser) return;
    const expire = () => window.dispatchEvent(new Event("expired"));
    const checkTime = () => {
      if (Date.now() >= expiry) expire();
    };
    const timeout = window.setTimeout(expire, Math.max(0, expiry - Date.now()));
    window.addEventListener("pageshow", checkTime);
    let alive = true,
      loading = false;
    const poll = async () => {
      if (Date.now() >= expiry) {
        expire();
        return;
      }
      if (document.hidden || loading) return;
      loading = true;
      try {
        const r = await api.get<{ revision: number; id: number }>(
          "/auth/access",
        );
        if (alive && r.id !== authUser.id)
          window.dispatchEvent(new Event("expired"));
        else if (alive && r.revision !== authUser.revision)
          await loadBootstrap();
      } catch (e: any) {
        if (alive && e.status === 401)
          window.dispatchEvent(new Event("expired"));
      } finally {
        loading = false;
      }
    };
    const events = new EventSource("/api/auth/events");
    let pending = new Set<string>();
    let next: number | undefined;
    function queue(kind: string) {
      if (!alive || document.hidden) return;
      pending.add(kind);
      if (next !== undefined) return;
      next = window.setTimeout(() => {
        next = undefined;
        if (pending.has("preferences")) {
          api
            .get<AppSettings>("/settings")
            .then((s) => {
              if (!alive) return;
              setAppName(s.app_name);
              setDarkMode(s.theme === "dark");
              document.documentElement.classList.toggle(
                "dark",
                s.theme === "dark",
              );
            })
            .catch(() => {});
        }
        if (pending.has("data")) setRefreshTick((t) => t + 1);
        if (
          pending.has("whatsapp") &&
          authUser?.features.some((f) => ["inbox", "whatsapp"].includes(f))
        )
          void refreshWa();
        for (const name of pending)
          window.dispatchEvent(new Event("hk-" + name));
        pending.clear();
      }, 240);
    }
    const resume = () => {
      void poll();
      queue("data");
      queue("team");
      queue("preferences");
      queue("whatsapp");
    };
    events.onmessage = (e) => {
      if (e.data === "expired") expire();
      else if (e.data === "access") void poll();
      else queue(e.data);
    };
    let reconnect = false;
    events.onerror = () => {
      reconnect = true;
      void poll();
    };
    events.onopen = () => {
      if (reconnect) resume();
      reconnect = false;
    };
    const fallback = setInterval(() => {
      queue("data");
      queue("team");
    }, 30000);

    const timer = setInterval(poll, 15000);
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive = false;
      events.close();
      clearTimeout(timeout);
      clearTimeout(next);
      clearInterval(fallback);
      window.removeEventListener("pageshow", checkTime);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [authUser, loadBootstrap, expiry, refreshWa]);
  const waLinking = ["starting", "qr", "authenticated"].includes(
    waStatus?.state || "",
  );
  useEffect(() => {
    if (!authUser) return;
    if (!authUser.features.some((f) => ["inbox", "whatsapp"].includes(f)))
      return;
    const intervalMs = page === "whatsapp" ? (waLinking ? 800 : 3000) : 20000;
    const id = setInterval(() => {
      if (!document.hidden) refreshWa();
    }, intervalMs);
    return () => clearInterval(id);
  }, [authUser, page, waLinking, refreshWa]);

  const handleToggleTheme = async () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      await api.put("/theme", { theme: next ? "dark" : "light" });
    } catch {
      setDarkMode(!next);
      document.documentElement.classList.toggle("dark", !next);
      notify("Theme could not be saved.", "error");
    }
  };

  const handleNavigate = (
    target: PageId,
    opts?: { campaignId?: number; batchId?: number },
  ) => {
    if (
      authUser &&
      !(
        (target === "team" || target === "repeat") &&
        authUser.role === "super_admin"
      ) &&
      !(
        target === "bot" &&
        (authUser.role === "super_admin" ||
          authUser.features.includes("inbox") ||
          authUser.features.includes("campaigns"))
      ) &&
      !authUser.features.includes(target)
    ) {
      notify("This feature is disabled by your super admin.", "warning");
      return;
    }
    if (opts) setBatchNavOpts(opts);
    else setBatchNavOpts({});
    location.hash = target;
    setPage(target);
  };

  useEffect(() => {
    const titleName = appName || "HK Connect";
    document.title = `${titleName} – WhatsApp Campaign Manager`;
    const href = appLogo || defaultFavicon;
    document
      .querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')
      .forEach((link) => {
        link.href = href;
      });
  }, [appName, appLogo]);

  if (!authChecked)
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[var(--bg)] text-[var(--ink)] p-6">
        <div className="relative flex items-center justify-center w-16 h-16">
          <span className="absolute inset-0 rounded-full border-2 border-emerald-500/20 border-t-emerald-600 animate-spin" />
          <img
            src={appLogo || logoMark}
            alt={appName}
            className="w-10 h-10 object-contain"
          />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold tracking-tight">{appName}</p>
          <p className="text-xs muted mt-0.5">Opening workspace…</p>
        </div>
      </div>
    );
  if (!authUser) return <AuthPage onLogin={loadBootstrap} />;
  return (
    <AppLayout
      user={authUser}
      onLogout={async () => {
        try {
          await api.post("/auth/logout");
          window.dispatchEvent(new Event("expired"));
        } catch {
          notify("Could not sign out. Try again.", "error");
        }
      }}
      activePage={page}
      onNavigate={(p) => handleNavigate(p)}
      darkMode={darkMode}
      onToggleTheme={handleToggleTheme}
      whatsappStatus={waStatus}
      appName={appName}
      appLogo={appLogo}
    >
      <React.Suspense
        fallback={
          <div className="min-h-[260px] flex items-center justify-center">
            <span className="w-6 h-6 rounded-full border-2 border-emerald-500/20 border-t-emerald-600 animate-spin" />
          </div>
        }
      >
        {(page === "team" || page === "repeat"
          ? authUser.role === "super_admin"
          : page === "bot"
            ? authUser.role === "super_admin" ||
              authUser.features.includes("inbox") ||
              authUser.features.includes("campaigns")
            : authUser.features.includes(page)) ? (
          <div key={authUser.id + "-" + authUser.revision + "-" + page} className="pageEnter">
            {page === "team" && authUser.role === "super_admin" && <TeamPage />}
            {page === "repeat" && authUser.role === "super_admin" && (
              <RepeatSendPage connected={Boolean(waStatus?.is_connected)} />
            )}
            {page === "bot" && <BotPage />}
            {page === "inbox" && (
              <InboxPage user={authUser} status={waStatus} />
            )}
            {page === "dashboard" && (
              <DashboardPage
                features={authUser.features}
                connected={Boolean(waStatus?.is_connected)}

                onNavigate={handleNavigate}
                refreshTick={refreshTick}
              />
            )}
            {page === "whatsapp" && (
              <WhatsAppPage
                canInbox={authUser.features.includes("inbox")}
                status={waStatus}
                onRefresh={refreshWa}
              />
            )}
            {page === "contacts" && <ContactsPage />}
            {page === "campaigns" && (
              <CampaignsPage
                features={authUser.features}

                onNavigate={handleNavigate}
              />
            )}
            {page === "batches" && (
              <BatchesPage
                initialCampaignId={batchNavOpts.campaignId}
                initialBatchId={batchNavOpts.batchId}
                refreshTick={refreshTick}
              />
            )}
            {page === "templates" && <TemplatesPage />}
            {page === "logs" && <LogsPage refreshTick={refreshTick} />}
            {page === "reports" && <ReportsPage />}
            {page === "settings" && (
              <SettingsPage
                onSettingsChanged={loadBootstrap}
                isSuperAdmin={authUser.role === "super_admin"}
              />
            )}
          </div>
        ) : (
          <p>Choose an available feature.</p>
        )}
      </React.Suspense>
    </AppLayout>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <AppInner />
  </ToastProvider>
);

export default App;
