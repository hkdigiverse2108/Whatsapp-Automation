import { useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole } from "lucide-react";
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
    <div className="login">
      <div className="loginArt">
        <Logo />
        <div className="mockup">
          <LockKeyhole size={90} strokeWidth={1.2} />
        </div>
        <div>
          <h1>
            Every conversation
            <br />
            in one place.
          </h1>
          <p>Inbox, contacts and campaigns for your team.</p>
        </div>
      </div>
      <div className="loginBody">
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
          <div className="lg:hidden mb-10">
            <Logo />
          </div>
          <div className="symbol">
            <LockKeyhole size={22} />
          </div>
          {challenge ? (
            <div key="code">
              <h1>Check your email</h1>
              <p className="muted mb-5">
                Enter the six-digit code sent to <b>{email}</b>. It expires in 5
                minutes.
              </p>
              <label className="hk-label" htmlFor="otp">
                Verification code
              </label>
              <input
                className="hk-input text-center tracking-[.4em] mb-4"
                autoFocus
                id="otp"
                name="code"
                pattern="[0-9]{6}"
                maxLength={6}
                autoComplete="one-time-code"
                inputMode="numeric"
                required
              />
              <button
                type="button"
                className="accent mb-4"
                onClick={() => {
                  next("");
                  error("");
                }}
              >
                Sign in again to request a new code
              </button>
            </div>
          ) : (
            <div key="login">
              <h1>Welcome back</h1>
              <p className="muted mb-7">
                Sign in to your HK Connect workspace.
              </p>
              <label className="hk-label" htmlFor="email">
                Email address
              </label>
              <input
                className="hk-input mb-5"
                type="email"
                id="email"
                defaultValue={email}
                name="email"
                required
                autoComplete="username"
                placeholder="you@company.com"
              />
              <label className="hk-label" htmlFor="password">
                Password
              </label>
              <div className="relative mb-5">
                <input
                  className="hk-input pr-12"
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
                  className="icon absolute right-2 top-1"
                  onClick={() => toggle(!show)}
                >
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}
          {err && (
            <p className="text-red-600 mb-4" role="alert">
              {err}
            </p>
          )}
          <button disabled={busy} className="hk-btn-primary w-full">
            {busy
              ? "Please wait…"
              : challenge
                ? "Verify & sign in"
                : "Send login code"}
            <ArrowRight size={17} />
          </button>
          <p className="muted text-center text-xs mt-6">
            Need access? Contact your main admin.
          </p>
        </form>
      </div>
    </div>
  );
}
