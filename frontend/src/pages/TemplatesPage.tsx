import React, { useCallback, useEffect, useState } from 'react';
import { Copy, FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { MessageTemplate } from '../types';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

const CATEGORIES = [
  'Welcome',
  'Customer Follow-up',
  'Appointment Reminder',
  'Service Update',
  'Order Update',
  'Promotional',
  'Custom',
];
const VARIABLES = ['{{name}}', '{{phone}}', '{{company}}', '{{city}}'];

export const TemplatesPage: React.FC<{ demoMode: boolean }> = ({ demoMode }) => {
  const { notify } = useToast();
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MessageTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MessageTemplate | null>(null);

  const [form, setForm] = useState({
    name: '',
    category: 'Customer Follow-up',
    body: '',
    include_opt_out: false,
    opt_out_text: 'Reply STOP to opt out of future messages.',
  });

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ demo: String(demoMode), category: categoryFilter, search });
      const res = await api.get<MessageTemplate[]>(`/templates?${qs}`);
      setTemplates(res);
    } catch (err: any) {
      notify(err.message || 'Failed to load templates', 'error');
    }
  }, [demoMode, categoryFilter, search, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({
      name: '',
      category: 'Customer Follow-up',
      body: 'Hello {{name}}, ',
      include_opt_out: true,
      opt_out_text: 'Reply STOP to opt out of future messages.',
    });
    setModalOpen(true);
  };

  const openEdit = (t: MessageTemplate) => {
    setEditing(t);
    setForm({
      name: t.name,
      category: t.category,
      body: t.body,
      include_opt_out: t.include_opt_out,
      opt_out_text: t.opt_out_text,
    });
    setModalOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.put(`/templates/${editing.id}`, form);
        notify('Template updated. Existing campaigns keep their locked snapshot.', 'success');
      } else {
        await api.post(`/templates?demo=${demoMode}`, form);
        notify('Template created.', 'success');
      }
      setModalOpen(false);
      load();
    } catch (err: any) {
      notify(err.message || 'Failed to save template', 'error');
    }
  };

  const previewText = form.body
    .replace(/\{\{name\}\}/gi, 'Aarav Sharma')
    .replace(/\{\{phone\}\}/gi, '+919876543210')
    .replace(/\{\{company\}\}/gi, 'Demo Retail Pvt Ltd')
    .replace(/\{\{city\}\}/gi, 'Mumbai')
    .concat(form.include_opt_out && form.opt_out_text ? `\n\n${form.opt_out_text}` : '');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 flex-1">
          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              className="hk-input pl-9"
              placeholder="Search templates..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="hk-input w-auto min-w-[180px]"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
        <button type="button" onClick={openNew} className="hk-btn-primary">
          <Plus className="w-4 h-4" />
          New Template
        </button>
      </div>

      {templates.length === 0 ? (
        <div className="hk-card">
          <EmptyState
            icon={FileText}
            title="No message templates found"
            description="Create reusable message templates with personalization variables like {{name}} and {{company}}."
            action={
              <button type="button" onClick={openNew} className="hk-btn-primary">
                Create Template
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {templates.map((t) => (
            <div key={t.id} className="hk-card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-sm">{t.name}</h3>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#075E54]/10 text-[#075E54] dark:bg-[#25D366]/15 dark:text-[#25D366] whitespace-nowrap">
                    {t.category}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-3 whitespace-pre-wrap leading-relaxed line-clamp-4">
                  {t.body}
                </p>
                {t.variables_used.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-3">
                    {t.variables_used.map((v) => (
                      <code
                        key={v}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        {`{{${v}}}`}
                      </code>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-400">
                  {t.include_opt_out ? 'Opt-out included' : 'Standard'}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(t)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Edit"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.post(`/templates/${t.id}/duplicate`);
                      notify('Template duplicated.', 'success');
                      load();
                    }}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Duplicate"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(t)}
                    className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Template' : 'Create Message Template'}
        subtitle="Past campaigns preserve their exact immutable message version."
        maxWidth="max-w-xl"
      >
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="hk-label">Template Name *</label>
              <input required className="hk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="hk-label">Category</label>
              <select className="hk-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="hk-label mb-0">Message Body *</label>
              <div className="flex gap-1">
                {VARIABLES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setForm({ ...form, body: `${form.body}${v}` })}
                    className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#128C7E]/15 font-mono"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              required
              rows={4}
              className="hk-input"
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={form.include_opt_out}
              onChange={(e) => setForm({ ...form, include_opt_out: e.target.checked })}
            />
            Append opt-out instruction
          </label>
          {form.include_opt_out && (
            <input
              className="hk-input text-xs"
              value={form.opt_out_text}
              onChange={(e) => setForm({ ...form, opt_out_text: e.target.value })}
            />
          )}

          <div className="rounded-xl bg-[#e7f8ee] dark:bg-[#0f2c27] p-3 text-xs">
            <div className="font-semibold text-[#075E54] dark:text-[#25D366] mb-1">Preview</div>
            <p className="whitespace-pre-wrap">{previewText}</p>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="hk-btn-secondary">Cancel</button>
            <button type="submit" className="hk-btn-primary">Save Template</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await api.del(`/templates/${deleteTarget.id}`);
          notify('Template deleted.', 'success');
          setDeleteTarget(null);
          load();
        }}
        title="Delete Template"
        description={`Delete '${deleteTarget?.name}'? Existing campaigns using it remain unaffected.`}
        confirmLabel="Delete"
        danger
      />
    </div>
  );
};
