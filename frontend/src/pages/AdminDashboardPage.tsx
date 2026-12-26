import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, ShieldAlert, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../components/ui/Toast';

export const AdminDashboardPage: React.FC = () => {
  const { notify } = useToast();
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showAdd, setShowAdd] = useState(false);
  const [newUser, setNewUser] = useState({
    full_name: '',
    company_name: '',
    email: '',
    mobile_number: '',
    temporary_password: '',
    max_daily_limit: 100,
  });

  const load = useCallback(async () => {
    try {
      const [s, u] = await Promise.all([
        api.get<any>('/admin/dashboard'),
        api.get<any[]>(`/admin/users?status=${statusFilter}&search=${encodeURIComponent(search)}`),
      ]);
      setStats(s);
      setUsers(u);
    } catch (err: any) {
      notify(err.message || 'Failed to load admin data', 'error');
    }
  }, [statusFilter, search, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const updateStatus = async (id: number, account_status: string) => {
    try {
      await fetch(`/api/admin/users/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account_status }),
      });
      notify(`Updated user status to ${account_status}`, 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Failed to update status', 'error');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/admin/users', newUser);
      notify('User created successfully', 'success');
      setShowAdd(false);
      setNewUser({ full_name: '', company_name: '', email: '', mobile_number: '', temporary_password: '', max_daily_limit: 100 });
      load();
    } catch (err: any) {
      notify(err.message || 'Failed to create user', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Users className="w-5 h-5 text-[#075E54]" />
            Super Admin Panel
          </h2>
          <p className="text-xs text-slate-500">Manage registered accounts, approvals, daily limits, and platform health.</p>
        </div>
        <button type="button" onClick={() => setShowAdd(!showAdd)} className="hk-btn-primary">
          <UserPlus className="w-4 h-4" />
          Add New User
        </button>
      </div>

      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="hk-card p-4"><div className="text-xs text-slate-500">Total Users</div><div className="text-2xl font-bold">{stats.total_users}</div></div>
          <div className="hk-card p-4"><div className="text-xs text-slate-500">Active Users</div><div className="text-2xl font-bold text-emerald-600">{stats.active_users}</div></div>
          <div className="hk-card p-4"><div className="text-xs text-slate-500">Pending Approval</div><div className="text-2xl font-bold text-amber-600">{stats.pending_approval_users}</div></div>
          <div className="hk-card p-4"><div className="text-xs text-slate-500">Total Campaigns</div><div className="text-2xl font-bold">{stats.total_campaigns}</div></div>
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleCreateUser} className="hk-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input required className="hk-input" placeholder="Full Name *" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} />
          <input className="hk-input" placeholder="Company Name" value={newUser.company_name} onChange={(e) => setNewUser({ ...newUser, company_name: e.target.value })} />
          <input type="email" required className="hk-input" placeholder="Email *" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} />
          <input className="hk-input" placeholder="Mobile Number" value={newUser.mobile_number} onChange={(e) => setNewUser({ ...newUser, mobile_number: e.target.value })} />
          <input type="password" required minLength={8} className="hk-input" placeholder="Temporary Password *" value={newUser.temporary_password} onChange={(e) => setNewUser({ ...newUser, temporary_password: e.target.value })} />
          <input type="number" min={1} className="hk-input" placeholder="Max Daily Limit" value={newUser.max_daily_limit} onChange={(e) => setNewUser({ ...newUser, max_daily_limit: Number(e.target.value) })} />
          <div className="sm:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="hk-btn-secondary">Cancel</button>
            <button type="submit" className="hk-btn-primary">Create User</button>
          </div>
        </form>
      )}

      <div className="hk-card p-4 space-y-4">
        <div className="flex flex-wrap gap-3">
          <input className="hk-input flex-1 min-w-[200px]" placeholder="Search by name, email, or company..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="hk-input w-48" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="pending_approval">Pending Approval</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Company</th>
                <th className="py-2 pr-3">Email</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Daily Limit</th>
                <th className="py-2 pr-3">Campaigns</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 pr-3 font-medium">{u.full_name}</td>
                  <td className="py-2.5 pr-3 text-slate-500">{u.company_name || '—'}</td>
                  <td className="py-2.5 pr-3">{u.email}</td>
                  <td className="py-2.5 pr-3 text-xs">{u.role}</td>
                  <td className="py-2.5 pr-3 text-xs font-semibold">{u.account_status}</td>
                  <td className="py-2.5 pr-3">{u.max_daily_limit}</td>
                  <td className="py-2.5 pr-3">{u.total_campaigns}</td>
                  <td className="py-2.5 text-right space-x-1">
                    {u.account_status !== 'active' && (
                      <button type="button" onClick={() => updateStatus(u.id, 'active')} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded" title="Approve / Activate">
                        <CheckCircle className="w-4 h-4" />
                      </button>
                    )}
                    {u.account_status === 'active' && u.role !== 'super_admin' && (
                      <button type="button" onClick={() => updateStatus(u.id, 'suspended')} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded" title="Suspend">
                        <ShieldAlert className="w-4 h-4" />
                      </button>
                    )}
                    {u.role !== 'super_admin' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.del(`/admin/users/${u.id}`);
                          notify('User deleted', 'info');
                          load();
                        }}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
