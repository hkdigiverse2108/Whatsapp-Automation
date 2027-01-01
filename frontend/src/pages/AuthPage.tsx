import { useEffect, useState } from "react";
import logoMark from "../assets/logo-mark.png";
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { api } from "../services/api";
import { validateEmail } from "../services/validation";
import { Logo } from "../layouts/AppLayout";

const HEADLINES = [
  "Automated campaigns,",
  "Personalized outreach,",
  "Live WhatsApp inbox,",
];

export function AuthPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [challenge, next] = useState(""),
    [email, address] = useState("");
  const [show, toggle] = useState(false),
    [busy, setBusy] = useState(false),
    [err, error] = useState(""),
    [headlineIdx, setHeadlineIdx] = useState(0),
    [charCount, setCharCount] = useState(0),
    [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const full = HEADLINES[headlineIdx];
    let delay = deleting ? 32 : 58;
    if (!deleting && charCount === full.length) {
      delay = 1900;
    } else if (deleting && charCount === 0) {
      delay = 280;
    }
    const timer = setTimeout(() => {
      if (!deleting && charCount < full.length) {
        setCharCount((c) => c + 1);
      } else if (!deleting && charCount === full.length) {
        setDeleting(true);
      } else if (deleting && charCount > 0) {
        setCharCount((c) => c - 1);
      } else {
        setDeleting(false);
        setHeadlineIdx((i) => (i + 1) % HEADLINES.length);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [headlineIdx, charCount, deleting]);

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50 dark:bg-[#0B1220]">
      {/* Left Brand Showcase */}
      <div className="hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-gradient-to-br from-[#064e45] via-[#075E54] to-[#052e29] text-white relative overflow-hidden">
        <div className="relative z-10">
          <Logo />
        </div>

        {/* Centered Campaign Broadcast Rings */}
        <div className="relative z-10 flex items-center justify-center my-auto">
          <div className="w-[380px] h-[380px] rounded-full bg-white/[0.03] border border-white/[0.06] flex items-center justify-center relative">
            <span className="absolute inset-0 rounded-full border border-[#25D366]/25 animate-ping [animation-duration:3.2s]" />
            <span className="absolute inset-12 rounded-full border border-[#25D366]/20 animate-ping [animation-duration:3.2s] [animation-delay:1.1s]" />
            <div className="w-[270px] h-[270px] rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center">
              <div className="w-[156px] h-[156px] rounded-full bg-white/95 border border-white flex items-center justify-center shadow-[0_0_50px_rgba(37,211,102,0.28)]">
                <img
                  src={logoMark}
                  alt="HK Connect"
                  className="w-20 h-20 object-contain"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 space-y-3 max-w-md">
          <h2 className="text-4xl font-bold tracking-tight leading-[1.15]">
            <span className="block text-[#25D366] min-h-[1.2em]">
              {HEADLINES[headlineIdx].slice(0, charCount)}
              <span className="inline-block w-[2.5px] h-[0.85em] bg-[#25D366] ml-1 align-middle animate-pulse" />
            </span>
            <span className="block text-white">in one place.</span>
          </h2>
          <p className="text-sm text-emerald-100/80 leading-relaxed">
            Schedule daily batches, personalize templates and manage WhatsApp
            for your team.
          </p>
        </div>
      </div>

      {/* Right Sign-In Card */}
      <div className="flex items-center justify-center p-6 sm:p-12 relative">
        <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-[#111A2E] border border-slate-200/90 dark:border-slate-800 shadow-xl p-10 sm:p-14">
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
              <div key="code" className="space-y-5">
                <div className="mb-4">
                  <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Check your email
                  </h1>
                  <p className="text-base text-slate-500 dark:text-slate-400 mt-1.5">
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
                    className="hk-input h-[56px] text-center font-mono !text-2xl font-bold tracking-[.5em]"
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
              <div key="login" className="space-y-5">
                <div className="mb-7">
                  <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Welcome back
                  </h1>
                  <p className="text-base text-slate-500 dark:text-slate-400 mt-1.5">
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
                      className="hk-input h-[52px] pl-11 !text-base"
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
                      className="hk-input h-[52px] pl-11 pr-12 !text-base"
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
              className="hk-btn-primary w-full h-[52px] mt-8 rounded-xl shadow-md hover:shadow-lg text-base font-semibold"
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
