import React, { useEffect, useMemo, useState } from "react";
import {
  Ban,
  Building2,
  CalendarPlus,
  Check,
  DollarSign,
  Film,
  LayoutDashboard,
  LogOut,
  Pencil,
  PlayCircle,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tags,
  Trash2,
  Users,
} from "lucide-react";
import type { AdminStats, AdminTenant, AuthContext, Notify, Plan } from "../types";
import { ApiError, api } from "../lib/api";
import { fmtDate, fmtDateTime, money } from "../lib/format";
import { BrandMark, ConfirmDialog, Modal, Segmented, Spinner, StatusBadge, ToastHost, Toggle, useToasts } from "./ui";

type AdminTab = "overview" | "workspaces" | "plans";

const NAV: { id: AdminTab; label: string; icon: React.ComponentType<{ size?: number | string }> }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "workspaces", label: "Workspaces", icon: Building2 },
  { id: "plans", label: "Plans", icon: Tags },
];

function MiniBars({ data, accent = false }: { data: { label: string; count: number }[]; accent?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className={`mini-bars ${accent ? "accent" : ""}`}>
      {data.map((d) => (
        <div key={d.label} className="bar-col">
          <span className="bar-val">{d.count}</span>
          <div className="bar-track"><i style={{ height: `${d.count === 0 ? 3 : Math.max(8, (d.count / max) * 100)}%` }} /></div>
          <small>{d.label}</small>
        </div>
      ))}
    </div>
  );
}

function ManageTenantModal({
  tenant,
  plans,
  onClose,
  onSaved,
  onDeleted,
  notify,
}: {
  tenant: AdminTenant;
  plans: Plan[];
  onClose: () => void;
  onSaved: (tenant: AdminTenant) => void;
  onDeleted: () => void;
  notify: Notify;
}) {
  const [planId, setPlanId] = useState(tenant.planId);
  const [status, setStatus] = useState(tenant.subscriptionStatus === "trialing" ? "trialing" : "active");
  const [cycle, setCycle] = useState(tenant.billingCycle === "yearly" ? "yearly" : "monthly");
  const [suspended, setSuspended] = useState(tenant.suspended);
  const [busy, setBusy] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = async () => {
    if (busy) return;
    setBusy("save");
    try {
      const res = await api.adminUpdateTenant(tenant.id, { planId, subscriptionStatus: status, billingCycle: cycle, suspended });
      notify(res.message || "Workspace updated.", "success");
      onSaved(res.tenant);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not update the workspace.", "error");
    } finally {
      setBusy("");
    }
  };

  const extend = async (days: number) => {
    if (busy) return;
    setBusy("trial");
    try {
      const res = await api.adminUpdateTenant(tenant.id, { extendTrialDays: days, planId, billingCycle: cycle, suspended });
      notify(`Trial extended by ${days} days.`, "success");
      onSaved(res.tenant);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not extend the trial.", "error");
    } finally {
      setBusy("");
    }
  };

  const quickSuspend = async () => {
    if (busy) return;
    setBusy("suspend");
    try {
      const res = await api.adminUpdateTenant(tenant.id, { suspended: !tenant.suspended });
      notify(res.tenant.suspended ? "Workspace suspended." : "Workspace reactivated.", "success");
      onSaved(res.tenant);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not change access.", "error");
    } finally {
      setBusy("");
    }
  };

  const doDelete = async () => {
    if (busy) return;
    setBusy("delete");
    try {
      await api.adminDeleteTenant(tenant.id);
      notify(`${tenant.name} was deleted.`, "info");
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not delete the workspace.", "error");
      setBusy("");
    }
  };

  return (
    <>
      <Modal
        title={tenant.name}
        subtitle={`${tenant.slug} · workspace ${tenant.id} · created ${fmtDate(tenant.createdAt)}`}
        onClose={onClose}
        locked={Boolean(busy)}
        size="lg"
        footer={
          <>
            <button className="btn btn-ghost" onClick={onClose} disabled={Boolean(busy)}>Close</button>
            <button className="btn btn-primary" onClick={() => void save()} disabled={Boolean(busy)}>
              {busy === "save" ? <Spinner size={15} /> : <Check size={15} />} Save changes
            </button>
          </>
        }
      >
        <div className="manage-tenant">
          <div className="manage-summary">
            <div><span>Status</span><StatusBadge status={tenant.suspended ? "suspended" : tenant.status} /></div>
            <div><span>Owner</span><b>{tenant.ownerName}</b><small>{tenant.ownerEmail}</small></div>
            <div><span>Plan</span><b>{tenant.planName}</b><small>{money(tenant.monthlyValue)} / month value</small></div>
            <div><span>Usage</span><b>{tenant.usage.projects} projects · {tenant.usage.exportsThisMonth} exports/mo</b><small>{tenant.usage.members} members</small></div>
          </div>

          <div className="manage-grid">
            <label className="field">
              <span>Plan</span>
              <select value={planId} onChange={(e) => setPlanId(e.target.value)}>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.priceMonthly)}/mo</option>)}
              </select>
            </label>
            <label className="field">
              <span>Subscription status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Active</option>
                <option value="trialing">Trialing</option>
                <option value="canceled">Canceled — move to Starter now</option>
              </select>
            </label>
            <label className="field">
              <span>Billing cycle</span>
              <select value={cycle} onChange={(e) => setCycle(e.target.value)}>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
            <div className="field">
              <span>Trial period</span>
              <div className="quick-row">
                <button type="button" className="mini-btn" onClick={() => void extend(7)} disabled={Boolean(busy)}><CalendarPlus size={13} /> +7 days</button>
                <button type="button" className="mini-btn" onClick={() => void extend(14)} disabled={Boolean(busy)}><CalendarPlus size={13} /> +14 days</button>
                <button type="button" className="mini-btn" onClick={() => void extend(30)} disabled={Boolean(busy)}><CalendarPlus size={13} /> +30 days</button>
              </div>
              <p className="field-hint">{status === "trialing" ? `Current trial end: ${fmtDate(tenant.trialEndsAt || tenant.currentPeriodEnd)}` : "Extending puts the workspace into a trial period."}</p>
            </div>
          </div>

          {status === "canceled" && (
            <div className="inline-alert warn"><ShieldAlert size={16} /><span>Saving with “Canceled” moves this workspace to Starter and clears its renewal date.</span></div>
          )}

          <div className="manage-access">
            <Toggle
              label={tenant.suspended ? "Workspace is suspended" : "Suspend workspace access"}
              hint={tenant.suspended ? "All members are blocked from signing in and using the API." : "Blocks every member from signing in without deleting data."}
              checked={suspended}
              onChange={(v) => setSuspended(v)}
            />
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void quickSuspend()} disabled={Boolean(busy)}>
              {busy === "suspend" ? <Spinner size={14} /> : tenant.suspended ? <PlayCircle size={15} /> : <Ban size={15} />}
              {tenant.suspended ? "Reactivate now" : "Suspend now"}
            </button>
          </div>

          <div className="manage-members">
            <div className="section-label plain">Members ({tenant.members.length})</div>
            <div className="manage-member-list">
              {tenant.members.map((m) => (
                <div key={m.email}>
                  <span className={`avatar small ${m.role === "owner" ? "owner" : "editor"}`}>{m.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                  <div><b>{m.name}</b><small>{m.email}</small></div>
                  <span className={`role-badge ${m.role}`}>{m.role}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="danger-zone">
            <div>
              <b>Delete workspace</b>
              <p>Removes the workspace, its members, projects, exports and invoices. This cannot be undone.</p>
            </div>
            <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => setConfirmDelete(true)} disabled={Boolean(busy)}>
              <Trash2 size={15} /> Delete
            </button>
          </div>
        </div>
      </Modal>

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${tenant.name}?`}
          message={<>This permanently removes <b>{tenant.name}</b>, {tenant.members.length} member account{tenant.members.length === 1 ? "" : "s"}, its projects, exported files and invoices. Type is not needed for this demo; confirm to delete.</>}
          confirmLabel="Delete workspace"
          danger
          busy={busy === "delete"}
          onConfirm={() => void doDelete()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

function EditPlanModal({ plan, onClose, onSaved, notify }: { plan: Plan; onClose: () => void; onSaved: () => void; notify: Notify }) {
  const [form, setForm] = useState({
    name: plan.name,
    tagline: plan.tagline,
    priceMonthly: plan.priceMonthly,
    priceYearly: plan.priceYearly,
    maxProjects: plan.maxProjects,
    maxExports: plan.maxExports,
    maxResolution: plan.maxResolution,
    maxRenderSeconds: plan.maxRenderSeconds,
    maxMembers: plan.maxMembers,
    watermark: plan.watermark,
    features: plan.features.join("\n"),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setNum = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value === "" ? 0 : Number(value) }));

  const save = async () => {
    if (busy) return;
    setError("");
    if (form.name.trim().length < 2) return setError("Enter a plan name.");
    if (["priceMonthly", "priceYearly", "maxProjects", "maxExports", "maxResolution", "maxRenderSeconds", "maxMembers"].some((k) => !Number.isFinite((form as any)[k]))) return setError("All numeric fields must be valid numbers.");
    setBusy(true);
    try {
      const res = await api.adminUpdatePlan(plan.id, {
        name: form.name.trim(),
        tagline: form.tagline.trim(),
        priceMonthly: form.priceMonthly,
        priceYearly: form.priceYearly,
        maxProjects: form.maxProjects,
        maxExports: form.maxExports,
        maxResolution: form.maxResolution,
        maxRenderSeconds: form.maxRenderSeconds,
        maxMembers: form.maxMembers,
        watermark: form.watermark,
        features: form.features.split("\n").map((s) => s.trim()).filter(Boolean),
      });
      notify(res.message || "Plan updated.", "success");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the plan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Edit ${plan.name} plan`}
      subtitle="Changes apply to every workspace on this plan right away."
      onClose={() => !busy && onClose()}
      locked={busy}
      size="lg"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={busy}>{busy ? <Spinner size={15} /> : <Check size={15} />} Save plan</button>
        </>
      }
    >
      <div className="edit-plan-form">
        {error && <div className="form-error">{error}</div>}
        <div className="two-col">
          <label className="field"><span>Plan name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} /></label>
          <label className="field"><span>Tagline</span><input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} maxLength={140} /></label>
        </div>
        <div className="two-col">
          <label className="field"><span>Monthly price (USD)</span><input type="number" min={0} step={1} value={form.priceMonthly} onChange={(e) => setNum("priceMonthly", e.target.value)} /></label>
          <label className="field"><span>Yearly price (USD)</span><input type="number" min={0} step={1} value={form.priceYearly} onChange={(e) => setNum("priceYearly", e.target.value)} /></label>
        </div>
        <div className="three-col">
          <label className="field"><span>Max projects</span><input type="number" min={-1} step={1} value={form.maxProjects} onChange={(e) => setNum("maxProjects", e.target.value)} /><small className="field-hint">-1 = unlimited</small></label>
          <label className="field"><span>Exports / month</span><input type="number" min={-1} step={1} value={form.maxExports} onChange={(e) => setNum("maxExports", e.target.value)} /><small className="field-hint">-1 = unlimited</small></label>
          <label className="field"><span>Max resolution (px)</span><input type="number" min={160} max={3840} step={160} value={form.maxResolution} onChange={(e) => setNum("maxResolution", e.target.value)} /><small className="field-hint">Longest side</small></label>
        </div>
        <div className="three-col">
          <label className="field"><span>Max render length (s)</span><input type="number" min={10} max={86400} step={10} value={form.maxRenderSeconds} onChange={(e) => setNum("maxRenderSeconds", e.target.value)} /></label>
          <label className="field"><span>Team seats</span><input type="number" min={1} max={500} step={1} value={form.maxMembers} onChange={(e) => setNum("maxMembers", e.target.value)} /></label>
          <div className="field">
            <span>Watermark</span>
            <Toggle label="Add NewsForge watermark" checked={form.watermark} onChange={(v) => setForm({ ...form, watermark: v })} />
          </div>
        </div>
        <label className="field">
          <span>Feature list (one per line)</span>
          <textarea rows={7} value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} />
        </label>
      </div>
    </Modal>
  );
}

export default function AdminPage({ ctx, onSignOut }: { ctx: AuthContext; onSignOut: () => void }) {
  const { toasts, notify, dismiss } = useToasts();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [tenants, setTenants] = useState<AdminTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [manageTenant, setManageTenant] = useState<AdminTenant | null>(null);
  const [editPlan, setEditPlan] = useState<Plan | null>(null);

  const load = async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [s, t] = await Promise.all([api.adminStats(), api.adminTenants()]);
      setStats(s);
      setTenants(t.tenants);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load platform data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter((t) => [t.name, t.slug, t.ownerEmail, t.ownerName, t.planName, t.id, t.status].join(" ").toLowerCase().includes(q));
  }, [tenants, search]);

  const replaceTenant = (updated: AdminTenant) => {
    setTenants((list) => list.map((t) => (t.id === updated.id ? updated : t)));
    setManageTenant(updated);
    void refreshStatsOnly();
  };

  const refreshStatsOnly = async () => {
    try {
      const s = await api.adminStats();
      setStats(s);
    } catch {}
  };

  const maxPlanTenants = Math.max(1, ...(stats?.plans.map((p) => p.tenants) || [1]));
  const plans = stats?.plans || [];

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <div className="brand-block">
          <BrandMark size={34} />
          <div className="brand-text">
          <b>NewsForge</b><span>Control panel</span>
          </div>
          <span className="admin-chip"><ShieldCheck size={13} /> Super admin</span>
        </div>
        <div className="admin-top-right">
          <button className="btn btn-outline btn-sm" onClick={() => void load(true)} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? "spin" : ""} /> Refresh
          </button>
          <div className="admin-user">
            <span className="avatar small owner">{ctx.user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
            <div><b>{ctx.user.name}</b><small>{ctx.user.email}</small></div>
          </div>
          <button className="icon-btn" title="Sign out" onClick={onSignOut}><LogOut size={18} /></button>
        </div>
      </header>

      <div className="admin-layout">
        <nav className="admin-rail" aria-label="Admin sections">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              <Icon size={19} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <main className="admin-main">
          {loading && !stats ? (
            <div className="page-loader tall"><Spinner size={24} label="Loading platform data…" /></div>
          ) : error && !stats ? (
            <div className="empty-state">
              <h3>Could not load the control panel</h3>
              <p>{error}</p>
              <button className="btn btn-primary" onClick={() => void load()}>Try again</button>
            </div>
          ) : stats ? (
            <>
              {tab === "overview" && (
                <div className="admin-page">
                  <header className="page-head">
                    <div>
                      <span className="overline">Platform overview</span>
                      <h1>Command center</h1>
                      <p>Monitor every workspace, subscription and export across NewsForge.</p>
                    </div>
                    <span className="admin-live"><i /> Live demo data</span>
                  </header>

                  <div className="admin-stats">
                    <div className="stat-card primary">
                      <span className="stat-icon"><DollarSign size={19} /></span>
                      <span className="stat-label">Monthly recurring revenue</span>
                      <b>{money(stats.totals.mrr)}</b>
                      <small>{stats.totals.activeTenants} active · {stats.totals.trialing} trialing</small>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon blue"><Building2 size={19} /></span>
                      <span className="stat-label">Workspaces</span>
                      <b>{stats.totals.tenants}</b>
                      <small>{stats.totals.suspended} suspended</small>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon green"><Film size={19} /></span>
                      <span className="stat-label">Exports this month</span>
                      <b>{stats.totals.exportsThisMonth}</b>
                      <small>{stats.totals.totalExports} all time</small>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon amber"><ReceiptText size={19} /></span>
                      <span className="stat-label">Total revenue (demo)</span>
                      <b>{money(stats.totals.totalRevenue)}</b>
                      <small>Paid invoices on record</small>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon violet"><Users size={19} /></span>
                      <span className="stat-label">User accounts</span>
                      <b>{stats.totals.totalUsers}</b>
                      <small>{stats.totals.totalProjects} saved projects</small>
                    </div>
                    <div className="stat-card">
                      <span className="stat-icon red"><ShieldAlert size={19} /></span>
                      <span className="stat-label">Trialing workspaces</span>
                      <b>{stats.totals.trialing}</b>
                      <small>{stats.totals.suspended} blocked by admin</small>
                    </div>
                  </div>

                  <div className="admin-chart-row">
                    <section className="chart-card">
                      <div className="chart-head">
                        <div><h3>Workspace growth</h3><p>New workspaces per month</p></div>
                        <span className="chart-total">{stats.months.reduce((s, m) => s + m.count, 0)} in 6 months</span>
                      </div>
                      <MiniBars data={stats.months} accent />
                    </section>
                    <section className="chart-card">
                      <div className="chart-head">
                        <div><h3>Export activity</h3><p>Exports created in the last 7 days</p></div>
                        <span className="chart-total">{stats.activity.reduce((s, d) => s + d.count, 0)} exports</span>
                      </div>
                      <MiniBars data={stats.activity} />
                    </section>
                  </div>

                  <div className="admin-two-col">
                    <section className="panel-card">
                      <div className="panel-card-head">
                        <div><h3>Plan distribution</h3><p>Workspaces and revenue by plan</p></div>
                        <button className="link-btn" onClick={() => setTab("plans")}>Manage plans</button>
                      </div>
                      <div className="plan-dist">
                        {plans.map((p) => (
                          <div key={p.id} className="dist-row">
                            <div className="dist-top"><b>{p.name}</b><span>{p.tenants} workspace{p.tenants === 1 ? "" : "s"} · {money(p.mrr)} MRR</span></div>
                            <div className="dist-bar"><span style={{ width: `${Math.max(4, (p.tenants / maxPlanTenants) * 100)}%` }} /></div>
                            <div className="dist-foot"><span>{money(p.priceMonthly)}/mo · {money(p.priceYearly)}/yr</span><span>{p.maxResolution}px max · {p.maxExports === -1 ? "unlimited" : p.maxExports} exports</span></div>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="panel-card">
                      <div className="panel-card-head">
                        <div><h3>Recent invoices</h3><p>Latest demo payments</p></div>
                      </div>
                      <div className="recent-invoices">
                        {stats.recentInvoices.map((inv) => (
                          <div key={inv.id} className="recent-invoice-row">
                            <span className="file-badge small">{inv.planId.slice(0, 3).toUpperCase()}</span>
                            <div><b>{inv.tenantName}</b><small>{inv.number} · {fmtDate(inv.createdAt)}</small></div>
                            <strong>{money(inv.amount)}</strong>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>

                  <section className="panel-card">
                    <div className="panel-card-head">
                      <div><h3>Newest workspaces</h3><p>Latest tenants created on the platform</p></div>
                      <button className="link-btn" onClick={() => setTab("workspaces")}>View all workspaces</button>
                    </div>
                    <div className="table-scroll">
                      <table className="data-table admin-table">
                        <thead><tr><th>Workspace</th><th>Owner</th><th>Plan</th><th>Status</th><th>MRR</th><th>Joined</th><th /></tr></thead>
                        <tbody>
                          {stats.recentTenants.map((t) => (
                            <tr key={t.id}>
                              <td><div className="ws-cell"><span className="ws-mark">{t.name.slice(0, 2).toUpperCase()}</span><div><b>{t.name}</b><small>{t.slug}</small></div></div></td>
                              <td><div className="owner-cell"><b>{t.ownerName}</b><small>{t.ownerEmail}</small></div></td>
                              <td><span className="plan-pill">{t.planName}</span></td>
                              <td><StatusBadge status={t.suspended ? "suspended" : t.status} /></td>
                              <td>{money(t.monthlyValue)}</td>
                              <td>{fmtDate(t.createdAt)}</td>
                              <td><button className="btn btn-outline btn-xs" onClick={() => setManageTenant(t)}>Manage</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}

              {tab === "workspaces" && (
                <div className="admin-page">
                  <header className="page-head">
                    <div>
                      <span className="overline">Tenant management</span>
                      <h1>Workspaces</h1>
                      <p>Every channel workspace on the platform. Change plans, extend trials, suspend access or delete a workspace.</p>
                    </div>
                  </header>
                  <div className="table-toolbar">
                    <div className="search-box"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search workspace, owner, plan or status…" /></div>
                    <span className="result-count">{filtered.length} of {tenants.length} workspaces</span>
                  </div>
                  <section className="panel-card table-card">
                    <div className="table-scroll">
                      <table className="data-table admin-table workspaces-table">
                        <thead>
                          <tr><th>Workspace</th><th>Owner</th><th>Plan</th><th>Status</th><th className="num">Members</th><th className="num">Projects</th><th className="num">Exports/mo</th><th className="num">MRR</th><th>Created</th><th /></tr>
                        </thead>
                        <tbody>
                          {filtered.map((t) => (
                            <tr key={t.id} className={t.suspended ? "row-suspended" : ""}>
                              <td>
                                <div className="ws-cell">
                                  <span className="ws-mark">{t.name.slice(0, 2).toUpperCase()}</span>
                                  <div><b>{t.name}</b><small>{t.slug} · {t.id}</small></div>
                                </div>
                              </td>
                              <td><div className="owner-cell"><b>{t.ownerName}</b><small>{t.ownerEmail}</small></div></td>
                              <td><span className="plan-pill">{t.planName}</span></td>
                              <td><StatusBadge status={t.suspended ? "suspended" : t.status} /></td>
                              <td className="num">{t.usage.members}</td>
                              <td className="num">{t.usage.projects}</td>
                              <td className="num">{t.usage.exportsThisMonth}</td>
                              <td className="num"><b>{money(t.monthlyValue)}</b></td>
                              <td>{fmtDate(t.createdAt)}</td>
                              <td>
                                <div className="row-actions">
                                  <button className="btn btn-outline btn-xs" onClick={() => setManageTenant(t)}><Pencil size={13} /> Manage</button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {filtered.length === 0 && (
                            <tr><td colSpan={10}><div className="mini-empty">No workspaces match “{search}”.</div></td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              )}

              {tab === "plans" && (
                <div className="admin-page">
                  <header className="page-head">
                    <div>
                      <span className="overline">Pricing &amp; limits</span>
                      <h1>Plans</h1>
                      <p>Edit prices, limits and features. Changes apply to all workspaces on each plan.</p>
                    </div>
                  </header>
                  <div className="admin-plan-grid">
                    {plans.map((p) => (
                      <article key={p.id} className={`admin-plan-card ${p.highlight ? "featured" : ""}`}>
                        <div className="admin-plan-head">
                          <div>
                            <h3>{p.name}</h3>
                            <p>{p.tagline}</p>
                          </div>
                          {p.highlight && <span className="plan-ribbon static">Most popular</span>}
                        </div>
                        <div className="admin-plan-price"><b>{money(p.priceMonthly)}</b><span>/mo</span><small>{money(p.priceYearly)}/yr</small></div>
                        <div className="admin-plan-usage">
                          <div><span>Workspaces</span><b>{p.tenants}</b></div>
                          <div><span>MRR</span><b>{money(p.mrr)}</b></div>
                        </div>
                        <div className="admin-plan-limits">
                          <span><b>{p.maxProjects === -1 ? "Unlimited" : p.maxProjects}</b> projects</span>
                          <span><b>{p.maxExports === -1 ? "Unlimited" : p.maxExports}</b> exports / mo</span>
                          <span><b>{p.maxResolution}px</b> max side</span>
                          <span><b>{p.maxRenderSeconds}s</b> render limit</span>
                          <span><b>{p.maxMembers}</b> team seat{p.maxMembers === 1 ? "" : "s"}</span>
                          <span><b>{p.watermark ? "Yes" : "No"}</b> watermark</span>
                        </div>
                        <ul className="plan-features compact">
                          {p.features.map((f) => <li key={f}><Check size={13} /> <span>{f}</span></li>)}
                        </ul>
                        <button className="btn btn-outline btn-block" onClick={() => setEditPlan(p)}><Pencil size={15} /> Edit plan</button>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </main>
      </div>

      {manageTenant && (
        <ManageTenantModal
          tenant={manageTenant}
          plans={plans}
          notify={notify}
          onClose={() => setManageTenant(null)}
          onSaved={replaceTenant}
          onDeleted={() => {
            setManageTenant(null);
            void load(true);
          }}
        />
      )}

      {editPlan && (
        <EditPlanModal
          plan={editPlan}
          notify={notify}
          onClose={() => setEditPlan(null)}
          onSaved={() => {
            setEditPlan(null);
            void load(true);
          }}
        />
      )}

      <ToastHost toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

void fmtDateTime;
void Segmented;
