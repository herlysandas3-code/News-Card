import React, { useEffect, useState } from "react";
import { Crown, Info, Lock, Mail, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import type { AuthContext, Notify, TeamMember } from "../types";
import { ApiError, api } from "../lib/api";
import { fmtDate, initials, limitPercent, relativeTime, usageLabel } from "../lib/format";
import { ConfirmDialog, Modal, Spinner } from "./ui";

interface Props {
  ctx: AuthContext;
  refreshSession: () => Promise<void>;
  notify: Notify;
  onOpenBilling: () => void;
}

export default function TeamPage({ ctx, refreshSession, notify, onOpenBilling }: Props) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [limit, setLimit] = useState(1);
  const [planName, setPlanName] = useState(ctx.plan?.name || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "editor" });
  const [formError, setFormError] = useState("");

  const isOwner = ctx.user.role === "owner";
  const tenantName = ctx.tenant?.name || "your workspace";

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.team();
      setMembers(res.members);
      setLimit(res.limit);
      setPlanName(res.planName);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the team.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const atLimit = limit !== -1 && members.length >= limit;

  const openAdd = () => {
    if (atLimit) {
      notify(`Your ${planName} plan includes ${limit} seat${limit === 1 ? "" : "s"}. Upgrade to add more people.`, "error");
      return;
    }
    setForm({ name: "", email: "", password: "", role: "editor" });
    setFormError("");
    setAddOpen(true);
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFormError("");
    if (form.name.trim().length < 2) return setFormError("Enter the team member's name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setFormError("Enter a valid email address.");
    if (form.password.length < 8) return setFormError("Use at least 8 characters for the temporary password.");
    setBusy(true);
    try {
      const res = await api.addMember({ name: form.name.trim(), email: form.email.trim(), password: form.password, role: form.role });
      setMembers(res.members);
      setLimit(res.limit);
      setPlanName(res.planName);
      await refreshSession();
      setAddOpen(false);
      notify(`${form.name.trim()} can now sign in with ${form.email.trim()}.`, "success");
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not add the team member.");
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (member: TeamMember, role: string) => {
    if (!isOwner || rowBusy) return;
    setRowBusy(member.id);
    try {
      const res = await api.updateMemberRole(member.id, role);
      setMembers(res.members);
      await refreshSession();
      notify(`${member.name} is now ${role === "owner" ? "an owner" : "an editor"}.`, "success");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not change the role.", "error");
    } finally {
      setRowBusy(null);
    }
  };

  const removeMember = async () => {
    if (!removeTarget || busy) return;
    setBusy(true);
    setRowBusy(removeTarget.id);
    try {
      const res = await api.removeMember(removeTarget.id);
      setMembers(res.members);
      setLimit(res.limit);
      setPlanName(res.planName);
      await refreshSession();
      notify(`${removeTarget.name} was removed from ${tenantName}.`, "info");
      setRemoveTarget(null);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not remove the team member.", "error");
    } finally {
      setBusy(false);
      setRowBusy(null);
    }
  };

  return (
    <div className="page team-page">
      <header className="page-head">
        <div>
          <span className="overline">Workspace access</span>
          <h1>Team</h1>
          <p>Invite producers and editors to {tenantName}. Everyone here shares projects, exports and billing.</p>
        </div>
        {isOwner ? (
          <button className={`btn btn-primary btn-lg ${atLimit ? "is-limited" : ""}`} onClick={openAdd}>
            <UserPlus size={17} /> Add team member
          </button>
        ) : (
          <span className="role-note"><Lock size={14} /> Editor access · ask an owner for changes</span>
        )}
      </header>

      <div className="usage-strip">
        <div className="usage-strip-info">
          <b>{usageLabel(members.length, limit)}</b>
          <span>team seats used on the {planName || "current"} plan</span>
        </div>
        <div className="usage-bar"><span style={{ width: `${limitPercent(members.length, limit)}%` }} /></div>
        <button className="link-btn" onClick={onOpenBilling}>Manage seats</button>
      </div>

      {atLimit && isOwner && (
        <div className="inline-alert info">
          <Info size={17} />
          <span>All {limit === -1 ? "seats" : `${limit} seat${limit === 1 ? "" : "s"}`} on the {planName} plan are in use. Upgrade the plan to invite more people.</span>
          <button className="btn btn-outline btn-sm" onClick={onOpenBilling}>See plans</button>
        </div>
      )}

      {error ? (
        <div className="empty-state">
          <h3>Could not load the team</h3>
          <p>{error}</p>
          <button className="btn btn-primary" onClick={() => void load()}>Try again</button>
        </div>
      ) : (
        <div className="team-layout">
          <section className="team-card">
            <div className="team-head">
              <h3><Users size={17} /> Members <span>{members.length}</span></h3>
              <p>Sign-in accounts that can open the {tenantName} workspace.</p>
            </div>
            {loading ? (
              <div className="page-loader"><Spinner size={20} label="Loading team…" /></div>
            ) : (
              <div className="team-list">
                {members.map((m) => {
                  const isSelf = m.id === ctx.user.id;
                  return (
                    <div key={m.id} className="team-row">
                      <span className={`avatar ${m.role === "owner" ? "owner" : "editor"}`}>{initials(m.name)}</span>
                      <div className="team-person">
                        <b>{m.name} {isSelf && <em>You</em>}</b>
                        <span><Mail size={12} /> {m.email}</span>
                      </div>
                      <div className="team-meta">
                        <span>Joined {fmtDate(m.createdAt)}</span>
                        <small>{m.lastLoginAt ? `Last active ${relativeTime(m.lastLoginAt)}` : "Has not signed in yet"}</small>
                      </div>
                      <div className="team-role">
                        {isOwner && !isSelf ? (
                          <select value={m.role} onChange={(e) => void changeRole(m, e.target.value)} disabled={rowBusy === m.id} aria-label={`Role for ${m.name}`}>
                            <option value="editor">Editor</option>
                            <option value="owner">Owner</option>
                          </select>
                        ) : (
                          <span className={`role-badge ${m.role}`}>{m.role === "owner" ? <Crown size={12} /> : <ShieldCheck size={12} />}{m.role === "owner" ? "Owner" : "Editor"}</span>
                        )}
                      </div>
                      <div className="team-row-action">
                        {isOwner && !isSelf ? (
                          <button className="icon-btn danger" title={`Remove ${m.name}`} onClick={() => setRemoveTarget(m)} disabled={rowBusy === m.id}>
                            {rowBusy === m.id ? <Spinner size={15} /> : <Trash2 size={16} />}
                          </button>
                        ) : (
                          <span className="icon-btn placeholder" aria-hidden="true"><Trash2 size={16} /></span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="team-info">
            <div className="info-panel">
              <span className="info-panel-icon"><ShieldCheck size={20} /></span>
              <h3>Private by workspace</h3>
              <p>Each workspace has its own projects, uploads, exports, invoices and team. Accounts from other workspaces cannot see this data.</p>
            </div>
            <div className="info-panel">
              <span className="info-panel-icon accent"><Crown size={20} /></span>
              <h3>Owner vs editor</h3>
              <p><b>Owners</b> manage the plan, billing, team and branding. <b>Editors</b> can import media, edit projects, export and download files.</p>
            </div>
            <div className="info-panel">
              <span className="info-panel-icon blue"><UserPlus size={20} /></span>
              <h3>Adding people</h3>
              <p>An owner creates a member with a temporary password. The member signs in at the normal login screen and lands in this workspace.</p>
            </div>
          </aside>
        </div>
      )}

      {addOpen && (
        <Modal
          title="Add a team member"
          subtitle={`Invite someone to ${tenantName}. They sign in with the email and password you set here.`}
          onClose={() => !busy && setAddOpen(false)}
          locked={busy}
          size="md"
        >
          <form className="add-member-form" onSubmit={addMember}>
            {formError && <div className="form-error">{formError}</div>}
            <label className="field">
              <span>Full name</span>
              <div className="input-wrap"><UserPlus size={16} /><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Taylor Kim" autoComplete="off" /></div>
            </label>
            <label className="field">
              <span>Work email</span>
              <div className="input-wrap"><Mail size={16} /><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="taylor@newsroom.com" autoComplete="off" /></div>
            </label>
            <label className="field">
              <span>Temporary password</span>
              <div className="input-wrap"><Lock size={16} /><input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 8 characters" autoComplete="new-password" /></div>
              <small className="field-hint">Share this password with the member. They can use it to sign in right away.</small>
            </label>
            <label className="field">
              <span>Role</span>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="editor">Editor — edit projects, export, download</option>
                <option value="owner">Owner — also manage team, plan and billing</option>
              </select>
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setAddOpen(false)} disabled={busy}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? <Spinner size={16} /> : <UserPlus size={16} />}
                Add member
              </button>
            </div>
          </form>
        </Modal>
      )}

      {removeTarget && (
        <ConfirmDialog
          title={`Remove ${removeTarget.name}?`}
          message={<>They will lose access to the <b>{tenantName}</b> workspace immediately. Their projects and exports stay in the workspace.</>}
          confirmLabel="Remove member"
          danger
          busy={busy}
          onConfirm={() => void removeMember()}
          onCancel={() => setRemoveTarget(null)}
        />
      )}
    </div>
  );
}
