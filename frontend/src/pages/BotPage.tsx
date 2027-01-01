import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Clock,
  Download,
  FileText,
  HelpCircle,
  Loader2,
  Maximize2,
  MessageSquare,
  Minus,
  Paperclip,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Undo2,
  UserCheck,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { useToast } from "../components/ui/Toast";
import { Select } from "../components/ui/Select";
import { Modal } from "../components/ui/Modal";

type BlockType = "message" | "question" | "delay" | "handoff";

interface FlowOption {
  id: string;
  label: string;
  keywords: string[];
  next_node_id: string;
}

interface FlowNode {
  id: string;
  type: BlockType;
  question_type?: "text" | "buttons";
  title: string;
  text: string;
  variable: string;
  delay_seconds: number;
  media_id?: number | null;
  media_filename?: string;
  default_next_id: string;
  options: FlowOption[];
  x: number;
  y: number;
}

interface BotFlow {
  id: number;
  name: string;
  active: boolean;
  trigger_type: "keywords" | "any";
  keywords: string[];
  nodes: FlowNode[];
  updated_at?: string;
}

interface BotLog {
  id: number;
  phone: string;
  recipient_name: string;
  incoming_text: string;
  reply_text: string;
  flow_name: string;
  node_title: string;
  at: string;
}

const BLOCK_META: Record<
  BlockType,
  { label: string; color: string; bg: string; border: string; icon: typeof MessageSquare }
> = {
  message: {
    label: "SEND MESSAGE",
    color: "text-emerald-700 dark:text-emerald-300",
    bg: "bg-emerald-500/10",
    border: "border-emerald-500/30",
    icon: MessageSquare,
  },
  question: {
    label: "ASK QUESTION",
    color: "text-sky-700 dark:text-sky-300",
    bg: "bg-sky-500/10",
    border: "border-sky-500/30",
    icon: HelpCircle,
  },
  delay: {
    label: "WAIT DELAY",
    color: "text-amber-700 dark:text-amber-300",
    bg: "bg-amber-500/10",
    border: "border-amber-500/30",
    icon: Clock,
  },
  handoff: {
    label: "HUMAN HANDOFF",
    color: "text-rose-700 dark:text-rose-300",
    bg: "bg-rose-500/10",
    border: "border-rose-500/30",
    icon: UserCheck,
  },
};

export const BotPage: React.FC = () => {
  const { notify } = useToast();
  const [flows, setFlows] = useState<BotFlow[]>([]);
  const [logs, setLogs] = useState<BotLog[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState<number | null>(null);
  const [draft, setDraft] = useState<BotFlow | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [tab, setTab] = useState<"builder" | "logs">("builder");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [keywordsInput, setKeywordsInput] = useState("");
  const [zoom, setZoom] = useState(1);
  const [history, setHistory] = useState<FlowNode[][]>([]);
  const [redoStack, setRedoStack] = useState<FlowNode[][]>([]);

  // Simulator state
  const [simOpen, setSimOpen] = useState(false);
  const [simInput, setSimInput] = useState("");
  const [simBusy, setSimBusy] = useState(false);
  const [simNodeId, setSimNodeId] = useState("");
  const [simVars, setSimVars] = useState<Record<string, string>>({});
  const [simMessages, setSimMessages] = useState<
    { out: boolean; text: string; title?: string }[]
  >([]);

  // New flow modal
  const [newFlowOpen, setNewFlowOpen] = useState(false);
  const [newFlowName, setNewFlowName] = useState("");

  // Dragging state
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fRes, lRes] = await Promise.all([
        api.get<BotFlow[]>("/bot/flows"),
        api.get<BotLog[]>("/bot/logs"),
      ]);
      setFlows(fRes || []);
      setLogs(lRes || []);
      if (fRes && fRes.length > 0) {
        const target =
          fRes.find((f) => f.id === selectedFlowId) || fRes[0];
        setSelectedFlowId(target.id);
        setDraft(structuredClone(target));
        setKeywordsInput((target.keywords || []).join(", "));
        setSelectedNodeId(target.nodes?.[0]?.id || "");
      }
    } catch (e: any) {
      notify(e.message || "Failed to load bot flows.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectFlow = (idStr: string) => {
    const id = Number(idStr);
    const f = flows.find((x) => x.id === id);
    if (!f) return;
    setSelectedFlowId(id);
    setDraft(structuredClone(f));
    setKeywordsInput((f.keywords || []).join(", "));
    setSelectedNodeId(f.nodes?.[0]?.id || "");
  };

  const selectedNode = useMemo(
    () => draft?.nodes.find((n) => n.id === selectedNodeId) || null,
    [draft, selectedNodeId],
  );

  const updateNode = (nodeId: string, patch: Partial<FlowNode>, recordUndo = false) => {
    setDraft((prev) => {
      if (!prev) return prev;
      if (recordUndo) {
        setHistory((h) => [...h.slice(-24), structuredClone(prev.nodes)]);
        setRedoStack([]);
      }
      return {
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId ? { ...n, ...patch } : n,
        ),
      };
    });
  };

  const handleUndo = useCallback(() => {
    if (!draft || history.length === 0) return;
    const prevNodes = history[history.length - 1];
    setRedoStack((r) => [...r, structuredClone(draft.nodes)]);
    setHistory((h) => h.slice(0, -1));
    setDraft({ ...draft, nodes: prevNodes });
  }, [draft, history]);

  const handleRedo = useCallback(() => {
    if (!draft || redoStack.length === 0) return;
    const nextNodes = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, structuredClone(draft.nodes)]);
    setRedoStack((r) => r.slice(0, -1));
    setDraft({ ...draft, nodes: nextNodes });
  }, [draft, redoStack]);

  const exportFlowJson = () => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${draft.name.replace(/[^a-z0-9_-]+/gi, "_")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const exportFlowCsv = () => {
    if (!draft) return;
    const rows = [
      ["Block ID", "Type", "Title", "Message Text", "Variable", "Options"],
      ...draft.nodes.map((n) => [
        n.id,
        n.type,
        n.title,
        n.text.replace(/\n/g, " "),
        n.variable || "",
        (n.options || []).map((o) => `${o.label} -> ${o.next_node_id}`).join(" | "),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${draft.name.replace(/[^a-z0-9_-]+/gi, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const addBlock = (type: BlockType) => {
    if (!draft) return;
    const id = "n_" + Date.now().toString(36);
    const count = draft.nodes.length;
    const titles: Record<BlockType, string> = {
      message: "Auto-Reply Message",
      question: "Ask Customer Question",
      delay: "Wait Before Reply",
      handoff: "Transfer to Live Agent",
    };
    const defaults: Record<BlockType, string> = {
      message: "Thank you for contacting us! Here is the information you requested.",
      question: "Please share your requirement or choose an option:",
      delay: "",
      handoff: "Connecting you to a team member now. Please hold on!",
    };
    const newNode: FlowNode = {
      id,
      type,
      title: titles[type],
      text: defaults[type],
      variable: type === "question" ? "customer_reply" : "",
      delay_seconds: type === "delay" ? 2 : 0,
      media_id: null,
      media_filename: "",
      default_next_id: "",
      options: [],
      x: 60 + (count % 3) * 240,
      y: 60 + Math.floor(count / 3) * 210,
    };
    setHistory((h) => [...h.slice(-24), structuredClone(draft.nodes)]);
    setRedoStack([]);
    setDraft({ ...draft, nodes: [...draft.nodes, newNode] });
    setSelectedNodeId(id);
  };

  const removeNode = (nodeId: string) => {
    if (!draft || draft.nodes.length <= 1) {
      notify("A flow must have at least one block.", "warning");
      return;
    }
    setHistory((h) => [...h.slice(-24), structuredClone(draft.nodes)]);
    setRedoStack([]);
    const nextNodes = draft.nodes
      .filter((n) => n.id !== nodeId)
      .map((n) => ({
        ...n,
        default_next_id: n.default_next_id === nodeId ? "" : n.default_next_id,
        options: (n.options || []).map((o) => ({
          ...o,
          next_node_id: o.next_node_id === nodeId ? "" : o.next_node_id,
        })),
      }));
    setDraft({ ...draft, nodes: nextNodes });
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(nextNodes[0]?.id || "");
    }
  };

  const handleSaveFlow = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const kws = keywordsInput
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      const saved = await api.put<BotFlow>(`/bot/flows/${draft.id}`, {
        name: draft.name,
        active: draft.active,
        trigger_type: draft.trigger_type,
        keywords: kws,
        nodes: draft.nodes,
      });
      setFlows((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      setDraft(structuredClone(saved));
      notify("Bot flow saved and active!", "success");
    } catch (e: any) {
      notify(e.message || "Could not save flow.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFlowName.trim()) return;
    try {
      const created = await api.post<BotFlow>("/bot/flows", {
        name: newFlowName.trim(),
        active: true,
        trigger_type: "keywords",
        keywords: ["hi", "hello", "menu", "inquiry"],
        nodes: [],
      });
      setFlows((prev) => [...prev, created]);
      setSelectedFlowId(created.id);
      setDraft(structuredClone(created));
      setKeywordsInput((created.keywords || []).join(", "));
      setSelectedNodeId(created.nodes?.[0]?.id || "");
      setNewFlowName("");
      setNewFlowOpen(false);
      notify(`Created '${created.name}'`, "success");
    } catch (err: any) {
      notify(err.message || "Could not create flow.", "error");
    }
  };

  const handleDeleteFlow = async () => {
    if (!draft || flows.length <= 1) {
      notify("Keep at least one bot flow.", "warning");
      return;
    }
    try {
      await api.del(`/bot/flows/${draft.id}`);
      const remaining = flows.filter((f) => f.id !== draft.id);
      setFlows(remaining);
      const next = remaining[0];
      setSelectedFlowId(next.id);
      setDraft(structuredClone(next));
      setKeywordsInput((next.keywords || []).join(", "));
      setSelectedNodeId(next.nodes?.[0]?.id || "");
      notify("Flow deleted.", "info");
    } catch (err: any) {
      notify(err.message || "Could not delete flow.", "error");
    }
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedNode) return;
    setUploadingMedia(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await api.post<{ id: number; filename: string; mime: string }>(
        "/campaigns/media",
        form,
      );
      updateNode(selectedNode.id, {
        media_id: res.id,
        media_filename: res.filename,
      });
      notify(`Attached ${res.filename}`, "success");
    } catch (err: any) {
      notify(err.message || "Failed to upload media.", "error");
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const openSimulator = async () => {
    if (!draft) return;
    await handleSaveFlow();
    setSimMessages([]);
    setSimNodeId("");
    setSimVars({});
    setSimInput("hi");
    setSimOpen(true);
  };

  const sendSimMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draft || !simInput.trim() || simBusy) return;
    const msg = simInput.trim();
    setSimInput("");
    setSimMessages((prev) => [...prev, { out: true, text: msg }]);
    setSimBusy(true);
    try {
      const res = await api.post<{
        replies: { text: string; title: string }[];
        next_node_id: string;
        variables: Record<string, string>;
        handoff: boolean;
      }>(`/bot/flows/${draft.id}/simulate`, {
        message: msg,
        current_node_id: simNodeId,
        variables: simVars,
      });
      setSimNodeId(res.next_node_id || "");
      setSimVars(res.variables || {});
      if (res.replies.length === 0) {
        setSimMessages((prev) => [
          ...prev,
          {
            out: false,
            text: "(No matching keyword or branch for this input.)",
          },
        ]);
      } else {
        setSimMessages((prev) => [
          ...prev,
          ...res.replies.map((r) => ({
            out: false,
            text: r.text,
            title: r.title,
          })),
        ]);
      }
    } catch (err: any) {
      notify(err.message || "Simulation failed.", "error");
    } finally {
      setSimBusy(false);
    }
  };

  // Canvas drag handlers
  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    updateNode(d.id, {
      x: Math.max(12, Math.round(d.origX + dx)),
      y: Math.max(12, Math.round(d.origY + dy)),
    });
  };
  const handleCanvasMouseUp = () => {
    dragRef.current = null;
  };

  const flowOptions = useMemo(
    () =>
      flows.map((f) => ({
        value: String(f.id),
        label: `${f.active ? "● " : "○ "}${f.name}`,
      })),
    [flows],
  );

  const nodeSelectOptions = useMemo(
    () => [
      { value: "", label: "— End / Wait —" },
      ...(draft?.nodes || []).map((n) => ({
        value: n.id,
        label: `${n.title} (${n.type})`,
      })),
    ],
    [draft?.nodes],
  );

  // Compute SVG connector edges
  const edges = useMemo(() => {
    if (!draft) return [];
    const byId = new Map(draft.nodes.map((n) => [n.id, n]));
    const list: {
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      label: string;
    }[] = [];
    for (const n of draft.nodes) {
      const sx = (n.x || 0) + 115;
      const sy = (n.y || 0) + 120;
      for (const opt of n.options || []) {
        const target = byId.get(opt.next_node_id);
        if (target) {
          list.push({
            key: `${n.id}-${opt.id}-${target.id}`,
            x1: sx,
            y1: sy,
            x2: (target.x || 0) + 115,
            y2: (target.y || 0) + 4,
            label: opt.label,
          });
        }
      }
      if (n.default_next_id) {
        const target = byId.get(n.default_next_id);
        if (target) {
          list.push({
            key: `${n.id}-def-${target.id}`,
            x1: sx,
            y1: sy,
            x2: (target.x || 0) + 115,
            y2: (target.y || 0) + 4,
            label: "next",
          });
        }
      }
    }
    return list;
  }, [draft]);

  if (loading) {
    return (
      <div className="min-h-[300px] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">Bot Flow Builder</h1>
            <span className="pill bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
              Auto-Reply
            </span>
          </div>
          <p className="muted text-sm mt-1">
            Design multi-step auto-response workflows, conversational Q&amp;A
            forms, and custom inquiry replies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openSimulator}
            disabled={!draft}
            className="hk-btn-secondary inline-flex items-center gap-2"
          >
            <Play className="w-4 h-4 text-emerald-600" />
            Simulate Flow
          </button>
          <button
            type="button"
            onClick={() => setNewFlowOpen(true)}
            className="hk-btn-primary inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Create New Flow
          </button>
        </div>
      </div>

      {/* Active Flow Bar */}
      {draft && (
        <div className="card p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-[220px] max-w-xs flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider muted mb-1">
                Active Flow Builder
              </div>
              <Select
                value={String(draft.id)}
                onChange={selectFlow}
                options={flowOptions}
              />
            </div>
            <div className="min-w-[200px] flex-1 max-w-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider muted mb-1">
                Flow Name
              </div>
              <input
                className="hk-input"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[var(--soft)] border border-[var(--line)] cursor-pointer select-none">
              <span className="text-xs font-semibold">
                {draft.active ? "Active" : "Paused"}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.active}
                onClick={() => setDraft({ ...draft, active: !draft.active })}
                className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                  draft.active ? "bg-emerald-600" : "bg-slate-400"
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                    draft.active ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </label>

            <button
              type="button"
              onClick={handleSaveFlow}
              disabled={saving}
              className="hk-btn-primary inline-flex items-center gap-2"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save Flow
            </button>

            <button
              type="button"
              onClick={handleDeleteFlow}
              className="hk-btn-secondary !text-rose-600 hover:!bg-rose-50 dark:hover:!bg-rose-950/40"
              title="Delete Flow"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-[var(--line)] pb-2">
        <button
          type="button"
          onClick={() => setTab("builder")}
          className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
            tab === "builder"
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "muted hover:text-[var(--ink)]"
          }`}
        >
          Workflow Builder
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("logs");
            api.get<BotLog[]>("/bot/logs").then(setLogs).catch(() => {});
          }}
          className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
            tab === "logs"
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "muted hover:text-[var(--ink)]"
          }`}
        >
          Auto-Reply Logs ({logs.length})
        </button>
      </div>

      {tab === "logs" ? (
        <div className="card overflow-hidden">
          {logs.length === 0 ? (
            <div className="p-8 text-center muted text-sm">
              No auto-replies sent yet. Activate a flow and reply to a customer
              inquiry on WhatsApp!
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="p-4 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <span>{l.recipient_name || l.phone}</span>
                      <span className="font-mono text-xs muted">{l.phone}</span>
                      <span className="pill text-[11px]">{l.flow_name}</span>
                    </div>
                    <p className="text-xs muted">
                      <b>Customer:</b> {l.incoming_text}
                    </p>
                    <p className="text-xs">
                      <b>Bot Reply ({l.node_title}):</b> {l.reply_text}
                    </p>
                  </div>
                  <span className="text-xs muted shrink-0">
                    {new Date(l.at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        draft && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Sidebar: Trigger & Flow Blocks */}
            <div className="card p-4 lg:col-span-3 space-y-5">
              <div className="space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider muted">
                  Trigger Config
                </div>
                <div>
                  <label className="hk-label">Trigger Type</label>
                  <Select
                    value={draft.trigger_type}
                    onChange={(val) =>
                      setDraft({
                        ...draft,
                        trigger_type: val as "keywords" | "any",
                      })
                    }
                    options={[
                      { value: "keywords", label: "Keywords Match" },
                      { value: "any", label: "Any Incoming Message" },
                    ]}
                  />
                </div>
                {draft.trigger_type === "keywords" && (
                  <div>
                    <label className="hk-label">Keywords list</label>
                    <input
                      className="hk-input text-xs"
                      value={keywordsInput}
                      onChange={(e) => setKeywordsInput(e.target.value)}
                      placeholder="hi, hello, price, inquiry, menu"
                    />
                    <p className="text-[11px] muted mt-1">
                      Comma-separated trigger words
                    </p>
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--line)] pt-4 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider muted mb-2">
                  Flow Blocks (Click to Add)
                </div>
                {(["message", "question", "delay", "handoff"] as BlockType[]).map(
                  (t) => {
                    const meta = BLOCK_META[t];
                    const Icon = meta.icon;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => addBlock(t)}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--soft)]/60 hover:border-emerald-500/50 transition-all duration-150 active:scale-[0.98] text-left"
                      >
                        <span className="flex items-center gap-2.5 text-sm font-medium">
                          <span
                            className={`w-7 h-7 rounded-lg ${meta.bg} ${meta.color} flex items-center justify-center`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          {t === "message"
                            ? "Send Message"
                            : t === "question"
                              ? "Ask Question"
                              : t === "delay"
                                ? "Wait Delay"
                                : "Human Handoff"}
                        </span>
                        <Plus className="w-4 h-4 muted" />
                      </button>
                    );
                  },
                )}
              </div>
              <div className="border-t border-[var(--line)] pt-4 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider muted mb-1">
                  Actions
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={history.length === 0}
                    onClick={handleUndo}
                    className="hk-btn-secondary text-xs justify-center"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    Undo
                  </button>
                  <button
                    type="button"
                    disabled={redoStack.length === 0}
                    onClick={handleRedo}
                    className="hk-btn-secondary text-xs justify-center"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                    Redo
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="hk-btn-secondary text-xs w-full justify-center"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Fit to View ({Math.round(zoom * 100)}%)
                </button>
              </div>

              <div className="border-t border-[var(--line)] pt-4 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider muted mb-1">
                  Export Flow
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={exportFlowJson}
                    className="hk-btn-secondary text-xs justify-center"
                  >
                    <Download className="w-3.5 h-3.5 text-rose-500" />
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={exportFlowCsv}
                    className="hk-btn-secondary text-xs justify-center"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    Excel
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleSaveFlow}
                  disabled={saving}
                  className="hk-btn-primary w-full justify-center mt-2"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Save Builder Flow
                </button>
              </div>
            </div>

            {/* Center Interactive Canvas */}
            <div className="card lg:col-span-5 relative overflow-hidden flex flex-col min-h-[560px] max-h-[700px]">
              <div
                className="flex-1 relative overflow-auto"
                style={{
                  backgroundImage:
                    "radial-gradient(rgba(148, 163, 184, 0.28) 1px, transparent 1px)",
                  backgroundSize: "18px 18px",
                }}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={handleCanvasMouseUp}
              >
                <div
                  className="relative w-[820px] h-[680px] origin-top-left transition-transform duration-150"
                  style={{ transform: `scale(${zoom})` }}
                >
                <svg className="absolute inset-0 w-full h-full pointer-events-none">
                  {edges.map((ed) => {
                    const midY = (ed.y1 + ed.y2) / 2;
                    return (
                      <g key={ed.key}>
                        <path
                          d={`M ${ed.x1} ${ed.y1} C ${ed.x1} ${midY}, ${ed.x2} ${midY}, ${ed.x2} ${ed.y2}`}
                          fill="none"
                          stroke="#10b981"
                          strokeWidth="1.8"
                          strokeDasharray="4 3"
                          opacity="0.7"
                        />
                        <circle cx={ed.x2} cy={ed.y2} r="3.5" fill="#10b981" />
                      </g>
                    );
                  })}
                </svg>

                {draft.nodes.map((node, idx) => {
                  const meta = BLOCK_META[node.type] || BLOCK_META.message;
                  const Icon = meta.icon;
                  const active = node.id === selectedNodeId;
                  return (
                    <div
                      key={node.id}
                      onMouseDown={(e) => {
                        setSelectedNodeId(node.id);
                        dragRef.current = {
                          id: node.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: node.x || 0,
                          origY: node.y || 0,
                        };
                      }}
                      style={{ left: node.x || 0, top: node.y || 0 }}
                      className={`absolute w-[230px] rounded-xl bg-[var(--card)] border-2 shadow-sm cursor-grab active:cursor-grabbing transition-shadow select-none p-3 space-y-1.5 ${
                        active
                          ? "border-emerald-600 shadow-md ring-2 ring-emerald-500/20"
                          : `${meta.border} hover:shadow`
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide ${meta.color}`}
                        >
                          <Icon className="w-3 h-3" />
                          {idx === 0 ? "START · " : ""}
                          {meta.label}
                        </span>
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeNode(node.id);
                          }}
                          className="muted hover:text-rose-500 p-0.5"
                          title="Delete block"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="font-semibold text-xs truncate">
                        {node.title}
                      </div>
                      <p className="text-[11px] muted line-clamp-2">
                        {node.type === "delay"
                          ? `Wait ${node.delay_seconds || 1}s`
                          : node.text || "(No text)"}
                      </p>
                      {node.options && node.options.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {node.options.map((o) => (
                            <span
                              key={o.id}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-sky-500/10 text-sky-700 dark:text-sky-300 truncate max-w-full"
                            >
                              {o.label}
                            </span>
                          ))}
                        </div>
                      )}
                      {node.type === "question" && node.variable && (
                        <div className="pt-0.5">
                          <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--soft)] muted border border-[var(--line)]">
                            {"${" + node.variable + "}"}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              </div>

              {/* Canvas Bottom Bar: Zoom & Block/Connection Count */}
              <div className="px-3 py-2 border-t border-[var(--line)] bg-[var(--card)]/90 flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}
                    className="p-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--soft)]"
                    title="Zoom in"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}
                    className="p-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--soft)]"
                    title="Zoom out"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <span className="muted font-medium">
                  {draft.nodes.length} blocks · {edges.length} connections
                </span>
              </div>
            </div>

            {/* Right Inspector Panel */}
            <div className="card p-4 lg:col-span-4 space-y-4">
              {selectedNode ? (
                <>
                  <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider muted">
                        {BLOCK_META[selectedNode.type]?.label || "BLOCK"}
                      </div>
                      <h3 className="font-semibold text-sm">
                        Customize Block
                      </h3>
                    </div>
                  </div>

                  <div>
                    <label className="hk-label">Block Title</label>
                    <input
                      className="hk-input"
                      value={selectedNode.title}
                      onChange={(e) =>
                        updateNode(selectedNode.id, { title: e.target.value })
                      }
                    />
                  </div>

                  {selectedNode.type === "delay" ? (
                    <div>
                      <label className="hk-label">Wait Delay (seconds)</label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        className="hk-input"
                        value={selectedNode.delay_seconds || 1}
                        onChange={(e) =>
                          updateNode(selectedNode.id, {
                            delay_seconds: Math.max(
                              1,
                              Math.min(10, Number(e.target.value) || 1),
                            ),
                          })
                        }
                      />
                    </div>
                  ) : (
                    <>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="hk-label !mb-0">
                            Reply / Question Text
                          </label>
                          <div className="flex gap-1">
                            {["{{name}}", "{{phone}}"].map((tok) => (
                              <button
                                key={tok}
                                type="button"
                                onClick={() =>
                                  updateNode(selectedNode.id, {
                                    text: (selectedNode.text || "") + tok,
                                  })
                                }
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              >
                                {tok}
                              </button>
                            ))}
                          </div>
                        </div>
                        <textarea
                          rows={5}
                          className="hk-input resize-y text-xs"
                          value={selectedNode.text}
                          onChange={(e) =>
                            updateNode(selectedNode.id, { text: e.target.value })
                          }
                          placeholder="Write your auto-reply message…"
                        />
                      </div>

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
                          disabled={uploadingMedia}
                          onClick={() => fileInputRef.current?.click()}
                          className="hk-btn-secondary text-xs inline-flex items-center gap-1.5"
                        >
                          {uploadingMedia ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Paperclip className="w-3.5 h-3.5" />
                          )}
                          Attach Image / PDF
                        </button>
                        {selectedNode.media_filename && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs bg-[var(--soft)] border border-[var(--line)] max-w-full">
                            <FileText className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span className="truncate max-w-[130px]">
                              {selectedNode.media_filename}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateNode(selectedNode.id, {
                                  media_id: null,
                                  media_filename: "",
                                })
                              }
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                      </div>
                    </>
                  )}

                  {selectedNode.type === "question" && (
                    <>
                      <div>
                        <label className="hk-label">Question Type</label>
                        <Select
                          value={selectedNode.question_type || "buttons"}
                          onChange={(val) =>
                            updateNode(selectedNode.id, {
                              question_type: val as "text" | "buttons",
                            })
                          }
                          options={[
                            { value: "buttons", label: "WhatsApp Quick Reply Buttons" },
                            { value: "text", label: "Outbound Text Question" },
                          ]}
                        />
                      </div>

                      <div>
                        <label className="hk-label">
                          Store Answer in Variable
                        </label>
                        <input
                          className="hk-input font-mono text-xs"
                          value={selectedNode.variable || ""}
                          onChange={(e) =>
                            updateNode(selectedNode.id, {
                              variable: e.target.value,
                            })
                          }
                          placeholder="e.g. inquiry_details"
                        />
                      </div>

                      <div className="space-y-2 border-t border-[var(--line)] pt-3">
                        <div className="flex items-center justify-between">
                          <label className="hk-label !mb-0">
                            Reply Options / Branches
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const nextOpt: FlowOption = {
                                id: "opt_" + Date.now().toString(36),
                                label: `Option ${(selectedNode.options?.length || 0) + 1}`,
                                keywords: [
                                  String((selectedNode.options?.length || 0) + 1),
                                ],
                                next_node_id: "",
                              };
                              updateNode(selectedNode.id, {
                                options: [
                                  ...(selectedNode.options || []),
                                  nextOpt,
                                ],
                              });
                            }}
                            className="text-xs font-semibold text-emerald-600 hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" /> Add Option
                          </button>
                        </div>

                        {(selectedNode.options || []).map((opt, oIdx) => (
                          <div
                            key={opt.id}
                            className="p-2.5 rounded-xl bg-[var(--soft)] border border-[var(--line)] space-y-2"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                className="hk-input text-xs flex-1"
                                value={opt.label}
                                placeholder="Option label"
                                onChange={(e) => {
                                  const next = [...selectedNode.options];
                                  next[oIdx] = { ...opt, label: e.target.value };
                                  updateNode(selectedNode.id, { options: next });
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const next = selectedNode.options.filter(
                                    (x) => x.id !== opt.id,
                                  );
                                  updateNode(selectedNode.id, { options: next });
                                }}
                                className="muted hover:text-rose-500"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <input
                              className="hk-input text-xs"
                              value={(opt.keywords || []).join(", ")}
                              placeholder="Match keywords (e.g. 1, price, info)"
                              onChange={(e) => {
                                const next = [...selectedNode.options];
                                next[oIdx] = {
                                  ...opt,
                                  keywords: e.target.value
                                    .split(",")
                                    .map((k) => k.trim())
                                    .filter(Boolean),
                                };
                                updateNode(selectedNode.id, { options: next });
                              }}
                            />
                            <Select
                              value={opt.next_node_id || ""}
                              onChange={(val) => {
                                const next = [...selectedNode.options];
                                next[oIdx] = { ...opt, next_node_id: val };
                                updateNode(selectedNode.id, { options: next });
                              }}
                              options={nodeSelectOptions}
                            />
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {selectedNode.type !== "handoff" && (
                    <div>
                      <label className="hk-label">Default Next Block</label>
                      <Select
                        value={selectedNode.default_next_id || ""}
                        onChange={(val) =>
                          updateNode(selectedNode.id, { default_next_id: val })
                        }
                        options={nodeSelectOptions}
                      />
                    </div>
                  )}

                  <div className="pt-2 border-t border-[var(--line)]">
                    <button
                      type="button"
                      onClick={() => removeNode(selectedNode.id)}
                      className="hk-btn-secondary !text-rose-600 hover:!bg-rose-50 dark:hover:!bg-rose-950/40 w-full justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete Block
                    </button>
                  </div>
                </>
              ) : (
                <p className="muted text-sm text-center py-8">
                  Select a block on the canvas to customize it.
                </p>
              )}
            </div>
          </div>
        )
      )}

      {/* Simulator Modal */}
      <Modal
        open={simOpen}
        onClose={() => setSimOpen(false)}
        title={`Simulate Flow · ${draft?.name || ""}`}
        subtitle="Test customer replies (e.g., hi, 1, 2, 3) before going live."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--line)] bg-[#efeae2] dark:bg-slate-900 p-4 h-72 overflow-y-auto space-y-2.5">
            {simMessages.length === 0 && (
              <p className="text-xs text-center muted pt-16">
                Type a trigger word like <b>hi</b> or <b>price</b> below to
                start testing.
              </p>
            )}
            {simMessages.map((m, idx) => (
              <div
                key={idx}
                className={`flex ${m.out ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap shadow-sm ${
                    m.out
                      ? "bg-[#d9fdd3] dark:bg-emerald-900/70 text-slate-900 dark:text-slate-100"
                      : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  }`}
                >
                  {m.title && (
                    <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 mb-0.5">
                      {m.title}
                    </div>
                  )}
                  {m.text}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={sendSimMessage} className="flex gap-2">
            <input
              className="hk-input flex-1"
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
              placeholder="Type a simulated customer reply…"
            />
            <button
              type="submit"
              disabled={simBusy}
              className="hk-btn-primary inline-flex items-center gap-1.5"
            >
              {simBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Send
            </button>
            <button
              type="button"
              onClick={() => {
                setSimMessages([]);
                setSimNodeId("");
                setSimVars({});
              }}
              className="hk-btn-secondary"
              title="Reset simulation"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </form>
        </div>
      </Modal>

      {/* Create New Flow Modal */}
      <Modal
        open={newFlowOpen}
        onClose={() => setNewFlowOpen(false)}
        title="Create New Bot Flow"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateFlow} className="space-y-4">
          <div>
            <label className="hk-label">Flow Name *</label>
            <input
              required
              className="hk-input"
              value={newFlowName}
              onChange={(e) => setNewFlowName(e.target.value)}
              placeholder="e.g. Product Inquiry Auto-Reply"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewFlowOpen(false)}
              className="hk-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="hk-btn-primary">
              Create Flow
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
