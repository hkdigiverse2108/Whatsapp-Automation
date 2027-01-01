import { phoneEntries } from "../services/vcard";
import { cleanQuery, matches } from "../services/search";
import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Search,
  Star,
  Pin,
  CheckCheck,
  Check,
  ArrowLeft,
  Smile,
  Paperclip,
  Send,
  MessagesSquare,
  FileText,
  Smartphone,
  RefreshCw,
  X,
} from "lucide-react";
import { Account, WhatsAppStatus, MessageTemplate } from "../types";
import { Modal } from "../components/ui/Modal";
import { Avatar } from "../layouts/AppLayout";
import { api } from "../services/api";
import { useToast } from "../components/ui/Toast";
import { validatePhone } from "../services/validation";
import { templateText } from "../services/templates";
type Chat = {
  id: string;
  name: string;
  last: string;
  unread: number;
  at: number;
  pinned: boolean;
  phone?: string;
  mode?: string;
  starred?: boolean;
};
type Message = {
  id: string;
  body: string;
  out: boolean;
  at: number;
  ack: number;
  media?: { mime: string; data: string };
};
const now = () => Math.floor(Date.now() / 1000);
const time = (t: number) =>
  new Date(t * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
const day = (t: number) =>
  new Date(t * 1000).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export function InboxPage({
  status,
  user,
}: {
  status: WhatsAppStatus | null;
  user: Account;
}) {
  const ready = status?.is_connected;
  const linking = ["starting", "qr", "authenticated"].includes(
    status?.state || "",
  );
  const chatCacheKey = `inbox-chats-${user.workspace_uuid}`;
  const [chats, setChats] = useState<Chat[]>(() => {
      try {
        const raw = sessionStorage.getItem(chatCacheKey);
        return raw ? JSON.parse(raw) : [];
      } catch {
        return [];
      }
    }),
    [loadingChats, setLoadingChats] = useState(false),
    [selected, select] = useState<Chat | null>(null),
    [filter, tab] = useState("All"),
    [q, query] = useState(""),
    [modal, show] = useState(() => !!sessionStorage.getItem("phone-directory")),
    [directory, book] = useState<{ name: string; id: string; phone: string }[]>(
      [],
    ),
    [picked, remember] = useState<typeof directory>([]),
    [bookQuery, find] = useState(""),
    [bookError, bookNotice] = useState(""),
    [err, error] = useState(""),
    [refresh, bump] = useState(0);
  const [stars, star] = useState<string[]>([]);
  const [cc, country] = useState("+91");
  useEffect(() => {
    sessionStorage.removeItem("phone-directory");
    api
      .get<any>("/settings")
      .then((s) => country(s.default_country_code))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!modal || !ready) return;
    let live = true;
    bookNotice("Loading saved contacts…");
    book([]);
    find(q);
    api
      .get<typeof directory>("/whatsapp/contacts")
      .then((x) => {
        if (live) {
          book(x);
          bookNotice("");
        }
      })
      .catch((e) => {
        if (live) bookNotice(e.message);
      });
    return () => {
      live = false;
    };
  }, [modal, ready]);
  async function pick() {
    try {
      const list = await (navigator as any).contacts.select(["name", "tel"], {
        multiple: true,
      });
      const people = list.flatMap((p: any) =>
        (p.tel || []).map((phone: string) => ({
          phone,
          id: phone,
          name: p.name?.[0] || phone,
        })),
      );
      remember((old) => [...people, ...old]);
      bookNotice("");
      find("");
    } catch (e: any) {
      if (e.name !== "AbortError")
        notify("Phone contact picker unavailable.", "error");
    }
  }
  async function flag(c: Chat, patch: Partial<Chat>) {
    try {
      await api.post("/whatsapp/flag", { chat: c.id, ...patch });
      setChats((rows) =>
        rows.map((x) => (x.id === c.id ? { ...x, ...patch } : x)),
      );
      if (patch.starred !== undefined)
        star((s) =>
          patch.starred
            ? [...new Set([...s, c.id])]
            : s.filter((id) => id !== c.id),
        );
      select((v) => (v?.id === c.id ? { ...v, ...patch } : v));
    } catch (e: any) {
      notify(e.message, "error");
    }
  }
  const { notify } = useToast();
  const active = chats.find((x) => x.id === selected?.id) || selected;
  function open(c: Chat) {
    select(c);
    if (c.unread)
      api
        .post("/whatsapp/seen", { chat: c.id })
        .then(() => bump((x) => x + 1))
        .catch(() => {});
  }
  async function start(phone: string, name: string) {
    try {
      const cleaned = phone.replace(/[ ()-]/g, "").replace(/^00/, "+");
      const local = /^0?\d{10}$/.test(cleaned)
        ? cc + cleaned.slice(-10)
        : cleaned;
      if (!/^([+]?[1-9]\d{7,14}|\d{5,25}@(lid|c\.us))$/.test(local))
        return notify("Use a mobile number with its country code.", "warning");
      const target = await api.post<{ id: string; phone: string }>(
        "/whatsapp/resolve",
        { chat: local },
      );
      open({
        ...target,
        name: name || target.phone,
        last: "",
        unread: 0,
        pinned: false,
        at: now(),
      });
      show(false);
    } catch (e: any) {
      notify(e.message, "error");
    }
  }
  useEffect(() => {
    if (!ready) {
      setChats([]);
      setLoadingChats(false);
      select(null);
      return;
    }
    let live = true,
      busy = false;
    let cached = sessionStorage.getItem("open-chat");
    if (cached) {
      sessionStorage.removeItem("open-chat");
      const c = JSON.parse(cached);
      start(c.phone, c.name);
    }
    setLoadingChats((prev) => (chats.length === 0 ? true : prev));
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const data = await api.get<Chat[]>("/whatsapp/chats");
        if (live) {
          setChats(data);
          try {
            sessionStorage.setItem(chatCacheKey, JSON.stringify(data));
          } catch {}
          star(data.filter((x) => x.starred).map((x) => x.id));
          error("");
        }
      } catch (e: any) {
        if (live && chats.length === 0) error(e.message);
      } finally {
        busy = false;
        if (live) setLoadingChats(false);
      }
    }
    load();
    window.addEventListener("hk-whatsapp", load);
    const id = setInterval(load, 8000);
    return () => {
      live = false;
      window.removeEventListener("hk-whatsapp", load);
      clearInterval(id);
    };
  }, [ready, refresh]);
  const people = [...picked, ...directory];
  const visible = chats
    .filter(
      (c) =>
        matches(q, c.name, c.phone, c.id.split("@")[0], c.last) &&
        (filter === "All" ||
          (filter === "Unread" && c.unread > 0) ||
          (filter === "Starred" && stars.includes(c.id)) ||
          (filter === "Pinned" && c.pinned)),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
  async function pin(c: Chat) {
    try {
      const value = (
        await api.post<Chat>("/whatsapp/pin", {
          chat: c.id,
          pinned: !c.pinned,
        })
      ).pinned;
      setChats((cs) =>
        cs.map((a) => (a.id === c.id ? { ...a, pinned: value } : a)),
      );
      select({ ...c, pinned: value });
    } catch (e: any) {
      notify(e.message, "error");
    }
  }
  return (
    <div className={"inbox " + (active ? "viewChat" : "")}>
      <div className="chatList">
        <div className="p-4 space-y-3">
          <div className="row">
            <h1 className="mr-auto">Chats</h1>
            {ready && (
              <>
                <button
                  className="icon"
                  title="Refresh chats"
                  onClick={() => bump((x) => x + 1)}
                >
                  <RefreshCw
                    size={16}
                    className={loadingChats ? "animate-spin text-[#128C7E]" : ""}
                  />
                </button>
                <button
                  className="icon"
                  title="New chat"
                  onClick={() => show(true)}
                >
                  <Plus size={20} />
                </button>
              </>
            )}
          </div>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 muted" />
            <input
              type="search"
              className="hk-input pl-9"
              placeholder="Search or start new chat"
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  ready &&
                  /^[+ ()0-9-]{8,25}$/.test(q.trim())
                )
                  start(q.trim(), "");
              }}
              value={q}
              onChange={(e) => query(cleanQuery(e.target.value))}
            />
          </div>
          <div className="row gap-1 overflow-x-auto">
            {["All", "Unread", "Starred", "Pinned"].map((f) => (
              <button
                className={"chatFilter " + (filter === f ? "current" : "")}
                key={f}
                onClick={() => tab(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-y-auto">
          {err && <p className="p-4 text-amber-600">{err}</p>}
          {ready && q.trim() && (
            <button
              className="result text-xs accent"
              onClick={() => show(true)}
            >
              <Search size={14} /> Search phone contacts
            </button>
          )}
          {visible.map((c) => (
            <button
              key={c.id}
              className={"chatItem " + (active?.id === c.id ? "current" : "")}
              onClick={() => open(c)}
            >
              <Avatar name={c.name} />
              <div className="min-w-0 flex-1 text-left">
                <div className="row">
                  <b className="truncate mr-auto">{c.name}</b>
                  {c.pinned && <Pin size={13} />}
                  {stars.includes(c.id) && <Star size={13} fill="orange" />}
                  <small className="muted">
                    {day(c.at) === day(now()) ? time(c.at) : day(c.at)}
                  </small>
                </div>
                <div className="row mt-1">
                  <p className="truncate muted text-xs mr-auto">{c.last}</p>
                  {c.unread > 0 && <small className="unread">{c.unread}</small>}
                </div>
              </div>
            </button>
          ))}
          {!visible.length && (
            <div className="p-5 muted text-center">
              {ready && loadingChats ? (
                <div className="space-y-3 text-left">
                  <div className="flex items-center justify-center gap-2 text-xs font-medium text-[#075E54] dark:text-[#25D366] pb-1">
                    <RefreshCw size={14} className="animate-spin" />
                    <span>Syncing chats from your phone…</span>
                  </div>
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="flex items-center gap-3 p-2 rounded-xl animate-pulse"
                    >
                      <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-2.5 w-1/2 rounded bg-slate-100 dark:bg-slate-800/60" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : linking ? (
                <div className="flex flex-col items-center gap-2 py-4 text-xs font-medium text-[#075E54] dark:text-[#25D366]">
                  <RefreshCw size={18} className="animate-spin" />
                  <span>Connecting WhatsApp…</span>
                </div>
              ) : ready ? (
                "No matching chats."
              ) : (
                <button
                  className="hk-btn-primary"
                  onClick={() => (location.hash = "whatsapp")}
                >
                  Link WhatsApp
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {active && ready ? (
        <div className="thread">
          <div className="chatBar row">
            <button className="icon back" onClick={() => select(null)}>
              <ArrowLeft size={17} />
            </button>
            <Avatar name={active.name} />
            <div className="mr-auto truncate">
              <b>{active.name}</b>
              <p className="muted text-xs">
                {active.phone ||
                  (active.id.endsWith("@c.us")
                    ? "+" + active.id.split("@")[0]
                    : "WhatsApp")}
              </p>
            </div>
            <button
              className="icon"
              title="Pin chat"
              onClick={() => pin(active)}
            >
              <Pin size={18} fill={active.pinned ? "currentColor" : "none"} />
            </button>
            <button
              className="icon"
              title="Star chat"
              onClick={() =>
                flag(active, { starred: !stars.includes(active.id) })
              }
            >
              <Star
                size={18}
                fill={stars.includes(active.id) ? "orange" : "none"}
              />
            </button>
          </div>
          <Conversation
            key={active.id}
            chat={active}
            canTemplates={user.features.includes("templates")}
            sent={(m) => {
              setChats((rows) => [
                { ...active, last: m.body, at: m.at },
                ...rows.filter((c) => c.id !== active.id),
              ]);
            }}
          />
        </div>
      ) : (
        <div className="wall flex-1 flex items-center justify-center">
          <div className="text-center p-6">
            <div className="symbol mx-auto mb-4">
              <MessagesSquare />
            </div>
            <h1>{ready ? "Select a conversation" : "Connect your WhatsApp"}</h1>
            <p className="mt-2 mb-5">
              {ready
                ? "Choose a chat from the list to start replying."
                : "Link a device to see recent chats and reply here."}
            </p>
            {!ready && (
              <button
                className="hk-btn-primary"
                onClick={() => (location.hash = "whatsapp")}
              >
                <Smartphone size={16} />
                Link WhatsApp
              </button>
            )}
          </div>
        </div>
      )}
      <Modal
        open={modal}
        onClose={() => show(false)}
        title="New chat · Phone contacts"
      >
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const raw = String(new FormData(e.currentTarget).get("phone") || "");
            const res = validatePhone(raw, "+91");
            if (!res.valid) {
              notify(res.error || "Enter a valid mobile number.", "error");
              return;
            }
            start(res.value, "");
          }}
        >
          <input
            className="hk-input"
            name="phone"
            placeholder="Mobile with country code"
            required
          />
          <button className="hk-btn-primary">Open chat</button>
        </form>
        <div className="mt-5 space-y-3">
          <div className="row flex-wrap">
            <b>Phone directory · {people.length}</b>
            <label className="hk-btn-secondary cursor-pointer">
              Open .vcf
              <input
                className="sr-only"
                type="file"
                accept=".vcf,text/vcard"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    remember(await phoneEntries(f));
                    find("");
                    bookNotice("");
                  } catch (err: any) {
                    notify(err.message, "error");
                  }
                }}
              />
            </label>
            {"contacts" in navigator && (
              <button className="hk-btn-secondary" onClick={pick}>
                Pick from phone
              </button>
            )}
          </div>
          <input
            className="hk-input"
            type="search"
            value={bookQuery}
            placeholder="Find a contact or number…"
            onChange={(e) => find(cleanQuery(e.target.value))}
          />
          <p className="text-xs muted">
            {bookError ||
              "Linked-device contacts plus selected phone or vCard entries. Imported entries stay in this tab until you leave the inbox."}
          </p>
          <div className="max-h-[42vh] overflow-auto">
            {people
              .filter((x) => matches(bookQuery, x.name, x.phone))
              .map((x, i) => (
                <button
                  key={x.id + i}
                  className="result"
                  onClick={() => start(x.id, x.name)}
                >
                  <Avatar name={x.name || x.phone || "?"} />
                  <div className="text-left">
                    <b>{x.name}</b>
                    <p className="muted">{x.phone || "WhatsApp contact"}</p>
                  </div>
                </button>
              ))}
            {!bookError &&
              !people.some((x) => matches(bookQuery, x.name, x.phone)) && (
                <p className="muted">No matching saved contacts.</p>
              )}
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Conversation({
  chat,
  canTemplates,
  sent,
}: {
  chat: Chat;
  canTemplates: boolean;
  sent: (m: Message) => void;
}) {
  const [messages, set] = useState<Message[]>([]),
    [value, type] = useState(""),
    [file, attach] = useState<File>(),
    [busy, wait] = useState(false),
    [panel, toggle] = useState(""),
    [rows, templates] = useState<MessageTemplate[]>([]),
    [err, error] = useState(""),
    [previewImg, setPreviewImg] = useState<string | null>(null),
    [attachPreview, setAttachPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) {
      setAttachPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setAttachPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const { notify } = useToast(),
    scroll = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    generation = useRef(0);
  useEffect(() => {
    function refreshTemplates() {
      if (canTemplates)
        api
          .get<MessageTemplate[]>("/templates")
          .then((x) => templates(x.filter((t) => t.status === "Ready")))
          .catch(() => {});
    }
    refreshTemplates();
    window.addEventListener("hk-data", refreshTemplates);
    let alive = true,
      running = false;
    async function load() {
      if (document.hidden || running) return;
      running = true;
      const g = generation.current;
      try {
        const list = await api.post<Message[]>("/whatsapp/messages", {
          chat: chat.id,
        });
        if (alive && generation.current === g) {
          set(list);
          error("");
        }
      } catch (e: any) {
        if (alive) error(e.message);
      } finally {
        running = false;
      }
    }
    load();
    window.addEventListener("hk-whatsapp", load);
    const id = setInterval(load, 4500);
    return () => {
      window.removeEventListener("hk-data", refreshTemplates);
      alive = false;
      window.removeEventListener("hk-whatsapp", load);
      clearInterval(id);
    };
  }, [chat.id]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages[messages.length - 1]?.id, panel]);
  async function send(reply?: string) {
    const text = reply ?? value;
    if (busy || (!text.trim() && !file)) return;
    wait(true);
    try {
      const data = new FormData();
      data.append("chat", chat.id);
      data.append("text", text);
      if (!reply && file) data.append("attachment", file);
      const m = await api.post<Message>("/whatsapp/send", data);
      generation.current++;
      const all = [...messages.filter((x) => x.id !== m.id), m];
      set(all);
      sent(m);
      if (!reply) {
        attach(undefined);
        type("");
        toggle("");
      }
    } catch (e: any) {
      notify(e.message, "error");
    } finally {
      wait(false);
    }
  }
  function choose(t: MessageTemplate) {
    const text = [templateText(t), t.include_opt_out ? t.opt_out_text : ""]
      .filter(Boolean)
      .join("\n\n");
    type(
      text
        .replace(/{{\s*name\s*}}/gi, () => chat.name)
        .replace(/{{\s*phone\s*}}/gi, () => chat.phone || "{{phone}}"),
    );
    toggle("");
  }
  return (
    <>
      <div className="messages wall" ref={scroll}>
        {err && <p className="dateTag">{err}</p>}
        {messages.map((m, i) => (
          <React.Fragment key={m.id}>
            {(!i || day(m.at) !== day(messages[i - 1].at)) && (
              <small className="dateTag">{day(m.at)}</small>
            )}
            <div className={"message " + (m.out ? "out" : "")}>
              {m.media && (
                <img
                  src={`data:${m.media.mime};base64,${m.media.data}`}
                  alt="WhatsApp image"
                  className="rounded-xl max-w-[240px] max-h-60 object-contain mb-1.5 cursor-pointer hover:opacity-95 transition"
                  onClick={() =>
                    setPreviewImg(`data:${m.media!.mime};base64,${m.media!.data}`)
                  }
                />
              )}
              {(!m.media || (m.body && m.body !== "[image]" && m.body !== "[sticker]")) &&
                m.body}
              <small>
                {time(m.at)}
                {m.out &&
                  (m.ack >= 2 ? (
                    <CheckCheck
                      size={16}
                      color={m.ack > 2 ? "#108bc0" : undefined}
                    />
                  ) : m.ack === 1 ? (
                    <Check size={15} />
                  ) : m.ack === -1 ? (
                    "Failed"
                  ) : (
                    "Pending"
                  ))}
              </small>
            </div>
          </React.Fragment>
        ))}
      </div>
      <div className="compose">
        {panel === "templates" && (
          <div className="max-h-44 overflow-auto">
            {rows.map((t) => (
              <button key={t.id} className="result" onClick={() => choose(t)}>
                <b>{t.name}</b>
                <span className="muted truncate">{t.body}</span>
              </button>
            ))}
            {!rows.length && "No ready templates."}
          </div>
        )}
        {panel === "emoji" && (
          <div className="row p-2 flex-wrap">
            {"😊 👋 🙂 🙏 ❤️ 👍 ✅ 📦 🎉 🚚".split(" ").map((x) => (
              <button key={x} onClick={() => type(value + x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        {file && (
          <button
            className="row p-2 gap-2"
            onClick={() => attach(undefined)}
            title="Remove attachment"
          >
            {attachPreview && (
              <img
                src={attachPreview}
                alt={file.name}
                className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
              />
            )}
            <span className="truncate max-w-[220px]">{file.name}</span>
            <X size={15} />
          </button>
        )}
        {/{{.*?}}/.test(value) && (
          <p className="text-amber-600">
            Fill in the remaining variables before sending.
          </p>
        )}
        <div className="row">
          {(
            [
              ["templates", "Templates", FileText],
              ["emoji", "Emoji", Smile],
            ] as const
          )
            .filter(([id]) => id !== "templates" || canTemplates)
            .map(([id, title, Icon]) => (
              <button
                key={id}
                title={title}
                className={"icon " + (panel === id ? "current" : "")}
                onClick={() => toggle(panel === id ? "" : id)}
              >
                <Icon size={18} />
              </button>
            ))}
          <>
            <button
              title="Attach PDF, JPEG or PNG"
              className="icon"
              onClick={() => input.current?.click()}
            >
              <Paperclip size={18} />
            </button>
            <input
              hidden
              ref={input}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(e) => {
                attach(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </>
          <textarea
            rows={1}
            disabled={busy}
            className="hk-input resize-none min-w-0"
            value={value}
            placeholder="Type a message…"
            maxLength={4096}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                if (!/{{.*?}}/.test(value)) send();
              }
            }}
            onChange={(e) => type(e.target.value)}
          />
          <button
            className="hk-btn-primary"
            disabled={busy || (!value.trim() && !file) || /{{.*?}}/.test(value)}
            title="Send message"
            onClick={() => send()}
          >
            <Send size={17} />
          </button>
        </div>
      </div>
      <Modal
        open={Boolean(previewImg)}
        onClose={() => setPreviewImg(null)}
        title="Image preview"
        maxWidth="max-w-3xl"
      >
        {previewImg && (
          <div className="flex justify-center">
            <img
              src={previewImg}
              alt="WhatsApp attachment preview"
              className="max-h-[75vh] max-w-full rounded-xl object-contain"
            />
          </div>
        )}
      </Modal>
    </>
  );
}
