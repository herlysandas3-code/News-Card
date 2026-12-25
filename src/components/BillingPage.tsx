import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Check,
  CreditCard,
  Crown,
  Download,
  Info,
  Lock,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { AuthContext, BillingData, Invoice, Notify, Plan } from "../types";
import { ApiError, api } from "../lib/api";
import { fmtDate, fmtDateTime, limitPercent, money, usageLabel } from "../lib/format";
import { ConfirmDialog, Modal, Segmented, Spinner, StatusBadge } from "./ui";

interface Props {
  ctx: AuthContext;
  refreshSession: () => Promise<void>;
  notify: Notify;
  initialCycle?: "monthly" | "yearly";
}

function InvoiceIcon() {
  return <ReceiptText size={15} />;
}

export default function BillingPage({ ctx, refreshSession, notify, initialCycle = "monthly" }: Props) {
  const [billing, setBilling] = useState<BillingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cycle, setCycle] = useState<"monthly" | "yearly">(initialCycle);
  const [checkout, setCheckout] = useState<Plan | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmName, setConfirmName] = useState(ctx.user.name);

  const isOwner = ctx.user.role === "owner";

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.billing();
      setBilling(data);
      if (data.subscription?.billingCycle === "yearly" || data.tenant.billingCycle === "yearly") setCycle("yearly");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load billing.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const currentPlan = billing?.plan || ctx.plan;
  const tenant = billing?.tenant || ctx.tenant;
  const usage = billing?.usage || ctx.usage;
  const invoices: Invoice[] = billing?.invoices || [];

  const saving = useMemo(() => {
    if (!billing) return [] as { id: string; save: number }[];
    return billing.plans.map((p) => ({ id: p.id, save: Math.max(0, p.priceMonthly * 12 - p.priceYearly) }));
  }, [billing]);

  const runSubscribe = async () => {
    if (!checkout || busy) return;
    setBusy(true);
    try {
      const res = await api.subscribe(checkout.id, checkout.id === "starter" ? "monthly" : cycle);
      setBilling(res);
      await refreshSession();
      setCheckout(null);
      notify(res.message || "Plan updated.", "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not change the plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const runCancel = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.cancelPlan();
      setBilling(res);
      await refreshSession();
      setCancelOpen(false);
      notify(res.message || "Plan canceled at period end.", "info");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not cancel the plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const runResume = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.resumePlan();
      setBilling(res);
      await refreshSession();
      notify(res.message || "Plan resumed.", "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not resume the plan.", "error");
    } finally {
      setBusy(false);
    }
  };

  const planAction = (plan: Plan) => {
    if (!billing || !currentPlan) return null;
    if (plan.id === currentPlan.id) {
      if (billing.status === "trialing" && plan.priceMonthly > 0) {
        return { label: `Activate ${plan.name} · ${money(cycle === "yearly" ? plan.priceYearly : plan.priceMonthly)}`, kind: "primary", disabled: !isOwner, onClick: () => setCheckout(plan) };
      }
      if (billing.status === "trialing" && plan.id === "starter") return { label: "Current trial plan", kind: "ghost", disabled: true, onClick: () => {} };
      return { label: "Current plan", kind: "ghost", disabled: true, onClick: () => {} };
    }
    const upgrading = plan.priceMonthly > currentPlan.priceMonthly;
    const onClick = () => setCheckout(plan);
    return {
      label: plan.priceMonthly === 0 ? "Switch to Starter" : `${upgrading ? "Upgrade to" : "Switch to"} ${plan.name}`,
      kind: upgrading ? "primary" : "outline",
      disabled: !isOwner,
      onClick,
      icon: upgrading ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />,
    };
  };

  if (loading && !billing) {
    return (
      <div className="page">
        <div className="page-loader"><Spinner size={22} label="Loading plan and invoices…" /></div>
      </div>
    );
  }

  if (error && !billing) {
    return (
      <div className="page">
        <div className="empty-state">
          <h3>Could not load billing</h3>
          <p>{error}</p>
          <button className="btn btn-primary" onClick={() => void load()}>Try again</button>
        </div>
      </div>
    );
  }

  if (!billing || !currentPlan || !tenant) return null;

  const renewDate = tenant.cancelAtPeriodEnd ? tenant.currentPeriodEnd : tenant.currentPeriodEnd;
  const checkoutAmount = checkout ? (checkout.id === "starter" ? 0 : cycle === "yearly" ? checkout.priceYearly : checkout.priceMonthly) : 0;
  const checkoutSaving = checkout ? Math.max(0, checkout.priceMonthly * 12 - checkout.priceYearly) : 0;

  return (
    <div className="page billing-page">
      <header className="page-head">
        <div>
          <span className="overline">Subscription</span>
          <h1>Plan &amp; billing</h1>
          <p>Manage your workspace plan, check usage and view invoices.</p>
        </div>
        <div className="demo-billing-pill"><Info size={14} /> Demo billing · no real card is charged</div>
      </header>

      {billing.status === "trialing" && tenant.trialEndsAt && (
        <div className="inline-alert info">
          <CalendarClock size={17} />
          <span>
            <b>Trial active.</b> You are exploring the {currentPlan.name} plan until {fmtDate(tenant.trialEndsAt)}. Activate a paid plan before then to keep these limits.
          </span>
        </div>
      )}
      {tenant.cancelAtPeriodEnd && (
        <div className="inline-alert warn">
          <CalendarClock size={17} />
          <span>
            <b>Your plan is canceling.</b> You keep {currentPlan.name} access until {fmtDate(tenant.currentPeriodEnd)}. After that the workspace moves to Starter.
          </span>
          <button className="btn btn-outline btn-sm" onClick={() => void runResume()} disabled={!isOwner || busy}>Resume plan</button>
        </div>
      )}
      {!isOwner && (
        <div className="inline-alert info">
          <Lock size={16} />
          <span>You are a team editor. Only workspace owners can change the plan or billing cycle.</span>
        </div>
      )}

      <section className="current-plan-card">
        <div className="current-plan-main">
          <div className="plan-emblem"><Crown size={22} /></div>
          <div>
            <div className="current-plan-title">
              <h2>{currentPlan.name} plan</h2>
              <StatusBadge status={billing.status} />
            </div>
            <p>{currentPlan.tagline}</p>
            <div className="current-plan-pricing">
              <b>{money(cycle === "yearly" ? currentPlan.priceYearly : currentPlan.priceMonthly)}</b>
              <span>/ {cycle === "yearly" ? "year" : "month"}{currentPlan.priceMonthly === 0 ? " · free forever" : ""}</span>
            </div>
          </div>
        </div>
        <div className="current-plan-side">
          <div className="renew-box">
            <span>{tenant.cancelAtPeriodEnd ? "Access ends" : billing.status === "trialing" ? "Trial ends" : tenant.currentPeriodEnd ? "Next renewal" : "Billing"}</span>
            <b>{tenant.currentPeriodEnd ? fmtDate(tenant.currentPeriodEnd) : tenant.trialEndsAt ? fmtDate(tenant.trialEndsAt) : "No renewal — free plan"}</b>
            {billing.status === "trialing" && currentPlan.priceMonthly > 0 && (
              <button className="btn btn-primary btn-sm" onClick={() => setCheckout(currentPlan)} disabled={!isOwner}>Activate {currentPlan.name}</button>
            )}
          </div>
          {currentPlan.priceMonthly > 0 && !tenant.cancelAtPeriodEnd && (
            <button className="link-btn danger-link" onClick={() => setCancelOpen(true)} disabled={!isOwner}>Cancel plan</button>
          )}
        </div>
      </section>

      <section className="usage-cards">
        <div className="usage-card">
          <div className="usage-card-head"><span>Saved projects</span><b>{usageLabel(usage?.projects ?? 0, currentPlan.maxProjects)}</b></div>
          <div className="usage-bar"><span style={{ width: `${limitPercent(usage?.projects ?? 0, currentPlan.maxProjects)}%` }} /></div>
          <small>{currentPlan.maxProjects === -1 ? "Unlimited projects on this plan" : `${Math.max(0, currentPlan.maxProjects - (usage?.projects ?? 0))} remaining`}</small>
        </div>
        <div className="usage-card">
          <div className="usage-card-head"><span>Exports this month</span><b>{usageLabel(usage?.exportsThisMonth ?? 0, currentPlan.maxExports)}</b></div>
          <div className="usage-bar"><span style={{ width: `${limitPercent(usage?.exportsThisMonth ?? 0, currentPlan.maxExports)}%` }} /></div>
          <small>Resets on the 1st of each month</small>
        </div>
        <div className="usage-card">
          <div className="usage-card-head"><span>Team seats</span><b>{usageLabel(usage?.members ?? 0, currentPlan.maxMembers)}</b></div>
          <div className="usage-bar"><span style={{ width: `${limitPercent(usage?.members ?? 0, currentPlan.maxMembers)}%` }} /></div>
          <small>{currentPlan.watermark ? "Exports include the NewsForge mark" : "No watermark on exports"}</small>
        </div>
      </section>

      <section className="plans-section">
        <div className="plans-head">
          <div>
            <h2>Choose the right plan</h2>
            <p>Change or cancel at any time. Prices are in USD.</p>
          </div>
          <div className="cycle-switch">
            <Segmented
              value={cycle}
              options={[
                { value: "monthly" as const, label: "Monthly" },
                { value: "yearly" as const, label: "Yearly · save up to 20%" },
              ]}
              onChange={(v) => setCycle(v)}
            />
          </div>
        </div>
        <div className="plan-grid">
          {billing.plans.map((plan) => {
            const isCurrent = plan.id === currentPlan.id;
            const action = planAction(plan);
            const save = saving.find((s) => s.id === plan.id)?.save || 0;
            const price = cycle === "yearly" ? plan.priceYearly : plan.priceMonthly;
            return (
              <article key={plan.id} className={`plan-card ${plan.highlight ? "featured" : ""} ${isCurrent ? "current" : ""}`}>
                {plan.highlight && <span className="plan-ribbon">Most popular</span>}
                {isCurrent && <span className="plan-current-tag"><Check size={12} /> Your plan</span>}
                <div className="plan-card-head">
                  <h3>{plan.name}</h3>
                  <p>{plan.tagline}</p>
                </div>
                <div className="plan-price">
                  <b>{money(price)}</b>
                  <span>/ {cycle === "yearly" ? "year" : "month"}</span>
                </div>
                <div className="plan-price-sub">
                  {plan.priceMonthly === 0
                    ? "Free forever · no card needed"
                    : cycle === "yearly" && save > 0
                      ? `${money(plan.priceYearly / 12)}/mo billed yearly · save ${money(save)}`
                      : `Billed monthly · switch to yearly and save ${money(save)}`}
                </div>
                <button
                  className={`btn btn-${action?.kind || "outline"} btn-block ${action?.disabled ? "is-disabled" : ""}`}
                  disabled={action?.disabled || busy}
                  onClick={() => action?.onClick()}
                  title={!isOwner ? "Only workspace owners can change the plan" : undefined}
                >
                  {action?.icon}
                  {action?.label}
                </button>
                <div className="plan-divider" />
                <ul className="plan-features">
                  {plan.features.map((f) => (
                    <li key={f}><Check size={14} /> <span>{f}</span></li>
                  ))}
                </ul>
                <div className="plan-footnote">
                  {plan.maxProjects === -1 ? "Unlimited" : plan.maxProjects} projects · {plan.maxExports === -1 ? "Unlimited" : plan.maxExports} exports/mo · {plan.maxResolution}px max
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="invoices-card">
        <div className="invoices-head">
          <div>
            <h3><InvoiceIcon /> Billing history</h3>
            <p>Demo invoices for your workspace. Paid amounts are simulated.</p>
          </div>
          <span className="invoice-count">{invoices.length} invoice{invoices.length === 1 ? "" : "s"}</span>
        </div>
        {invoices.length === 0 ? (
          <div className="mini-empty">No invoices yet. Your invoices will appear here after you switch to a paid plan.</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Billing</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td><code className="invoice-no">{inv.number}</code></td>
                    <td>{fmtDate(inv.createdAt)}</td>
                    <td>{inv.description}</td>
                    <td className="capitalize">{inv.cycle}</td>
                    <td className="num">{money(inv.amount)}</td>
                    <td><span className="paid-badge"><Check size={12} /> {inv.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {checkout && (
        <Modal
          title={checkout.priceMonthly === 0 ? "Switch to Starter" : `Checkout · ${checkout.name}`}
          subtitle={checkout.priceMonthly === 0 ? "Confirm your plan change" : "Demo checkout — this does not charge a real card."}
          onClose={() => !busy && setCheckout(null)}
          locked={busy}
          size="md"
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setCheckout(null)} disabled={busy}>Cancel</button>
              <button className="btn btn-primary btn-lg" onClick={() => void runSubscribe()} disabled={busy || (checkout.priceMonthly > 0 && !isOwner)}>
                {busy ? <Spinner size={16} /> : checkout.priceMonthly === 0 ? <ArrowDownRight size={16} /> : <Lock size={16} />}
                {checkout.priceMonthly === 0 ? "Switch to Starter" : `Activate ${checkout.name} · ${money(checkoutAmount)} (demo)`}
              </button>
            </>
          }
        >
          <div className="checkout-box">
            <div className="checkout-plan">
              <span className="plan-emblem small"><BadgeCheck size={18} /></span>
              <div>
                <b>{checkout.name} plan</b>
                <small>{checkout.tagline}</small>
              </div>
              <strong>{checkout.priceMonthly === 0 ? "Free" : `${money(checkoutAmount)} / ${cycle === "yearly" ? "year" : "month"}`}</strong>
            </div>
            {checkout.priceMonthly > 0 && (
              <>
                <div className="checkout-cycle">
                  <Segmented
                    value={cycle}
                    options={[
                      { value: "monthly" as const, label: `${money(checkout.priceMonthly)} monthly` },
                      { value: "yearly" as const, label: `${money(checkout.priceYearly)} yearly · save ${money(checkoutSaving)}` },
                    ]}
                    onChange={(v) => setCycle(v)}
                  />
                </div>
                <div className="demo-card">
                  <div className="demo-card-top">
                    <span><CreditCard size={16} /> Demo card</span>
                    <span className="demo-tag">TEST MODE</span>
                  </div>
                  <label className="field">
                    <span>Name on card</span>
                    <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} maxLength={60} />
                  </label>
                  <div className="card-row">
                    <label className="field"><span>Card number</span><input value="4242 4242 4242 4242" readOnly /></label>
                    <label className="field small"><span>Expiry</span><input value="12 / 29" readOnly /></label>
                    <label className="field tiny"><span>CVC</span><input value="123" readOnly /></label>
                  </div>
                  <p className="field-hint"><ShieldCheck size={13} /> This is a demo card. No payment network is contacted and no money moves.</p>
                </div>
                <div className="checkout-summary">
                  <div><span>{checkout.name} · {cycle === "yearly" ? "Yearly" : "Monthly"}</span><b>{money(checkoutAmount)}</b></div>
                  <div><span>Tax (demo)</span><b>$0</b></div>
                  <div className="total"><span>Due today</span><b>{money(checkoutAmount)}</b></div>
                </div>
              </>
            )}
            {checkout.priceMonthly === 0 && (
              <div className="inline-alert info">
                <Info size={17} />
                <span>
                  Starter includes up to 720p exports, {checkout.maxProjects} projects, {checkout.maxExports} exports per month and {checkout.maxMembers} seat. Exports include the NewsForge mark. You keep existing files and exports.
                </span>
              </div>
            )}
          </div>
        </Modal>
      )}

      {cancelOpen && (
        <ConfirmDialog
          title={`Cancel ${currentPlan.name} plan?`}
          message={
            <>
              <p>You keep the {currentPlan.name} plan until <b>{fmtDate(tenant.currentPeriodEnd)}</b>. After that the workspace moves to the Starter plan and limits change.</p>
              <p>You can resume the plan any time before it ends.</p>
            </>
          }
          confirmLabel="Cancel plan"
          cancelLabel="Keep plan"
          danger
          busy={busy}
          onConfirm={() => void runCancel()}
          onCancel={() => setCancelOpen(false)}
        />
      )}
    </div>
  );
}

void fmtDateTime;
void usageLabel;
void X;
void Sparkles;
void Download;
