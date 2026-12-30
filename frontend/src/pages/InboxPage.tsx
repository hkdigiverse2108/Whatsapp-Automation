import { phoneEntries } from "../services/vcard";
import { cleanQuery, matches } from "../services/search";
import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  FileSearch,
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
  Zap,
  X,
  FileText,
  Smartphone,
  RefreshCw,
} from "lucide-react";
import { Account, WhatsAppStatus, MessageTemplate } from "../types";
import { Modal } from "../components/ui/Modal";
import { Avatar } from "../layouts/AppLayout";
import { api } from "../services/api";
import { useToast } from "../components/ui/Toast";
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
  const [chats, setChats] = useState<Chat[]>([]),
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
    [tool, ask] = useState({ action: "", id: 0 }),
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
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const data = await api.get<Chat[]>("/whatsapp/chats");
        if (live) {
          setChats(data);
          star(data.filter((x) => x.starred).map((x) => x.id));
          error("");
        }
      } catch (e: any) {
        if (live) error(e.message);
      } finally {
        busy = false;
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
          filter === (c.mode || "Human") ||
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
                  <RefreshCw size={16} />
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
            {["All", "Unread", "Starred", "Pinned", "Human", "Bot"].map((f) => (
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
                <div className="muted truncate text-xs mt-1">
                  {c.mode === "Bot"
                    ? "Bot queue"
                    : "Assigned to " + user.full_name}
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
              {ready ? (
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
              <b>{active.name}</b>{" "}
              <small className="pill blue hidden lg:inline">
                {active.mode === "Bot"
                  ? "Bot queue"
                  : "Handled by " + user.name}
              </small>
              <p className="muted text-xs">
                {active.phone ||
                  (active.id.endsWith("@c.us")
                    ? "+" + active.id.split("@")[0]
                    : "WhatsApp")}
              </p>
            </div>
            <button
              className="botBtn"
              title="Change handling label only. No automatic replies."
              onClick={() =>
                flag(active, { mode: active.mode === "Bot" ? "Human" : "Bot" })
              }
            >
              {active.mode === "Bot" ? "Take over" : "Return to bot"}
            </button>
            <button
              title="Ask AI for a draft"
              className="assistBtn"
              onClick={() => ask({ action: "reply", id: Date.now() })}
            >
              <Sparkles size={15} /> <span>Ask AI</span>
            </button>
            <button
              className="assistBtn"
              title="Conversation summary"
              onClick={() => ask({ action: "summary", id: Date.now() })}
            >
              <FileSearch size={15} /> <span>Summary</span>
            </button>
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
            tool={tool}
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
            start(String(new FormData(e.currentTarget).get("phone")), "");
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
  tool,
  canTemplates,
  sent,
}: {
  chat: Chat;
  tool: { action: string; id: number };
  canTemplates: boolean;
  sent: (m: Message) => void;
}) {
  const [messages, set] = useState<Message[]>([]),
    [value, type] = useState(""),
    [file, attach] = useState<File>(),
    [busy, wait] = useState(false),
    [panel, toggle] = useState(innerWidth >= 1150 ? "quick" : ""),
    [rows, templates] = useState<MessageTemplate[]>([]),
    [err, error] = useState("");
  const { notify } = useToast(),
    scroll = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    generation = useRef(0);
  const [answer, respond] = useState(""),
    [thinking, think] = useState(false),
    [variation, vary] = useState(0);
  const first = useRef(tool.id);
  async function assist(action: string) {
    if (thinking) return;
    if (action === "polish" && !value.trim())
      return notify("Write a draft first.", "info");
    think(true);
    try {
      const r = await api.post<{ text: string }>("/whatsapp/assist", {
        action,
        chat: chat.id,
        draft: action === "polish" ? value : "",
      });
      respond(r.text);
      toggle("answer");
    } catch (e: any) {
      notify(e.message, "error");
    } finally {
      think(false);
    }
  }
  useEffect(() => {
    if (first.current !== tool.id) {
      first.current = tool.id;
      assist(tool.action);
    }
  }, [tool.id]);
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
              {m.body}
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
        {thinking && <p className="muted p-2">Preparing suggestion…</p>}
        {panel === "answer" && (
          <div className="replies">
            <p className="whitespace-pre-wrap">{answer}</p>
            <div className="row mt-2">
              <button
                onClick={() => {
                  type(answer);
                  toggle("");
                }}
              >
                Use as draft
              </button>
              <button onClick={() => toggle("quick")}>Close</button>
            </div>
          </div>
        )}
        {panel === "quick" && (
          <div className="replies">
            <div className="row flex-wrap">
              <b>✧ Reply assistant</b>
              <span className="pill blue">{chat.mode || "Human"} mode</span>
              <button onClick={() => assist("polish")}>✧ Polish draft</button>
              <button className="ml-auto" onClick={() => vary((x) => x + 1)}>
                ↻ More replies
              </button>
              <button title="Close" onClick={() => toggle("")}>
                <X size={14} />
              </button>
            </div>
            <div className="grid gap-2 md:grid-cols-3 mt-2">
              {(variation % 2
                ? [
                    [
                      "Direct",
                      "Hi " +
                        chat.name +
                        ", I’ll confirm the details and get back to you.",
                    ],
                    [
                      "Friendly",
                      "Thanks for your patience! Is there anything else I can check for you? 😊",
                    ],
                    [
                      "Action",
                      "Could you share your order number so I can look it up?",
                    ],
                  ]
                : [
                    [
                      "Direct",
                      "Hi " +
                        chat.name +
                        "! Thank you for your message. I’m looking into this for you now. 👍",
                    ],
                    [
                      "Friendly",
                      "Hi! I’d be happy to help. Could you share a few more details? 😊",
                    ],
                    [
                      "Action",
                      "Would you prefer the details here on WhatsApp or a quick call? 📞",
                    ],
                  ]
              ).map(([k, v]) => (
                <section className="replyCard" key={k}>
                  <strong>{k}</strong>
                  <p>{v}</p>
                  <div className="row justify-between">
                    <button
                      onClick={() => {
                        type(v);
                        toggle("");
                      }}
                    >
                      ↖ Use text
                    </button>
                    <button
                      className="miniSend"
                      disabled={busy}
                      onClick={() => send(v)}
                    >
                      ➤ Send
                    </button>
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}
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
          <button className="row p-2" onClick={() => attach(undefined)}>
            {file.name}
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
              ["quick", "Quick replies", Zap],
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
    </>
  );
}
