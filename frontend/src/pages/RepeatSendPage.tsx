import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Phone,
  Repeat,
  RotateCcw,
  Send,
  Square,
  User,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../services/api";
import { useToast } from "../components/ui/Toast";
import { Select } from "../components/ui/Select";
import { validateCountryCode, validatePhone } from "../services/validation";
import { Contact } from "../types";

interface Template {
  id: number;
  name: string;
  category: string;
  status: string;
  header_text?: string;
  body_text: string;
  footer_text?: string;
}

interface RepeatLogEntry {
  index: number;
  status: "sent" | "failed";
  error?: string;
  at: string;
}

interface RepeatJob {
  id: number;
  phone: string;
  recipient_name: string;
  message_body: string;
  media_id?: number | null;
  total: number;
  sent: number;
  failed: number;
  delay_seconds: number;
  status: "running" | "completed" | "stopped" | "failed";
  logs: RepeatLogEntry[];
  created_at: string;
  finished_at?: string | null;
  error?: string;
}

const PRESETS = [10, 20, 50, 100, 200];

const DELAY_OPTIONS = [
  { value: "0.5", label: "0.5s (Fastest)" },
  { value: "1", label: "1.0s" },
  { value: "1.5", label: "1.5s (Recommended)" },
  { value: "2", label: "2.0s" },
  { value: "3", label: "3.0s" },
  { value: "5", label: "5.0s (Safe)" },
];

export const RepeatSendPage: React.FC<{ connected: boolean }> = ({
  connected,
}) => {
  const { notify } = useToast();

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [jobs, setJobs] = useState<RepeatJob[]>([]);
  const [activeJob, setActiveJob] = useState<RepeatJob | null>(null);

  const [recipientMode, setRecipientMode] = useState<"manual" | "contact">(
    "manual",
  );
  const [selectedContactId, setSelectedContactId] = useState("");
  const [countryCode, setCountryCode] = useState("+91");
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [ccError, setCcError] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [count, setCount] = useState(50);
  const [delaySeconds, setDelaySeconds] = useState("1.5");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [media, setMedia] = useState<{
    id: number;
    filename: string;
    mime: string;
  } | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadInitial = useCallback(async () => {
    try {
      const [cRes, tRes, jRes] = await Promise.all([
        api.get<{ items: Contact[] }>("/contacts?page_size=200"),
        api.get<Template[]>("/templates"),
        api.get<RepeatJob[]>("/admin/repeat-jobs"),
      ]);
      setContacts(cRes.items || []);
      setTemplates((tRes || []).filter((t) => t.status === "ready"));
      setJobs(jRes || []);
      const running = (jRes || []).find((j) => j.status === "running");
      if (running) setActiveJob(running);
      else if (jRes && jRes.length > 0 && !activeJob) setActiveJob(jRes[0]);
    } catch {
      // ignore initial load errors
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!activeJob || activeJob.status !== "running") return;
    const timer = setInterval(async () => {
      try {
        const updated = await api.get<RepeatJob>(
          `/admin/repeat-jobs/${activeJob.id}`,
        );
        setActiveJob(updated);
        setJobs((prev) =>
          prev.map((j) => (j.id === updated.id ? updated : j)),
        );
        if (updated.status !== "running") {
          notify(
            `Direct Repeat ${updated.status}: ${updated.sent}/${updated.total} sent`,
            updated.failed > 0 ? "info" : "success",
          );
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeJob?.id, activeJob?.status, notify]);

  const contactOptions = useMemo(
    () =>
      contacts.map((c) => ({
        value: String(c.id),
        label: `${c.name ? c.name + " · " : ""}${c.phone}`,
      })),
    [contacts],
  );

  const templateOptions = useMemo(
    () => [
      { value: "", label: "Choose a template (optional)…" },
      ...templates.map((t) => ({
        value: String(t.id),
        label: `${t.name} (${t.category})`,
      })),
    ],
    [templates],
  );

  const handleSelectContact = (val: string) => {
    setSelectedContactId(val);
    const found = contacts.find((c) => String(c.id) === val);
    if (found) {
      const cc = found.country_code || "+91";
      const ccDigits = cc.replace(/\D/g, "");
      let local = (found.raw_phone || found.phone || "").replace(/\D/g, "");
      if (local.startsWith(ccDigits) && local.length > 10) {
        local = local.slice(ccDigits.length);
      }
      setCountryCode(cc);
      setPhone(local);
      setCcError("");
      setPhoneError("");
      setRecipientName(found.name || "");
    }
  };

  const handleSelectTemplate = (val: string) => {
    setSelectedTemplateId(val);
    if (!val) return;
    const tpl = templates.find((t) => String(t.id) === val);
    if (tpl) {
      const parts = [tpl.header_text, tpl.body_text, tpl.footer_text]
        .map((x) => (x || "").trim())
        .filter(Boolean);
      setMessageBody(parts.join("\n\n"));
    }
  };

  const insertToken = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setMessageBody((prev) => prev + token);
      return;
    }
    const start = el.selectionStart ?? messageBody.length;
    const end = el.selectionEnd ?? messageBody.length;
    const next =
      messageBody.slice(0, start) + token + messageBody.slice(end);
    setMessageBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api.post<{
        id: number;
        filename: string;
        mime: string;
      }>("/campaigns/media", form);
      setMedia(res);
      notify(`Attached ${res.filename}`, "success");
    } catch (err: any) {
      notify(err.message || "Failed to upload media.", "error");
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const validateTargetNumber = (rawNum: string, rawCc: string) => {
    const ccRes = validateCountryCode(rawCc);
    if (!ccRes.valid) {
      setCcError(ccRes.error || "Invalid country code.");
      return { valid: false, fullPhone: "" };
    }
    setCcError("");
    const digitsOnly = rawNum.replace(/\D/g, "");
    if (!digitsOnly) {
      setPhoneError("Enter a 10-digit mobile number.");
      return { valid: false, fullPhone: "" };
    }
    if (rawNum.trim().startsWith("+")) {
      setPhoneError("Enter number without country code (use the code box).");
      return { valid: false, fullPhone: "" };
    }
    if (ccRes.value === "+91" && digitsOnly.length !== 10) {
      setPhoneError("Enter an exact 10-digit mobile number (no country code).");
      return { valid: false, fullPhone: "" };
    }
    const pRes = validatePhone(digitsOnly, ccRes.value);
    if (!pRes.valid) {
      setPhoneError(pRes.error || "Enter a valid mobile number.");
      return { valid: false, fullPhone: "" };
    }
    setPhoneError("");
    return { valid: true, fullPhone: pRes.value };
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected) {
      notify("Link WhatsApp first before sending.", "error");
      return;
    }
    const numCheck = validateTargetNumber(phone, countryCode);
    if (!numCheck.valid) {
      notify(phoneError || ccError || "Enter a valid 10-digit mobile number.", "error");
      return;
    }
    if (!messageBody.trim() && !media) {
      notify("Enter a message or attach media.", "error");
      return;
    }
    const safeCount = Math.max(1, Math.min(500, Number(count) || 1));
    setStarting(true);
    try {
      const job = await api.post<RepeatJob>("/admin/repeat-jobs/start", {
        phone: numCheck.fullPhone,
        recipient_name: recipientName.trim(),
        message_body: messageBody.trim(),
        count: safeCount,
        delay_seconds: Number(delaySeconds) || 1.5,
        media_id: media?.id ?? null,
      });
      setActiveJob(job);
      setJobs((prev) => [job, ...prev]);
      notify(`Started sending ${safeCount} messages to ${job.phone}`, "success");
    } catch (err: any) {
      notify(err.message || "Could not start repeat send.", "error");
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    if (!activeJob || activeJob.status !== "running") return;
    setStopping(true);
    try {
      const updated = await api.post<RepeatJob>(
        `/admin/repeat-jobs/${activeJob.id}/stop`,
      );
      setActiveJob(updated);
      notify("Stopping repeat send…", "info");
    } catch (err: any) {
      notify(err.message || "Could not stop job.", "error");
    } finally {
      setStopping(false);
    }
  };

  const handleReuse = (job: RepeatJob) => {
    setRecipientMode("manual");
    const digits = (job.phone || "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) {
      setCountryCode("+91");
      setPhone(digits.slice(2));
    } else {
      setPhone(digits.slice(-10) || job.phone);
    }
    setCcError("");
    setPhoneError("");
    setRecipientName(job.recipient_name || "");
    setMessageBody(job.message_body || "");
    setCount(job.total);
    setDelaySeconds(String(job.delay_seconds || 1.5));
    notify("Loaded settings into composer.", "info");
  };

  const formattedDisplayPhone = useMemo(() => {
    const d = phone.replace(/\D/g, "");
    const cc = countryCode.trim() || "+91";
    return d ? `${cc} ${d}` : `${cc} 9876543210`;
  }, [phone, countryCode]);

  const previewText = useMemo(() => {
    const raw = messageBody.trim() || "Your message preview appears here…";
    return raw
      .replace(/\{\{name\}\}/g, recipientName.trim() || formattedDisplayPhone || "Customer")
      .replace(/\{\{phone\}\}/g, formattedDisplayPhone)
      .replace(/\{\{count\}\}/g, "1")
      .replace(/\{\{index\}\}/g, "1")
      .replace(/\{\{total\}\}/g, String(count || 1));
  }, [messageBody, recipientName, formattedDisplayPhone, count]);

  const progressPct = activeJob
    ? Math.min(
        100,
        Math.round(
          ((activeJob.sent + activeJob.failed) / Math.max(1, activeJob.total)) *
            100,
        ),
      )
    : 0;

  const isRunning = activeJob?.status === "running";
  const initials = (recipientName.trim() || phone.trim() || "WA")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 2)
    .toUpperCase() || "WA";

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">Direct Repeat</h1>
            <span className="pill bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
              Super Admin
            </span>
          </div>
          <p className="muted text-sm mt-1">
            Send multiple customized WhatsApp messages (e.g., 20, 50, 100+) to a
            single recipient with live progress and stop control.
          </p>
        </div>
      </div>

      {!connected && (
        <div className="card border-amber-500/30 bg-amber-500/5 p-4 flex items-center justify-between gap-3">
          <div className="text-sm">
            <b className="text-amber-700 dark:text-amber-300">
              WhatsApp is not connected.
            </b>{" "}
            <span className="muted">
              Link your WhatsApp session first to start sending repeat messages.
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Composer */}
        <form
          onSubmit={handleStart}
          className="card p-6 lg:col-span-7 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                <Repeat className={`w-5 h-5 ${isRunning ? "animate-spin" : ""}`} />
              </div>
              <div>
                <h2 className="font-semibold text-base">Single-Target Composer</h2>
                <p className="text-xs muted">
                  Configure recipient, repeat count, and message content
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-xl p-1 bg-[var(--soft)] border border-[var(--line)]">
              <button
                type="button"
                onClick={() => setRecipientMode("manual")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                  recipientMode === "manual"
                    ? "bg-[var(--card)] shadow-sm text-[var(--ink)]"
                    : "muted hover:text-[var(--ink)]"
                }`}
              >
                Enter Number
              </button>
              <button
                type="button"
                onClick={() => setRecipientMode("contact")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 ${
                  recipientMode === "contact"
                    ? "bg-[var(--card)] shadow-sm text-[var(--ink)]"
                    : "muted hover:text-[var(--ink)]"
                }`}
              >
                Saved Contacts
              </button>
            </div>
          </div>

          {recipientMode === "contact" && (
            <div>
              <label className="hk-label">Pick from Saved Contacts</label>
              <Select
                value={selectedContactId}
                onChange={handleSelectContact}
                options={contactOptions}
                placeholder="Select a saved contact…"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="hk-label flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 muted" />
                Target Mobile Number (10 digits) *
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  type="text"
                  className={`hk-input w-20 text-center shrink-0 ${
                    ccError ? "!border-rose-500" : ""
                  }`}
                  value={countryCode}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCountryCode(val);
                    if (phone) validateTargetNumber(phone, val);
                    else {
                      const r = validateCountryCode(val);
                      setCcError(r.valid ? "" : r.error || "Invalid code");
                    }
                  }}
                  placeholder="+91"
                  maxLength={5}
                  disabled={isRunning}
                  aria-label="Country code"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  className={`hk-input flex-1 ${
                    phoneError ? "!border-rose-500" : ""
                  }`}
                  value={phone}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
                    setPhone(digits);
                    if (digits.length > 0) {
                      validateTargetNumber(digits, countryCode);
                    } else {
                      setPhoneError("");
                    }
                  }}
                  onBlur={() => {
                    if (phone) validateTargetNumber(phone, countryCode);
                  }}
                  placeholder="9876543210"
                  disabled={isRunning}
                  required
                />
              </div>
              {(ccError || phoneError) ? (
                <p className="text-xs text-rose-600 mt-1.5">
                  {ccError || phoneError}
                </p>
              ) : (
                <p className="text-xs muted mt-1.5">
                  Enter 10-digit mobile number without country code ({phone.replace(/\D/g, "").length}/10)
                </p>
              )}
            </div>
            <div>
              <label className="hk-label flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 muted" />
                Recipient Name (Optional)
              </label>
              <input
                type="text"
                className="hk-input"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="e.g. Roshan"
                disabled={isRunning}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="hk-label">Repeat Count (1 – 500) *</label>
              <input
                type="number"
                className="hk-input"
                min={1}
                max={500}
                value={count}
                onChange={(e) =>
                  setCount(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                }
                disabled={isRunning}
                required
              />
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setCount(n)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all duration-150 active:scale-95 ${
                      count === n
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                        : "bg-[var(--soft)] border-[var(--line)] hover:border-emerald-500/50 hover:text-emerald-700 dark:hover:text-emerald-300"
                    }`}
                  >
                    {n}x
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="hk-label flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 muted" />
                Delay Between Messages
              </label>
              <Select
                value={delaySeconds}
                onChange={setDelaySeconds}
                options={DELAY_OPTIONS}
                disabled={isRunning}
              />
              <p className="text-xs muted mt-2.5">
                Estimated total time: ~{Math.round(count * Number(delaySeconds))}s
              </p>
            </div>
          </div>

          <div>
            <label className="hk-label">Load Ready Template (Optional)</label>
            <Select
              value={selectedTemplateId}
              onChange={handleSelectTemplate}
              options={templateOptions}
              disabled={isRunning}
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="hk-label !mb-0">Message Content *</label>
              <div className="flex flex-wrap gap-1.5">
                {["{{name}}", "{{phone}}", "{{count}}", "{{total}}"].map(
                  (tok) => (
                    <button
                      key={tok}
                      type="button"
                      disabled={isRunning}
                      onClick={() => insertToken(tok)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 hover:bg-emerald-500/20 transition-all duration-150 active:scale-95"
                    >
                      {tok}
                    </button>
                  ),
                )}
              </div>
            </div>
            <textarea
              ref={textareaRef}
              rows={5}
              className="hk-input min-h-[120px] resize-y"
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder="Write your message… Use {{count}} of {{total}} to number each message automatically."
              disabled={isRunning}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--line)]">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,video/mp4,application/pdf"
                className="hidden"
                onChange={handleMediaUpload}
              />
              <button
                type="button"
                className="hk-btn-secondary inline-flex items-center gap-2 text-xs transition-all duration-150 active:scale-95"
                disabled={uploadingMedia || isRunning}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingMedia ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5" />
                )}
                Attach Image / Video / PDF
              </button>
              {media && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs bg-[var(--soft)] border border-[var(--line)]">
                  {media.mime.startsWith("image/") ? (
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  <span className="max-w-[140px] truncate">{media.filename}</span>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setMedia(null)}
                    className="muted hover:text-[var(--ink)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                disabled={stopping}
                className="hk-btn-danger inline-flex items-center gap-2 transition-all duration-150 active:scale-95"
              >
                {stopping ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Square className="w-4 h-4" />
                )}
                Stop Sending
              </button>
            ) : (
              <button
                type="submit"
                disabled={starting || !connected}
                className="hk-btn-primary inline-flex items-center gap-2 transition-all duration-150 active:scale-95"
              >
                {starting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Send {count} {count === 1 ? "Message" : "Messages"}
              </button>
            )}
          </div>
        </form>

        {/* Right: Mobile Preview & Live Progress */}
        <div className="lg:col-span-5 space-y-6">
          <div className="card p-5 space-y-3">
            <div className="hk-label text-center">Live message preview (#1)</div>
            <div className="phoneMock mx-auto">
              <div className="phoneStatus">
                <span>WhatsApp Live</span>
                <span>▮▮▮ ▰ 100%</span>
              </div>
              <div className="phoneHead row">
                <span>{initials}</span>
                <div className="truncate">
                  <b>
                    {recipientName.trim() || phone.trim() || "Target Recipient"}
                  </b>
                  <small>{phone.trim() || "Single Recipient · 1 of " + count}</small>
                </div>
              </div>
              <div className="wall screen">
                <div className="preview wall">
                  <div className="bubble">
                    {media && <b>📎 {media.filename}</b>}
                    <p>{previewText}</p>
                    <small>
                      Message 1 of {count} · ✓✓
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {activeJob && (
            <div className="card p-5 space-y-4 transition-all duration-300">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-sm flex items-center gap-2 truncate">
                    {isRunning && (
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                    )}
                    <span className="truncate">
                      Live Run · {activeJob.recipient_name || activeJob.phone}
                    </span>
                  </h3>
                  <p className="text-xs muted">{activeJob.phone}</p>
                </div>
                <span
                  className={`pill text-xs capitalize shrink-0 ${
                    activeJob.status === "running"
                      ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
                      : activeJob.status === "completed"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
                        : "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20"
                  }`}
                >
                  {activeJob.status}
                </span>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="muted">
                    Progress ({activeJob.sent + activeJob.failed} /{" "}
                    {activeJob.total})
                  </span>
                  <span className="font-semibold">{progressPct}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--soft)] overflow-hidden">
                  <div
                    className={`h-full bg-emerald-600 transition-all duration-500 ease-out ${
                      isRunning ? "animate-pulse" : ""
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-2.5 rounded-xl bg-[var(--soft)] border border-[var(--line)]">
                  <p className="text-lg font-bold text-emerald-600">
                    {activeJob.sent}
                  </p>
                  <p className="text-[11px] muted">Sent</p>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--soft)] border border-[var(--line)]">
                  <p className="text-lg font-bold text-rose-600">
                    {activeJob.failed}
                  </p>
                  <p className="text-[11px] muted">Failed</p>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--soft)] border border-[var(--line)]">
                  <p className="text-lg font-bold">
                    {Math.max(
                      0,
                      activeJob.total - activeJob.sent - activeJob.failed,
                    )}
                  </p>
                  <p className="text-[11px] muted">Remaining</p>
                </div>
              </div>

              {activeJob.logs && activeJob.logs.length > 0 && (
                <div className="max-h-44 overflow-y-auto divide-y divide-[var(--line)] border border-[var(--line)] rounded-xl">
                  {[...activeJob.logs].reverse().map((l) => (
                    <div
                      key={l.index}
                      className="px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors hover:bg-[var(--soft)]/50"
                    >
                      <span className="flex items-center gap-1.5 font-medium">
                        {l.status === "sent" ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        )}
                        <span>Message #{l.index}</span>
                      </span>
                      <span className="muted truncate max-w-[160px]">
                        {l.status === "sent" ? "Delivered" : l.error || "Failed"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Recent Runs History */}
      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between">
          <h3 className="font-semibold text-sm">Recent Direct Repeat Runs</h3>
          <span className="text-xs muted">{jobs.length} runs</span>
        </div>
        {jobs.length === 0 ? (
          <div className="p-8 text-center text-sm muted">
            No repeat-send runs yet. Enter a phone number and count above to start.
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {jobs.map((j) => (
              <div
                key={j.id}
                onClick={() => setActiveJob(j)}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--soft)]/60 cursor-pointer transition-colors duration-150"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {j.recipient_name ? `${j.recipient_name} · ` : ""}
                    {j.phone}
                  </p>
                  <p className="text-xs muted truncate max-w-md">
                    {j.message_body || "(Media attachment)"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-medium">
                    {j.sent}/{j.total} sent
                  </span>
                  <span className="pill text-xs capitalize">{j.status}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleReuse(j);
                    }}
                    className="hk-btn-secondary text-xs py-1.5 px-3 inline-flex items-center gap-1.5 transition-all duration-150 active:scale-95"
                    title="Load into composer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reuse
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
