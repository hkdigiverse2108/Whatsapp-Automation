import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderPlus,
  History,
  Pencil,
  Plus,
  Search,
  ShieldBan,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, downloadUrl, formatDateTime } from '../services/api';
import { Contact, ContactGroup } from '../types';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

interface ContactsPageProps {
  demoMode: boolean;
}

interface UploadPreview {
  filename: string;
  headers: string[];
  suggested_mapping: Record<string, string>;
  total_rows: number;
  preview_rows: Record<string, string>[];
}

interface ImportSummary {
  import_id: number;
  filename: string;
  total_rows: number;
  valid_contacts: number;
  invalid_contacts: number;
  duplicate_contacts: number;
  eligible_contacts: number;
  excluded_contacts: number;
  rejected_file: string | null;
  group_name: string | null;
}

const STANDARD_FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'phone', label: 'Phone *' },
  { key: 'country_code', label: 'Country Code' },
  { key: 'company', label: 'Company' },
  { key: 'email', label: 'Email' },
  { key: 'city', label: 'City' },
  { key: 'consent_status', label: 'Consent Status *' },
  { key: 'consent_date', label: 'Consent Date' },
  { key: 'consent_source', label: 'Consent Source *' },
  { key: 'notes', label: 'Notes' },
];

export const ContactsPage: React.FC<ContactsPageProps> = ({ demoMode }) => {
  const { notify } = useToast();
  const [tab, setTab] = useState<'contacts' | 'groups' | 'suppression' | 'history'>('contacts');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [consentFilter, setConsentFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [suppression, setSuppression] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Modals
  const [importOpen, setImportOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [importGroup, setImportGroup] = useState('');
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importing, setImporting] = useState(false);

  const [editModal, setEditModal] = useState<{ open: boolean; contact: Contact | null }>({
    open: false,
    contact: null,
  });
  const [form, setForm] = useState({
    name: '',
    phone: '',
    country_code: '+91',
    company: '',
    email: '',
    city: '',
    consent_status: 'opted_in',
    consent_date: '',
    consent_source: '',
    notes: '',
    tags: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [groupModal, setGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [supModal, setSupModal] = useState(false);
  const [supPhone, setSupPhone] = useState('');
  const [supReason, setSupReason] = useState('Unsubscribed by request');

  const fetchContacts = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        demo: String(demoMode),
        page: String(page),
        page_size: '25',
        search,
        consent_status: consentFilter,
      });
      if (groupFilter !== 'all') qs.set('group_id', groupFilter);
      const res = await api.get<{ total: number; items: Contact[] }>(`/contacts?${qs}`);
      setContacts(res.items);
      setTotal(res.total);
    } catch (err: any) {
      notify(err.message || 'Failed to load contacts', 'error');
    } finally {
      setLoading(false);
    }
  }, [demoMode, page, search, consentFilter, groupFilter, notify]);

  const fetchAux = useCallback(async () => {
    try {
      const [g, s, h] = await Promise.all([
        api.get<ContactGroup[]>(`/groups?demo=${demoMode}`),
        api.get<any[]>(`/suppression?demo=${demoMode}`),
        api.get<any[]>(`/imports/history?demo=${demoMode}`),
      ]);
      setGroups(g);
      setSuppression(s);
      setHistory(h);
    } catch {
      // ignore
    }
  }, [demoMode]);

  useEffect(() => {
    fetchContacts();
    fetchAux();
  }, [fetchContacts, fetchAux]);

  const handleFileSelected = async (file: File) => {
    setUploadFile(file);
    setImportSummary(null);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.post<UploadPreview>('/contacts/preview-upload', fd);
      setPreview(res);
      setMapping(res.suggested_mapping || {});
      setImportGroup(file.name.replace(/\.(xlsx|csv|xlsm)$/i, ''));
    } catch (err: any) {
      notify(err.message || 'Could not preview file', 'error');
      setUploadFile(null);
    }
  };

  const handleRunImport = async () => {
    if (!uploadFile) return;
    if (!mapping.phone) {
      notify('Please map the Phone column first.', 'warning');
      return;
    }
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('column_mapping', JSON.stringify(mapping));
      fd.append('group_name', importGroup);
      fd.append('demo', String(demoMode));
      const summary = await api.post<ImportSummary>('/contacts/import', fd);
      setImportSummary(summary);
      notify(`Imported ${summary.valid_contacts} contacts (${summary.eligible_contacts} eligible).`, 'success');
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || 'Import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  const openAddContact = () => {
    setForm({
      name: '',
      phone: '',
      country_code: '+91',
      company: '',
      email: '',
      city: '',
      consent_status: 'opted_in',
      consent_date: new Date().toISOString().slice(0, 10),
      consent_source: '',
      notes: '',
      tags: '',
    });
    setEditModal({ open: true, contact: null });
  };

  const openEditContact = (c: Contact) => {
    setForm({
      name: c.name,
      phone: c.phone,
      country_code: c.country_code,
      company: c.company,
      email: c.email,
      city: c.city,
      consent_status: c.consent_status,
      consent_date: c.consent_date || '',
      consent_source: c.consent_source,
      notes: c.notes,
      tags: c.tags,
    });
    setEditModal({ open: true, contact: c });
  };

  const saveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editModal.contact) {
        await api.put(`/contacts/${editModal.contact.id}`, form);
        notify('Contact updated.', 'success');
      } else {
        await api.post(`/contacts?demo=${demoMode}`, form);
        notify('Contact added.', 'success');
      }
      setEditModal({ open: false, contact: null });
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || 'Failed to save contact', 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/contacts/${deleteTarget.id}`);
      notify('Contact deleted.', 'success');
      setDeleteTarget(null);
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || 'Delete failed', 'error');
    }
  };

  const markOptOut = async (c: Contact) => {
    try {
      await api.post(`/contacts/${c.id}/consent`, {
        status: 'opted_out',
        source: 'manual_opt_out',
        notes: 'Marked opted out from Contacts page',
      });
      notify(`${c.name || c.phone} added to global opt-out suppression list.`, 'warning');
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || 'Failed to opt out contact', 'error');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/groups?demo=${demoMode}`, { name: newGroupName, description: newGroupDesc });
      setNewGroupName('');
      setNewGroupDesc('');
      setGroupModal(false);
      notify('Group created.', 'success');
      fetchAux();
    } catch (err: any) {
      notify(err.message || 'Failed to create group', 'error');
    }
  };

  const handleAddSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/suppression?demo=${demoMode}`, { phone: supPhone, reason: supReason, source: 'manual' });
      setSupPhone('');
      setSupModal(false);
      notify('Number added to global opt-out list.', 'warning');
      fetchContacts();
      fetchAux();
    } catch (err: any) {
      notify(err.message || 'Failed to add opt-out', 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-6">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80">
          {[
            { id: 'contacts', label: `Contacts (${total})` },
            { id: 'groups', label: `Groups (${groups.length})` },
            { id: 'suppression', label: `Opt-Out List (${suppression.length})` },
            { id: 'history', label: 'Import History' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                tab === t.id
                  ? 'bg-white dark:bg-[#111A2E] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <a href={downloadUrl('/contacts/sample-template')} className="hk-btn-secondary">
            <Download className="w-4 h-4" />
            Sample Excel
          </a>
          <button
            type="button"
            onClick={() => {
              setUploadFile(null);
              setPreview(null);
              setImportSummary(null);
              setImportOpen(true);
            }}
            className="hk-btn-primary"
          >
            <Upload className="w-4 h-4" />
            Import Excel / CSV
          </button>
          <button type="button" onClick={openAddContact} className="hk-btn-secondary">
            <Plus className="w-4 h-4" />
            Add Contact
          </button>
        </div>
      </div>

      {/* Contacts Table Tab */}
      {tab === 'contacts' && (
        <div className="hk-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search name, phone, company, city..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="hk-input pl-9"
              />
            </div>
            <select
              value={consentFilter}
              onChange={(e) => {
                setConsentFilter(e.target.value);
                setPage(1);
              }}
              className="hk-input w-auto min-w-[160px]"
            >
              <option value="all">All Consent Statuses</option>
              <option value="opted_in">Opted In</option>
              <option value="pending">Pending</option>
              <option value="unknown">Unknown</option>
              <option value="opted_out">Opted Out</option>
            </select>
            <select
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setPage(1);
              }}
              className="hk-input w-auto min-w-[180px]"
            >
              <option value="all">All Groups</option>
              {groups.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          {contacts.length === 0 && !loading ? (
            <EmptyState
              icon={FileSpreadsheet}
              title="No contacts found"
              description="Upload a .xlsx or .csv file with documented opt-in consent, or add contacts manually."
              action={
                <button type="button" onClick={() => setImportOpen(true)} className="hk-btn-primary">
                  <Upload className="w-4 h-4" />
                  Import Contacts
                </button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Company / City</th>
                    <th className="px-4 py-3">Consent</th>
                    <th className="px-4 py-3">Source & Date</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {contacts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                      <td className="px-4 py-3 font-medium">
                        {c.name || '—'}
                        {c.email && <div className="text-xs text-slate-400 font-normal">{c.email}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                      <td className="px-4 py-3 text-xs">
                        <div>{c.company || '—'}</div>
                        <div className="text-slate-400">{c.city || ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={c.consent_status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        <div>{c.consent_source || '—'}</div>
                        <div className="text-slate-400">{c.consent_date || ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditContact(c)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                            title="Edit contact"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {c.consent_status !== 'opted_out' && (
                            <button
                              type="button"
                              onClick={() => markOptOut(c)}
                              className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600"
                              title="Mark opted out / add to suppression list"
                            >
                              <ShieldBan className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-500"
                            title="Delete contact"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {total > 25 && (
            <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>
                Page {page} of {totalPages} • {total.toLocaleString()} total
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="hk-btn-secondary py-1 px-3 text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="hk-btn-secondary py-1 px-3 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Groups Tab */}
      {tab === 'groups' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setGroupModal(true)} className="hk-btn-primary">
              <FolderPlus className="w-4 h-4" />
              New Group
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {groups.map((g) => (
              <div key={g.id} className="hk-card p-5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-sm">{g.name}</div>
                  <span className="w-3 h-3 rounded-full shrink-0 mt-1" style={{ backgroundColor: g.color }} />
                </div>
                <p className="text-xs text-slate-500">{g.description || 'Contact group'}</p>
                <div className="flex gap-4 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span>
                    <strong>{g.total_members}</strong> total
                  </span>
                  <span className="text-[#128C7E]">
                    <strong>{g.eligible_members}</strong> eligible opt-in
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Global Opt-Out Suppression Tab */}
      {tab === 'suppression' && (
        <div className="hk-card overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Global Opt-Out Suppression List</h3>
              <p className="text-xs text-slate-500">Numbers here are automatically excluded from every campaign and batch.</p>
            </div>
            <button type="button" onClick={() => setSupModal(true)} className="hk-btn-danger">
              <ShieldBan className="w-4 h-4" />
              Add Opt-Out Number
            </button>
          </div>
          {suppression.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No suppressed numbers"
              description="Any contact marked opted out or unsubscribed appears here permanently."
            />
          ) : (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {suppression.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-mono text-xs">{s.phone}</td>
                    <td className="px-4 py-3 text-xs">{s.reason}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{s.source}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(s.suppressed_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Import History Tab */}
      {tab === 'history' && (
        <div className="hk-card overflow-hidden">
          {history.length === 0 ? (
            <EmptyState
              icon={History}
              title="No imports recorded yet"
              description="Your Excel and CSV contact import summaries appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">File</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Valid</th>
                    <th className="px-4 py-3">Eligible</th>
                    <th className="px-4 py-3">Duplicates</th>
                    <th className="px-4 py-3">Invalid</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Rejected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="px-4 py-3 font-medium text-xs">{h.filename}</td>
                      <td className="px-4 py-3 text-xs">{h.total_rows}</td>
                      <td className="px-4 py-3 text-xs">{h.valid_contacts}</td>
                      <td className="px-4 py-3 text-xs text-[#128C7E] font-semibold">{h.eligible_contacts}</td>
                      <td className="px-4 py-3 text-xs">{h.duplicate_contacts}</td>
                      <td className="px-4 py-3 text-xs text-red-500">{h.invalid_contacts}</td>
                      <td className="px-4 py-3 text-xs text-slate-400">{formatDateTime(h.created_at)}</td>
                      <td className="px-4 py-3 text-right">
                        {h.rejected_file ? (
                          <a
                            href={downloadUrl(`/imports/rejected/${h.rejected_file}`)}
                            className="text-xs font-medium text-[#128C7E] hover:underline"
                          >
                            Download
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Excel / CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Contacts from Excel / CSV"
        subtitle="Phone numbers are stored strictly as strings. Only opted-in contacts with documented source enter campaigns."
        maxWidth="max-w-3xl"
      >
        {!importSummary ? (
          <div className="space-y-5">
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileSelected(f);
              }}
              className="block border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center cursor-pointer hover:border-[#128C7E] transition"
            >
              <Upload className="w-8 h-8 mx-auto text-[#128C7E] mb-2" />
              <div className="text-sm font-medium">
                {uploadFile ? uploadFile.name : 'Drag & drop .xlsx or .csv file here, or click to browse'}
              </div>
              <div className="text-xs text-slate-500 mt-1">Default country code: +91 • Max 15 MB</div>
              <input
                type="file"
                accept=".xlsx,.csv,.xlsm"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileSelected(f);
                }}
              />
            </label>

            {preview && (
              <>
                <div>
                  <label className="hk-label">Save imported contacts into group</label>
                  <input
                    className="hk-input"
                    value={importGroup}
                    onChange={(e) => setImportGroup(e.target.value)}
                    placeholder="e.g. April Opt-in Leads"
                  />
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Column Mapping ({preview.total_rows} rows detected)
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {STANDARD_FIELDS.map((f) => (
                      <div key={f.key} className="flex items-center gap-2">
                        <span className="text-xs w-32 shrink-0 text-slate-600 dark:text-slate-300">
                          {f.label}
                        </span>
                        <select
                          className="hk-input py-1.5 text-xs"
                          value={mapping[f.key] || ''}
                          onChange={(e) =>
                            setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                        >
                          <option value="">— Skip —</option>
                          {preview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                    Preview (first {Math.min(5, preview.preview_rows.length)} rows)
                  </h4>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-900">
                        <tr>
                          {preview.headers.slice(0, 6).map((h) => (
                            <th key={h} className="px-3 py-2 whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {preview.preview_rows.slice(0, 5).map((r, i) => (
                          <tr key={i}>
                            {preview.headers.slice(0, 6).map((h) => (
                              <td key={h} className="px-3 py-1.5 whitespace-nowrap">
                                {r[h]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setImportOpen(false)} className="hk-btn-secondary">
                    Cancel
                  </button>
                  <button type="button" disabled={importing} onClick={handleRunImport} className="hk-btn-primary">
                    {importing ? 'Importing...' : `Import ${preview.total_rows} Rows`}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                ['Total Rows', importSummary.total_rows],
                ['Valid Contacts', importSummary.valid_contacts],
                ['Eligible Opted-In', importSummary.eligible_contacts],
                ['Invalid Contacts', importSummary.invalid_contacts],
                ['Duplicates Skipped', importSummary.duplicate_contacts],
                ['Excluded', importSummary.excluded_contacts],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3">
                  <div className="text-[11px] text-slate-500">{label}</div>
                  <div className="text-xl font-bold">{val}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2 pt-3">
              {importSummary.rejected_file ? (
                <a
                  href={downloadUrl(`/imports/rejected/${importSummary.rejected_file}`)}
                  className="hk-btn-secondary"
                >
                  <Download className="w-4 h-4" />
                  Download Rejected Rows (.xlsx)
                </a>
              ) : (
                <div />
              )}
              <button type="button" onClick={() => setImportOpen(false)} className="hk-btn-primary">
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Contact Modal */}
      <Modal
        open={editModal.open}
        onClose={() => setEditModal({ open: false, contact: null })}
        title={editModal.contact ? 'Edit Contact' : 'Add Contact'}
      >
        <form onSubmit={saveContact} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="hk-label">Name</label>
              <input className="hk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="hk-label">Phone *</label>
              <input
                required
                className="hk-input font-mono"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="9876543210"
              />
            </div>
            <div>
              <label className="hk-label">Country Code</label>
              <input
                className="hk-input"
                value={form.country_code}
                onChange={(e) => setForm({ ...form, country_code: e.target.value })}
              />
            </div>
            <div>
              <label className="hk-label">Company</label>
              <input className="hk-input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </div>
            <div>
              <label className="hk-label">Email</label>
              <input className="hk-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className="hk-label">City</label>
              <input className="hk-input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </div>
            <div>
              <label className="hk-label">Consent Status *</label>
              <select
                className="hk-input"
                value={form.consent_status}
                onChange={(e) => setForm({ ...form, consent_status: e.target.value })}
              >
                <option value="opted_in">Opted In</option>
                <option value="pending">Pending</option>
                <option value="unknown">Unknown</option>
                <option value="opted_out">Opted Out</option>
              </select>
            </div>
            <div>
              <label className="hk-label">Consent Date</label>
              <input
                type="date"
                className="hk-input"
                value={form.consent_date}
                onChange={(e) => setForm({ ...form, consent_date: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="hk-label">Consent Source (required for eligibility)</label>
            <input
              className="hk-input"
              value={form.consent_source}
              onChange={(e) => setForm({ ...form, consent_source: e.target.value })}
              placeholder="e.g. Website Signup Form / WhatsApp Opt-in"
            />
          </div>
          <div>
            <label className="hk-label">Notes</label>
            <textarea
              rows={2}
              className="hk-input"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditModal({ open: false, contact: null })} className="hk-btn-secondary">
              Cancel
            </button>
            <button type="submit" className="hk-btn-primary">
              Save Contact
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Group Modal */}
      <Modal open={groupModal} onClose={() => setGroupModal(false)} title="Create Contact Group" maxWidth="max-w-md">
        <form onSubmit={handleCreateGroup} className="space-y-4">
          <div>
            <label className="hk-label">Group Name *</label>
            <input required className="hk-input" value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} />
          </div>
          <div>
            <label className="hk-label">Description</label>
            <input className="hk-input" value={newGroupDesc} onChange={(e) => setNewGroupDesc(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setGroupModal(false)} className="hk-btn-secondary">Cancel</button>
            <button type="submit" className="hk-btn-primary">Create Group</button>
          </div>
        </form>
      </Modal>

      {/* Add Opt-Out Modal */}
      <Modal open={supModal} onClose={() => setSupModal(false)} title="Add Global Opt-Out Number" maxWidth="max-w-md">
        <form onSubmit={handleAddSuppression} className="space-y-4">
          <div>
            <label className="hk-label">Phone Number *</label>
            <input required className="hk-input font-mono" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="+919876543210" />
          </div>
          <div>
            <label className="hk-label">Reason</label>
            <input className="hk-input" value={supReason} onChange={(e) => setSupReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSupModal(false)} className="hk-btn-secondary">Cancel</button>
            <button type="submit" className="hk-btn-danger">Suppress Number</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Contact"
        description={`Are you sure you want to delete ${deleteTarget?.name || deleteTarget?.phone}? This also removes related batch records.`}
        confirmLabel="Delete"
        danger
      />
    </div>
  );
};
