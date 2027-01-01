import { useState } from "react";
import {
  ArrowRight,
  CheckCheck,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { api } from "../services/api";
import { validateEmail } from "../services/validation";
import { Logo } from "../layouts/AppLayout";

export function AuthPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [challenge, next] = useState(""),
    [email, address] = useState("");
  const [show, toggle] = useState(false),
    [busy, setBusy] = useState(false),
    [err, error] = useState("");

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50 dark:bg-[#0B1220]">
      {/* Left Brand Showcase */}
      <div className="hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-gradient-to-br from-[#064e45] via-[#075E54] to-[#0b3a34] text-white relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#25D366]/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -left-20 w-96 h-96 rounded-full bg-emerald-400/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between">
          <Logo />
          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-white/10 border border-white/15 backdrop-blur-sm text-emerald-100">
            <ShieldCheck size={14} className="text-[#25D366]" />
            Enterprise Workspace
          </span>
        </div>

        {/* Interactive-style Glassmorphic Product Preview */}
        <div className="relative z-10 my-auto py-8 max-w-md mx-auto w-full space-y-5">
          <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#25D366]/20 border border-[#25D366]/30 flex items-center justify-center">
                  <MessageSquare size={18} className="text-[#25D366]" />
                </div>
                <div>
                  <div className="text-sm font-semibold">Product Launch</div>
                  <div className="text-[11px] text-emerald-100/70">
                    Batch Day 1 · Personalized Campaign
                  </div>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/30">
                Active
              </span>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="rounded-xl bg-white/10 px-3.5 py-2.5 text-xs text-emerald-50 max-w-[85%]">
                Hello Priya, welcome to HK Connect! Your personalized update is
                ready.
              </div>
              <div className="ml-auto rounded-xl bg-[#128C7E] px-3.5 py-2.5 text-xs text-white max-w-[85%] shadow flex items-end justify-between gap-3">
                <span>Confirmed! Schedule shared for today.</span>
                <CheckCheck size={14} className="text-[#25D366] shrink-0" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
              <div className="rounded-xl bg-white/5 py-2 px-1">
                <div className="text-sm font-bold text-white">98.4%</div>
                <div className="text-[10px] text-emerald-100/70">Delivery</div>
              </div>
              <div className="rounded-xl bg-white/5 py-2 px-1">
                <div className="text-sm font-bold text-[#25D366]">Auto</div>
                <div className="text-[10px] text-emerald-100/70">
                  Smart Batches
                </div>
              </div>
              <div className="rounded-xl bg-white/5 py-2 px-1">
                <div className="text-sm font-bold text-white">2FA</div>
                <div className="text-[10px] text-emerald-100/70">
                  OTP Secured
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 justify-center">
            {[
              [Sparkles, "Personalized Templates"],
              [Users, "Audience & Consent"],
              [MessageSquare, "Live WhatsApp Inbox"],
            ].map(([Icon, text]) => {
              const I = Icon as typeof Sparkles;
              return (
                <span
                  key={String(text)}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-white/10 border border-white/10 text-emerald-50"
                >
                  <I size={13} className="text-[#25D366]" />
                  {String(text)}
                </span>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 space-y-2">
          <h2 className="text-3xl font-bold tracking-tight leading-tight">
            Every conversation in one place.
          </h2>
          <p className="text-sm text-emerald-100/80 max-w-md">
            Manage opted-in contacts, daily campaign batches, templates, and
            live WhatsApp conversations for your team.
          </p>
        </div>
      </div>

      {/* Right Sign-In Card */}
      <div className="flex items-center justify-center p-6 sm:p-10 relative">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111A2E] border border-slate-200/90 dark:border-slate-800 shadow-xl p-7 sm:p-9">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              error("");
              try {
                const data = Object.fromEntries(new FormData(e.currentTarget));
                if (challenge) {
                  await api.post("/auth/verify", { challenge, code: data.code });
                  await onLogin();
                } else {
                  const emailRes = validateEmail(String(data.email || ""), true);
                  if (!emailRes.valid) {
                    error(emailRes.error || "Enter a valid email address.");
                    return;
                  }
                  const r = await api.post<{ challenge: string }>(
                    "/auth/login",
                    { ...data, email: emailRes.value },
                  );
                  address(emailRes.value);
                  next(r.challenge);
                  toggle(false);
                }
              } catch (e: any) {
                error(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="lg:hidden mb-6">
              <Logo />
            </div>

            <div className="w-11 h-11 rounded-xl bg-[#075E54]/10 dark:bg-[#128C7E]/20 text-[#075E54] dark:text-[#25D366] flex items-center justify-center mb-5">
              <LockKeyhole size={21} />
            </div>

            {challenge ? (
              <div key="code" className="space-y-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Check your email
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Enter the 6-digit verification code sent to{" "}
                    <b className="text-slate-800 dark:text-slate-200">{email}</b>
                    . It expires in 5 minutes.
                  </p>
                </div>
                <div>
                  <label className="hk-label" htmlFor="otp">
                    Verification code
                  </label>
                  <input
                    className="hk-input text-center font-mono text-lg tracking-[.45em]"
                    autoFocus
                    id="otp"
                    name="code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    placeholder="••••••"
                    required
                  />
                </div>
                <button
                  type="button"
                  className="text-xs font-medium text-[#075E54] dark:text-[#25D366] hover:underline"
                  onClick={() => {
                    next("");
                    error("");
                  }}
                >
                  ← Sign in again to request a new code
                </button>
              </div>
            ) : (
              <div key="login" className="space-y-4">
                <div className="mb-6">
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Welcome back
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Sign in to your HK Connect workspace.
                  </p>
                </div>

                <div>
                  <label className="hk-label" htmlFor="email">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                    <input
                      className="hk-input pl-10"
                      type="email"
                      id="email"
                      defaultValue={email}
                      name="email"
                      required
                      autoComplete="username"
                      placeholder="you@company.com"
                    />
                  </div>
                </div>

                <div>
                  <label className="hk-label" htmlFor="password">
                    Password
                  </label>
                  <div className="relative">
                    <LockKeyhole
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                    <input
                      className="hk-input pl-10 pr-11"
                      id="password"
                      name="password"
                      type={show ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      title="Show or hide password"
                      aria-label="Show or hide password"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                      onClick={() => toggle(!show)}
                    >
                      {show ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {err && (
              <p
                className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5 mt-4"
                role="alert"
              >
                {err}
              </p>
            )}

            <button
              disabled={busy}
              className="hk-btn-primary w-full py-2.5 mt-6 shadow-sm"
            >
              {busy
                ? "Please wait…"
                : challenge
                  ? "Verify & sign in"
                  : "Send login code"}
              <ArrowRight size={17} />
            </button>

            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-xs text-slate-400">
              <ShieldCheck size={14} className="text-[#128C7E]" />
              <span>Need access? Contact your main admin.</span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
