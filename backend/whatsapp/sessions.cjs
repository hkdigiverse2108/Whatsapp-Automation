const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const QR = require("qrcode");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(process.env.PROFILE_ROOT || "./profiles");
const states = new Map();
function clientFor(key) {
  const args = [
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--disable-translate",
    "--metrics-recording-only",
    "--no-first-run",
    "--mute-audio",
    "--disable-gpu",
  ];
  if (process.env.CONTAINER_BROWSER === "1") {
    args.push(
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
    );
  }
  return new Client({
    authStrategy: new LocalAuth({ clientId: key, dataPath: root }),
    puppeteer: {
      executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
      headless: true,
      args,
    },
    qrMaxRetries: 6,
    webVersionCache: {
      type: "local",
      path: path.join(root, ".wwebjs_cache"),
    },
  });
}
const profile = (key) => path.join(root, "session-" + key);
async function close(entry) {
  try {
    await entry.client.destroy();
  } catch {}
}
async function connect(key, create = clientFor) {
  let prev = states.get(key);
  if (prev && prev.state !== "error") return snapshot(prev);
  let entry = { state: "starting", client: create(key) };
  states.set(key, entry);
  const c = entry.client;
  // The private API receives only a workspace identifier. Never forward message content.
  let pending;
  function signal() {
    if (pending || !process.env.HK_EVENT_URL || !process.env.BRIDGE_SECRET)
      return;
    pending = setTimeout(() => {
      pending = undefined;
      fetch(
        process.env.HK_EVENT_URL + "?workspace=" + encodeURIComponent(key),
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + process.env.BRIDGE_SECRET,
            "X-HK-Request": "1",
          },
          signal: AbortSignal.timeout(3000),
        },
      ).catch(() => {});
    }, 180);
  }
  for (const event of [
    "message",
    "message_create",
    "message_ack",
    "ready",
    "disconnected",
    "auth_failure",
  ])
    c.on(event, signal);
  const fail = () => {
    if (entry.state === "closing") return;
    entry.state = "error";
    entry.qr = null;
    void close(entry);
  };
  c.on("qr", async (code) => {
    const revision = (entry.revision = (entry.revision || 0) + 1);
    entry.state = "qr";
    try {
      let qr = await QR.toDataURL(code, {
        width: 320,
        margin: 2,
        errorCorrectionLevel: "L",
      });
      if (entry.state === "qr" && revision === entry.revision) entry.qr = qr;
    } catch {
      fail();
    }
  });
  c.on("authenticated", () => {
    entry.state = "authenticated";
    entry.qr = null;
  });
  c.on("ready", () => {
    entry.state = "ready";
    entry.qr = null;
    entry.number = c.info?.wid?.user;
    entry.name = c.info?.pushname;
    // Pre-warm chat list in the background so Inbox opens instantaneously
    fetchChatsFast(c)
      .then((list) => {
        if (Array.isArray(list)) {
          entry.chatsCache = { at: Date.now(), data: list };
        }
      })
      .catch(() => {});
  });
  c.on("disconnected", fail);
  c.on("auth_failure", fail);
  c.on("message", async (m) => {
    try {
      if (entry.state !== "ready") return;
      if (!m || m.fromMe || !m.from) return;
      if (m.from.endsWith("@g.us") || m.from === "status@broadcast") return;
      const body = String(m.body || "").trim();
      if (!body) return;
      const base = process.env.HK_EVENT_URL
        ? process.env.HK_EVENT_URL.replace(/\/whatsapp-event.*$/, "/bot-message")
        : `http://127.0.0.1:${process.env.APP_PORT || "8000"}/api/internal/bot-message`;
      await fetch(base, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + (process.env.BRIDGE_SECRET || ""),
          "X-HK-Request": "1",
        },
        body: JSON.stringify({
          workspace: key,
          event: "message",
          from: m.from,
          body,
          timestamp: m.timestamp || 0,
        }),
      });
    } catch {}
  });
  if (prev) await close(prev);
  if (entry.state !== "closing") c.initialize().catch(fail);
  return snapshot(entry);
}
function cleanText(val, maxLen) {
  const s = String(val || "").replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "",
  );
  if (!maxLen) return s;
  return Array.from(s).slice(0, maxLen).join("");
}
async function fetchChatsFast(c) {
  let list = null;
  if (c.pupPage) {
    try {
      list = await c.pupPage.evaluate(() => {
        const store = window.Store?.Chat;
        if (!store) return null;
        const models =
          typeof store.getModelsArray === "function"
            ? store.getModelsArray()
            : store._models || [];
        const out = [];
        for (const chat of models) {
          if (!chat || chat.isGroup) continue;
          const id = chat.id?._serialized || "";
          if (!/@(lid|c\.us)$/.test(id)) continue;
          const user = chat.id?.user || "";
          const server = chat.id?.server || "";
          const lastMsg = chat.msgs?.last?.();
          let last = "";
          if (lastMsg) {
            last = String(
              lastMsg.body ||
                lastMsg.caption ||
                (lastMsg.type ? "[" + lastMsg.type + "]" : ""),
            ).slice(0, 200);
          }
          out.push({
            id,
            name: String(
              chat.formattedTitle ||
                chat.name ||
                chat.contact?.name ||
                chat.contact?.pushname ||
                user ||
                id,
            ),
            phone: server === "c.us" && user ? "+" + user : "",
            unread: Number(chat.unreadCount || 0),
            pinned: Boolean(chat.pin),
            at: Number(chat.t || 0),
            last,
          });
        }
        out.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
        return out.slice(0, 300);
      });
    } catch {}
  }
  if (Array.isArray(list)) {
    return list.map((x) => ({
      ...x,
      name: cleanText(x.name),
      last: cleanText(x.last, 180),
    }));
  }
  const chats = await Promise.race([
    c.getChats(),
    new Promise((_, rej) =>
      setTimeout(() => rej(new Error("chats_timeout")), 25000),
    ),
  ]);
  return (Array.isArray(chats) ? chats : [])
    .filter(
      (x) =>
        x &&
        !x.isGroup &&
        x.id &&
        typeof x.id._serialized === "string" &&
        /@(lid|c\.us)$/.test(x.id._serialized),
    )
    .map((x) => {
      let last = "";
      try {
        last = x.lastMessage
          ? cleanText(msg(x.lastMessage).body, 180)
          : "";
      } catch {}
      return {
        id: x.id._serialized,
        name: cleanText(x.name || x.id.user || x.id._serialized),
        phone: x.id.server === "c.us" && x.id.user ? "+" + x.id.user : "",
        unread: Number(x.unreadCount || 0),
        pinned: Boolean(x.pinned),
        at: Number(x.timestamp || 0),
        last,
      };
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at)
    .slice(0, 300);
}
function snapshot(e) {
  return e
    ? { state: e.state, qr: e.qr, number: e.number, name: e.name }
    : { state: "offline" };
}
const msg = (m) => ({
  id: m?.id?._serialized || "",
  body: cleanText(m?.body || (m?.type ? "[" + m.type + "]" : "")),
  out: Boolean(m?.fromMe),
  at: m?.timestamp || 0,
  ack: m?.ack ?? 0,
});
const mediaCache = new Map();
function cacheMedia(id, media) {
  if (!media?.data || !media.mimetype?.startsWith("image/") || media.data.length >= 3000000)
    return null;
  const item = { mime: media.mimetype, data: media.data };
  if (mediaCache.size >= 200) {
    const oldest = mediaCache.keys().next().value;
    if (oldest) mediaCache.delete(oldest);
  }
  mediaCache.set(id, item);
  return item;
}
async function msgWithMedia(m) {
  const base = msg(m);
  if (!m.hasMedia || (m.type !== "image" && m.type !== "sticker")) return base;
  const cached = mediaCache.get(base.id);
  if (cached) return { ...base, media: cached };
  try {
    const raw = await m.downloadMedia();
    const item = cacheMedia(base.id, raw);
    if (item) return { ...base, media: item };
  } catch {}
  return base;
}
async function run(key, action, data = {}) {
  if (!/^ws_[a-f0-9]{16}$/.test(key)) throw Error("workspace");
  const e = states.get(key);
  if (action === "connect") return connect(key);
  if (action === "status") {
    if (
      !e &&
      (await fs.stat(profile(key)).then(
        () => true,
        () => false,
      ))
    )
      return connect(key);
    return snapshot(e);
  }
  if (action === "disconnect") {
    if (e) {
      const ready = e.state === "ready";
      e.state = "closing";
      if (ready)
        try {
          await e.client.logout();
        } catch {}
      await close(e);
    }
    await fs.rm(profile(key), { recursive: true, force: true, maxRetries: 4 });
    states.delete(key);
    return snapshot();
  }
  if (e?.state !== "ready") throw Error("offline");
  const c = e.client;
  if (action === "contacts") {
    const contacts = await c.getContacts();
    return contacts
      .filter(
        (x) =>
          !x.isGroup &&
          !x.isMe &&
          x.isMyContact &&
          /^\d+@(lid|c\.us)$/.test(x.id._serialized),
      )
      .map((x) => ({
        id: x.id._serialized,
        name: x.name || x.pushname || x.shortName || x.number,
        phone:
          x.id.server === "c.us"
            ? "+" + x.id.user
            : x.number && x.number !== x.id.user
              ? "+" + x.number
              : "",
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  if (action === "chats") {
    if (e.chatsCache && Date.now() - e.chatsCache.at < 8000) {
      return e.chatsCache.data;
    }
    const list = await fetchChatsFast(c);
    e.chatsCache = { at: Date.now(), data: list };
    return list;
  }
  let id = data.chat;
  if (/^\+?\d{8,15}$/.test(id)) {
    const number = await c.getNumberId(id.replace("+", ""));
    if (!number) throw Error("unknown");
    id = number._serialized;
  }
  if (!/^\d+@(c\.us|lid)$/.test(id)) throw Error("invalid");
  if (action === "resolve") {
    let pn = id;
    if (id.endsWith("@lid")) pn = (await c.getContactLidAndPhone([id]))[0]?.pn;
    if (!pn || !/^\d{8,15}(@c\.us)?$/.test(pn)) throw Error("unknown");
    return { id, phone: "+" + pn.split("@")[0] };
  }
  if (action === "send") {
    if (data.expectedNumber && data.expectedNumber !== e.number)
      throw Error("offline");
    const content = data.file
      ? new MessageMedia(data.mime, data.file, data.filename)
      : data.text;
    const result = await c.sendMessage(id, content, {
      sendSeen: false,
      ...(data.file ? { caption: data.text } : {}),
    });
    if (!result || result.ack === -1) throw Error("send");
    const sentMedia =
      data.file && data.mime?.startsWith("image/")
        ? cacheMedia(result.id._serialized, {
            mimetype: data.mime,
            data: data.file,
          })
        : null;
    if (!result.ack && c.getMessageById) {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const receipt = await c.getMessageById(result.id._serialized);
        if (receipt?.ack) {
          const out = msg(receipt);
          return sentMedia ? { ...out, media: sentMedia } : out;
        }
      }
    }
    const out = msg(result);
    return sentMedia ? { ...out, media: sentMedia } : out;
  }
  const chat = await c.getChatById(id);
  if (action === "messages") {
    const list = await chat.fetchMessages({ limit: 100 });
    return Promise.all(list.map(msgWithMedia));
  }
  if (action === "seen") return { ok: await chat.sendSeen() };
  if (action === "pin")
    return { pinned: data.pinned ? await chat.pin() : await chat.unpin() };
  throw Error("invalid");
}
async function shutdown() {
  await Promise.all([...states.values()].map(close));
}
module.exports = { run, connect, shutdown };
