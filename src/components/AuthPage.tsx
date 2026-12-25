import React, { useState } from "react";
import { ArrowRight, Building2, Check, Eye, EyeOff, Lock, Mail, ShieldCheck, User, Clapperboard, Sparkles, Radio, MonitorPlay } from "lucide-react";
import { api, ApiError, tokenStore } from "../lib/api";
import type { AuthContext } from "../types";
import { BrandMark, Spinner } from "./ui";

export default function AuthPage({ onAuth, notice }: { onAuth: (ctx: AuthContext) => void; notice?: string }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(notice || "");
  const [busy, setBusy] = useState<"" | "form" | "demo" | "admin">("");
  const [showDemo, setShowDemo] = useState(false);

  const switchMode = (next: "login" | "signup") => {
    setMode(next);
    setError("");
  };

  const finish = (data: AuthContext & { token: string }) => {
    tokenStore.set(data.token);
    onAuth(data);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    if (mode === "signup") {
      if (name.trim().length < 2) return setError("Enter your full name.");
      if (workspace.trim().length < 2) return setError("Enter a workspace or channel name.");
      if (password.length < 8) return setError("Use at least 8 characters for your password.");
    }
    setBusy("form");
    try {
      const data =
        mode === "login"
          ? await api.login(email.trim(), password)
          : await api.register({ name: name.trim(), email: email.trim(), password, workspace: workspace.trim() });
      finish(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy("");
    }
  };

  const quickLogin = async (kind: "demo" | "admin") => {
    setError("");
    setBusy(kind);
    try {
      const data =
        kind === "demo"
          ? await api.login("demo@newsforge.app", "Demo@12345")
          : await api.login("admin@newsforge.app", "Admin@12345");
      finish(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Demo login failed. Try again.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-showcase">
        <div className="auth-glow auth-glow-a" />
        <div className="auth-glow auth-glow-b" />
        <header className="auth-brand">
          <BrandMark size={40} />
          <div>
            <b>NewsForge</b>
            <span>Studio</span>
          </div>
        </header>

        <div className="showcase-copy">
          <span className="eyebrow"><Radio size={13} /> Broadcast news video editor</span>
          <h1>Your newsroom,<br /><em>ready to air.</em></h1>
          <p>Import footage, add channel branding, scrolling tickers, lower thirds, intros, ads and a live IP clock. Then export in the format your audience needs.</p>
        </div>

        <div className="showcase-stage-wrap" aria-hidden="true">
          <div className="showcase-stage">
            <div className="showcase-orb" />
            <div className="showcase-slash s1" />
            <div className="showcase-slash s2" />
            <div className="showcase-grid" />
            <div className="showcase-logo">
              <span className="showcase-badge">MN</span>
              <span className="showcase-channel">Metro News 24<small>LIVE FROM THE NEWSROOM</small></span>
            </div>
            <div className="showcase-onair"><i /> ON AIR</div>
            <div className="showcase-dots"><i /><i /><i /><i /><i /></div>
            <div className="showcase-kicker">SPECIAL REPORT</div>
            <div className="showcase-title">The Evening Brief</div>
            <div className="showcase-rule" />
            <div className="showcase-sub">Top stories, live from the newsroom.</div>
            <div className="showcase-ad"><small>SPONSORED</small><b>YOUR AD<br />HERE</b></div>
            <div className="showcase-lt">
              <i />
              <div>
                <small>METRO NEWS 24</small>
                <b>Maya Chen</b>
                <p>Senior Correspondent · Live from the newsroom</p>
              </div>
            </div>
            <div className="showcase-clock">18:42:07<small>THU DEC 25 2026</small></div>
            <div className="showcase-ticker">
              <span>BREAKING</span>
              <div>Markets rally as tech shares climb&nbsp;&nbsp;◆&nbsp;&nbsp;Weather alert issued for coastal districts&nbsp;&nbsp;◆&nbsp;&nbsp;City clinches a late winner</div>
            </div>
          </div>
          <div className="showcase-caption"><span><i /> Live preview</span><span>1920 × 1080 · 30 fps</span></div>
        </div>

        <div className="auth-features">
          <span><Clapperboard size={16} /> Video import & trim</span>
          <span><MonitorPlay size={16} /> 6 export formats</span>
          <span><Sparkles size={16} /> Logo effects, ticker & lower thirds</span>
          <span><ShieldCheck size={16} /> Separate workspaces</span>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-tabs">
            <button type="button" className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>Sign in</button>
            <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => switchMode("signup")}>Create workspace</button>
          </div>

          <div className="auth-heading">
            <h2>{mode === "login" ? "Welcome back to the studio" : "Set up your newsroom"}</h2>
            <p>{mode === "login" ? "Sign in to open your workspace, projects and exports." : "Create a workspace for your channel. Your team and projects stay private to it."}</p>
          </div>

          {error && <div className="form-error" role="alert">{error}</div>}

          <form onSubmit={submit} className="auth-form">
            {mode === "signup" && (
              <>
                <label className="field">
                  <span>Workspace or channel name</span>
                  <div className="input-wrap">
                    <Building2 size={16} />
                    <input value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="e.g. Northstar News" autoComplete="organization" />
                  </div>
                </label>
                <label className="field">
                  <span>Your full name</span>
                  <div className="input-wrap">
                    <User size={16} />
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Alex Morgan" autoComplete="name" />
                  </div>
                </label>
              </>
            )}
            <label className="field">
              <span>Work email</span>
              <div className="input-wrap">
                <Mail size={16} />
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@newsroom.com" autoComplete="email" />
              </div>
            </label>
            <label className="field">
              <span>Password</span>
              <div className="input-wrap">
                <Lock size={16} />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === "signup" ? "At least 8 characters" : "Enter your password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                />
                <button type="button" className="input-action" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            {mode === "signup" && (
              <div className="trial-note">
                <Check size={15} />
                <span><b>14-day Creator trial included.</b> No card needed. Upgrade or switch plans anytime.</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-lg auth-submit" disabled={busy !== ""}>
              {busy === "form" ? <Spinner size={17} /> : <ArrowRight size={17} />}
              {mode === "login" ? "Sign in to studio" : "Create workspace & start trial"}
            </button>
          </form>

          <div className="auth-divider"><span>or explore the demo</span></div>

          <div className="demo-row">
            <button type="button" className="btn btn-outline demo-btn" onClick={() => quickLogin("demo")} disabled={busy !== ""}>
              {busy === "demo" ? <Spinner size={16} /> : <Clapperboard size={16} />}
              <span><b>Demo workspace</b><small>Metro News 24 · owner</small></span>
            </button>
            <button type="button" className="btn btn-outline demo-btn" onClick={() => quickLogin("admin")} disabled={busy !== ""}>
              {busy === "admin" ? <Spinner size={16} /> : <ShieldCheck size={16} />}
              <span><b>Super admin</b><small>Platform control panel</small></span>
            </button>
          </div>

          <button type="button" className="link-btn demo-creds-toggle" onClick={() => setShowDemo((v) => !v)}>
            {showDemo ? "Hide demo credentials" : "Show demo credentials"}
          </button>
          {showDemo && (
            <div className="demo-creds">
              <div><b>Workspace owner</b><code>demo@newsforge.app</code><code>Demo@12345</code></div>
              <div><b>Team editor</b><code>producer@newsforge.app</code><code>Demo@12345</code></div>
              <div><b>Super admin</b><code>admin@newsforge.app</code><code>Admin@12345</code></div>
              <p>Demo credentials only. Do not use real passwords here.</p>
            </div>
          )}
        </div>
        <p className="auth-foot">Secure sessions · Workspace data stays private · Demo billing does not charge real cards</p>
      </section>
    </div>
  );
}
