import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, MessageSquare, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '../services/api';

interface AuthPageProps {
  onAuthenticated: (user: any) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'pending' | 'suspended'>('login');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const [form, setForm] = useState({
    full_name: '',
    company_name: '',
    email: '',
    mobile_number: '',
    password: '',
    confirm_password: '',
    remember_me: false,
    accept_terms: true,
  });

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ user: any }>('/auth/login', {
        email: form.email,
        password: form.password,
        remember_me: form.remember_me,
      });
      onAuthenticated(res.user);
    } catch (err: any) {
      const msg = err.message || 'Login failed';
      if (msg.toLowerCase().includes('pending')) setMode('pending');
      else if (msg.toLowerCase().includes('suspended') || msg.toLowerCase().includes('deactivated')) setMode('suspended');
      else setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post<{ message: string; user: any }>('/auth/register', {
        full_name: form.full_name,
        company_name: form.company_name,
        email: form.email,
        mobile_number: form.mobile_number,
        password: form.password,
        confirm_password: form.confirm_password,
        accept_terms: form.accept_terms,
      });
      if (res.user?.account_status === 'pending_approval') {
        setMode('pending');
      } else {
        setInfo('Account created! Signing you in...');
        const loginRes = await api.post<{ user: any }>('/auth/login', {
          email: form.email,
          password: form.password,
          remember_me: true,
        });
        onAuthenticated(loginRes.user);
      }
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>('/auth/forgot-password', { email: form.email });
      setInfo(res.message);
    } catch (err: any) {
      setError(err.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left branding panel */}
      <div className="hidden lg:flex lg:w-1/2 bg-[#075E54] text-white p-12 flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#25D366] text-slate-950 flex items-center justify-center font-bold text-lg">
              HK
            </div>
            <div>
              <div className="font-bold text-xl">HK Connect</div>
              <div className="text-xs text-emerald-200">WhatsApp Campaign Manager</div>
            </div>
          </div>
          <h1 className="mt-12 text-4xl font-bold leading-tight">
            Your campaigns. Your contacts. Your workspace.
          </h1>
          <p className="mt-4 text-emerald-100 text-sm max-w-md">
            Manage consent-based WhatsApp Web campaigns with isolated workspaces, automatic day-wise batching, and dedicated browser sessions.
          </p>
        </div>
        <div className="space-y-3 text-sm text-emerald-100">
          <div className="flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-[#25D366]" /> Isolated multi-user workspaces</div>
          <div className="flex items-center gap-2"><MessageSquare className="w-4 h-4 text-[#25D366]" /> Separate WhatsApp Web session per account</div>
          <div className="flex items-center gap-2"><Lock className="w-4 h-4 text-[#25D366]" /> Bcrypt password security & role-based access</div>
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-lg border border-slate-200 dark:border-slate-800 p-8">
          {mode === 'pending' && (
            <div className="text-center space-y-4">
              <h2 className="text-2xl font-bold">Account Pending Approval</h2>
              <p className="text-sm text-slate-500">Your registration is awaiting Super Admin approval. Please check back later.</p>
              <button type="button" onClick={() => setMode('login')} className="hk-btn-primary w-full">Back to Sign In</button>
            </div>
          )}

          {mode === 'suspended' && (
            <div className="text-center space-y-4">
              <h2 className="text-2xl font-bold text-rose-600">Account Suspended</h2>
              <p className="text-sm text-slate-500">Your account has been suspended or deactivated. Please contact your administrator.</p>
              <button type="button" onClick={() => setMode('login')} className="hk-btn-secondary w-full">Back to Sign In</button>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h2 className="text-2xl font-bold">Welcome Back</h2>
                <p className="text-xs text-slate-500 mt-1">Manage your WhatsApp campaigns smarter.</p>
              </div>
              {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-xs">{error}</div>}
              {info && <div className="p-3 rounded-lg bg-emerald-50 text-emerald-700 text-xs">{info}</div>}
              <div>
                <label className="hk-label">Email Address</label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input type="email" required className="hk-input pl-9" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" />
                </div>
              </div>
              <div>
                <label className="hk-label">Password</label>
                <div className="relative">
                  <input type={showPass ? 'text' : 'password'} required className="hk-input pr-10" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                  <button type="button" onClick={() => setShowPass(!showPass)} className="absolute right-3 top-2.5 text-slate-400">
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={form.remember_me} onChange={(e) => setForm({ ...form, remember_me: e.target.checked })} />
                  Remember Me
                </label>
                <button type="button" onClick={() => { setError(''); setMode('forgot'); }} className="text-[#075E54] dark:text-[#25D366] font-medium">
                  Forgot Password?
                </button>
              </div>
              <button type="submit" disabled={loading} className="hk-btn-primary w-full">
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
              <p className="text-center text-xs text-slate-500">
                Don't have an account?{' '}
                <button type="button" onClick={() => { setError(''); setMode('register'); }} className="text-[#075E54] dark:text-[#25D366] font-semibold">
                  Create Account
                </button>
              </p>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3">
              <div>
                <h2 className="text-2xl font-bold">Create Your Account</h2>
                <p className="text-xs text-slate-500 mt-1">Your campaigns. Your contacts. Your workspace.</p>
              </div>
              {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-xs">{error}</div>}
              <input required className="hk-input" placeholder="Full Name *" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
              <input className="hk-input" placeholder="Company Name" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
              <input type="email" required className="hk-input" placeholder="Email Address *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <input className="hk-input" placeholder="Mobile Number" value={form.mobile_number} onChange={(e) => setForm({ ...form, mobile_number: e.target.value })} />
              <input type="password" required minLength={8} className="hk-input" placeholder="Password (min 8 chars) *" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <input type="password" required minLength={8} className="hk-input" placeholder="Confirm Password *" value={form.confirm_password} onChange={(e) => setForm({ ...form, confirm_password: e.target.value })} />
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.accept_terms} onChange={(e) => setForm({ ...form, accept_terms: e.target.checked })} />
                I accept the Terms and Privacy Policy
              </label>
              <button type="submit" disabled={loading} className="hk-btn-primary w-full">
                <UserPlus className="w-4 h-4" />
                {loading ? 'Creating...' : 'Create Account'}
              </button>
              <p className="text-center text-xs text-slate-500">
                Already have an account?{' '}
                <button type="button" onClick={() => { setError(''); setMode('login'); }} className="text-[#075E54] dark:text-[#25D366] font-semibold">
                  Sign In
                </button>
              </p>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <h2 className="text-2xl font-bold">Forgot Password</h2>
              {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-xs">{error}</div>}
              {info && <div className="p-3 rounded-lg bg-emerald-50 text-emerald-700 text-xs">{info}</div>}
              <input type="email" required className="hk-input" placeholder="Registered Email Address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <button type="submit" disabled={loading} className="hk-btn-primary w-full">
                {loading ? 'Submitting...' : 'Request Password Reset'}
              </button>
              <button type="button" onClick={() => setMode('login')} className="hk-btn-secondary w-full">
                Back to Sign In
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
