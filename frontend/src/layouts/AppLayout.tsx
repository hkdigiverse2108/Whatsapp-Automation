import { cleanQuery, matches } from "../services/search";
import React, { useState, useEffect } from "react";
import logoMark from "../assets/logo-mark.png";
import {
  LayoutDashboard,
  MessagesSquare,
  Users,
  Smartphone,
  Megaphone,
  CalendarDays,
  Repeat,
  Bot,
  Files,
  ChartColumn,
  Activity,
  Settings,
  UsersRound,
  Search,
  PanelLeft,
  Moon,
  Sun,
  LogOut,
  ChevronRight,
  X,
} from "lucide-react";
import { Account, PageId, WhatsAppStatus } from "../types";
import { ConfirmDialog, Modal } from "../components/ui/Modal";
import { api } from "../services/api";
const groups: [string, [PageId, string, typeof Users][]][] = [
  [
    "Workspace",
    [
      ["dashboard", "Dashboard", LayoutDashboard],
      ["inbox", "Inbox", MessagesSquare],
      ["contacts", "Contacts", Users],
      ["whatsapp", "WhatsApp", Smartphone],
    ],
  ],
  [
    "Marketing",
    [
      ["campaigns", "Campaigns", Megaphone],
      ["batches", "Daily batches", CalendarDays],
      ["repeat", "Direct Repeat", Repeat],
      ["bot", "Bot Flow", Bot],
      ["templates", "Templates", Files],
    ],
  ],
  [
    "Insights",
    [
      ["reports", "Reports", ChartColumn],
      ["logs", "Activity log", Activity],
    ],
  ],
  [
    "Management",
    [
      ["team", "Team", UsersRound],
      ["settings", "Settings", Settings],
    ],
  ],
];
export function Logo({
  name = "HK Connect",
  src,
}: {
  name?: string;
  src?: string;
}) {
  return (
    <div className="logo">
      <span>
        <img
          src={src || logoMark}
          alt={name}
          className="w-9 h-9 object-contain transition-transform duration-300"
        />
      </span>
      <b className="truncate">{name}</b>
    </div>
  );
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className={"avatar shade" + ((name.charCodeAt(0) || 0) % 4)}>
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase() || "?"}
    </span>
  );
}
export function AppLayout({
  children,
  user,
  onLogout,
  activePage,
  onNavigate,
  darkMode,
  onToggleTheme,
  whatsappStatus: wa,
  appName,
  appLogo,
}: React.PropsWithChildren<{
  user: Account;
  onLogout: () => void;
  activePage: PageId;
  onNavigate: (p: PageId) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  whatsappStatus: WhatsAppStatus | null;
  appName: string;
  appLogo?: string;
}>) {
  const [open, setOpen] = useState(false),
    [small, setSmall] = useState(false),
    [find, setFind] = useState(false),
    [q, setQ] = useState(""),
    [hits, setHits] = useState<any[]>([]);
  const [notice, message] = useState("");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const can = (id: PageId) =>
    id === "team" || id === "repeat"
      ? user.role === "super_admin"
      : id === "bot"
        ? user.role === "super_admin" ||
          user.features.includes("inbox") ||
          user.features.includes("campaigns")
        : user.features.includes(id);
  const admin = user.role === "super_admin",
    nav = groups.flatMap((g) => g[1]).filter((x) => can(x[0]));
  const page = nav.find((x) => x[0] === activePage);
  const go = (id: PageId) => {
    setOpen(false);
    setFind(false);
    setQ("");
    onNavigate(id);
  };
  useEffect(() => {
    if (!page) go(nav[0][0]);
    document.querySelector("main")?.scrollTo(0, 0);
  }, [activePage, user.revision]);
  useEffect(() => {
    let alive = true;
    setHits([]);
    message("");
    if (!q.trim()) return;
    message("Searching…");
    const id = setTimeout(async () => {
      try {
        const suffix = "?search=" + encodeURIComponent(q.trim());
        const [c, t, m] = await Promise.all([
          can("contacts")
            ? api.get<any>("/contacts" + suffix + "&page_size=6")
            : { items: [] },
          can("templates") ? api.get<any[]>("/templates" + suffix) : [],
          can("campaigns") ? api.get<any[]>("/campaigns" + suffix) : [],
        ]);
        if (alive) {
          const results = [
            ...c.items.map((x: any) => [
              "contacts",
              x.name || x.phone,
              x.phone,
            ]),
            ...t.slice(0, 5).map((x) => ["templates", x.name, "Template"]),
            ...m.slice(0, 5).map((x) => ["campaigns", x.name, "Campaign"]),
          ];
          setHits(results);
          message(
            results.length || nav.some((x) => matches(q, x[1]))
              ? ""
              : "No matching results.",
          );
        }
      } catch {
        if (alive) message("Search failed. Try again.");
      }
    }, 220);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q, user.revision]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        setFind(true);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const connected = wa?.is_connected;
  return (
    <div
      className={"shell " + (open ? "opened " : "") + (small ? "compact" : "")}
    >
      {open && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside>
        <div className="brand">
          <Logo name={appName} src={appLogo} />
          <button className="mobile" onClick={() => setOpen(false)}>
            <X size={17} />
          </button>
        </div>
        <nav>
          {groups.map(([label, items]) => (
            <section key={label}>
              <h4>{label}</h4>
              {items
                .filter(([id]) => can(id))
                .map(([id, title, Icon]) => (
                  <button
                    key={id}
                    title={title}
                    aria-current={id === activePage ? "page" : undefined}
                    onClick={() => go(id)}
                  >
                    <Icon size={18} />
                    <span>{title}</span>
                    {id === "whatsapp" && (
                      <i
                        className={"dot ml-auto " + (connected ? "online" : "")}
                      />
                    )}
                  </button>
                ))}
            </section>
          ))}
        </nav>
        <div className="navFoot">
          <button onClick={onToggleTheme} title="Switch theme">
            {darkMode ? <Sun size={17} /> : <Moon size={17} />}
            <span>{darkMode ? "Light mode" : "Dark mode"}</span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="icon"
            aria-label="Toggle navigation"
            onClick={() =>
              matchMedia("(max-width:900px)").matches
                ? setOpen(!open)
                : setSmall(!small)
            }
          >
            <PanelLeft size={19} />
          </button>
          <button className="searchTop" onClick={() => setFind(true)}>
            <Search size={16} />
            <span>Search workspace…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="flex items-center gap-2.5 ml-auto">
            {can("whatsapp") && (
              <button
                className={"connection " + (connected ? "yes" : "")}
                onClick={() => go("whatsapp")}
              >
                <i className={"dot " + (connected ? "online" : "")} />
                {connected ? "Connected" : "Link WhatsApp"}
              </button>
            )}
            <span className="hidden sm:block h-6 w-px bg-slate-200 dark:bg-slate-800" />
            <button
              disabled={!can("settings")}
              className="account rounded-xl px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition"
              title="Account settings"
              onClick={() => go("settings")}
            >
              <div>
                <strong>{user.full_name}</strong>
                <small>
                  {admin ? "Super admin" : "Sub-admin · " + user.name}
                </small>
              </div>
              {user.profile ? (
                <img className="avatar" alt="" src={user.profile} />
              ) : (
                <Avatar name={user.full_name} />
              )}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-red-300 hover:text-red-600 hover:bg-red-50/60 dark:hover:border-red-800 dark:hover:text-red-400 dark:hover:bg-red-950/30 shadow-sm text-xs font-medium transition shrink-0"
              title="Sign out"
              onClick={() => setConfirmLogout(true)}
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className={activePage === "inbox" ? "inboxMain" : ""}>
          {children}
        </main>
      </div>
      <Modal
        title="Search workspace"
        open={find}
        onClose={() => {
          setFind(false);
          setQ("");
        }}
      >
        <input
          autoFocus
          className="hk-input mb-3"
          placeholder="Search contacts, templates, campaigns or pages"
          value={q}
          maxLength={100}
          onChange={(e) => setQ(cleanQuery(e.target.value))}
        />
        {nav
          .filter((x) => matches(q, x[1]))
          .map(([id, t, I]) => (
            <button className="result" key={id} onClick={() => go(id)}>
              <I size={16} />
              {t}
              <ChevronRight size={16} className="ml-auto" />
            </button>
          ))}
        <p className="text-xs muted">{notice}</p>
        {hits.map(([id, t, d], i) => (
          <button
            className="result"
            key={i}
            onClick={() => {
              sessionStorage.setItem(
                "find-" + id,
                cleanQuery(id === "contacts" ? d : t),
              );
              go(id);
              window.dispatchEvent(new Event("find-" + id));
            }}
          >
            {t}
            <small className="ml-auto">{d}</small>
          </button>
        ))}
      </Modal>
      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout();
        }}
        title="Sign out"
        description="Are you sure you want to sign out of your workspace?"
        confirmLabel="Sign out"
        danger
      />
    </div>
  );
}
