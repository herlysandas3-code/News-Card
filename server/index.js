import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  ROOT,
  DATA_DIR,
  UPLOAD_DIR,
  EXPORT_DIR,
  WORK_DIR,
  db,
  seed,
  seedExports,
  getPlans,
  getPlanRow,
  serializePlan,
  serializeTenant,
  serializeInvoice,
  tenantStatus,
  normalizeTenant,
  getUsage,
  createInvoice,
  monthStartIso,
  uploadPathFor,
  newTenantId,
  fileSizeSafe,
} from "./db.js";
import { randomId, hashPassword, verifyPassword, createToken, verifyToken, slugify, isEmail, isoNow, safeJson, publicUser } from "./util.js";
import { renderProject, normalizeSettings, computeTimeline, probeMedia, ensureDemoAssets, FORMATS, QUALITIES } from "./render.js";

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

/* ------------------------------------------------------------------ */
/* Session secret + auth helpers                                       */
/* ------------------------------------------------------------------ */

function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(DATA_DIR, ".session_secret");
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  const secret = crypto.randomBytes(48).toString("hex");
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}
const SESSION_SECRET = loadSecret();

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fail = (status, code, message) => {
  throw new HttpError(status, code, message);
};
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function contextFor(user, tenantId) {
  const tenant = user.role === "superadmin" ? null : normalizeTenant(tenantId || user.tenant_id);
  const planRow = tenant ? getPlanRow(tenant.plan_id) : null;
  const plan = serializePlan(planRow);
  const usage = tenant ? getUsage(tenant.id) : null;
  return {
    user: publicUser(user),
    tenant: serializeTenant(tenant),
    plan,
    usage,
    status: tenant ? tenantStatus(tenant) : "superadmin",
    isSuperAdmin: user.role === "superadmin",
  };
}

function auth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) fail(401, "UNAUTHENTICATED", "Please sign in to continue.");
    const payload = verifyToken(token, SESSION_SECRET);
    if (!payload) fail(401, "UNAUTHENTICATED", "Your session has expired. Sign in again.");
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(payload.uid);
    if (!user) fail(401, "UNAUTHENTICATED", "Account not found. Sign in again.");
    let tenant = null;
    if (user.role !== "superadmin") {
      if (!user.tenant_id) fail(403, "TENANT_REQUIRED", "This account has no workspace.");
      tenant = normalizeTenant(user.tenant_id);
      if (!tenant) fail(401, "UNAUTHENTICATED", "Workspace not found. Sign in again.");
      if (tenant.suspended) fail(403, "WORKSPACE_SUSPENDED", "This workspace is suspended. Contact your administrator.");
    }
    req.user = user;
    req.tenant = tenant;
    next();
  } catch (err) {
    next(err);
  }
}

function requireTenant(req, res, next) {
  if (!req.tenant) return next(new HttpError(403, "TENANT_REQUIRED", "This action needs a workspace account."));
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new HttpError(403, "FORBIDDEN", "You do not have permission for this action."));
    }
    next();
  };
}
function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.role !== "superadmin") {
    return next(new HttpError(403, "FORBIDDEN", "Super admin access is required."));
  }
  next();
}

function effectivePlan(tenant) {
  const row = getPlanRow(tenant.plan_id) || getPlanRow("starter");
  return serializePlan(row);
}

function canUseUnlimited(limit) {
  return limit === -1;
}

function issueToken(user) {
  return createToken({ uid: user.id }, SESSION_SECRET);
}

/* ------------------------------------------------------------------ */
/* General middleware + static files                                   */
/* ------------------------------------------------------------------ */

app.use(express.json({ limit: "3mb" }));
app.use("/uploads", express.static(UPLOAD_DIR, { fallthrough: false, maxAge: "7d", immutable: false }));
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true, name: "NewsForge Studio API", time: new Date().toISOString() });
});

/* ------------------------------------------------------------------ */
/* Time (IP based, with a local fallback)                              */
/* ------------------------------------------------------------------ */

const PRIVATE_IP = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd]|fe80)/i;
const tzCache = new Map();

function clientIp(req) {
  const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  let ip = xff || String(req.headers["cf-connecting-ip"] || "") || req.socket?.remoteAddress || "";
  return ip.replace(/^::ffff:/, "").trim();
}

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 80) return false;
  if (!/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function maskIp(ip) {
  if (!ip) return "unknown";
  if (ip.includes(":")) return ip.split(":").slice(0, 3).join(":") + ":•••";
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.•••.•••`;
  return ip;
}

async function resolveTime(req) {
  const ip = clientIp(req);
  let timezone = null;
  let source = "local";
  let network = "Local network";
  if (ip && !PRIVATE_IP.test(ip) && ip !== "unknown") {
    const cached = tzCache.get(ip);
    if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
      timezone = cached.timezone;
      source = "ip";
      network = "Network IP";
    } else {
      try {
        const r = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, { signal: AbortSignal.timeout(2600) });
        if (r.ok) {
          const data = await r.json();
          if (isValidTimeZone(data.timezone)) {
            timezone = data.timezone;
            tzCache.set(ip, { timezone, ts: Date.now() });
            source = "ip";
            network = "Network IP";
          }
        }
      } catch {
        /* fall back below */
      }
    }
  }
  if (!timezone) {
    const hint = String(req.headers["x-timezone"] || "");
    if (isValidTimeZone(hint)) {
      timezone = hint;
      source = "device";
      network = "Local device";
    }
  }
  if (!timezone) {
    const serverTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    timezone = isValidTimeZone(serverTz) ? serverTz : "UTC";
    source = "server";
    network = "Server";
  }
  return {
    now: Date.now(),
    timezone,
    source,
    network,
    ip: maskIp(ip),
    utcOffsetMinutes: -new Date().getTimezoneOffset(),
  };
}

app.get(
  "/api/time",
  ah(async (req, res) => {
    res.json(await resolveTime(req));
  })
);

/* ------------------------------------------------------------------ */
/* Public + auth routes                                                */
/* ------------------------------------------------------------------ */

app.get("/api/public/plans", (req, res) => {
  res.json({ plans: getPlans() });
});

app.post(
  "/api/auth/register",
  ah(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const workspace = String(req.body?.workspace || "").trim();
    if (name.length < 2) fail(400, "INVALID_NAME", "Enter your full name.");
    if (!isEmail(email)) fail(400, "INVALID_EMAIL", "Enter a valid email address.");
    if (password.length < 8) fail(400, "WEAK_PASSWORD", "Use at least 8 characters for your password.");
    if (workspace.length < 2) fail(400, "INVALID_WORKSPACE", "Enter a workspace or channel name.");
    const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (exists) fail(409, "EMAIL_IN_USE", "An account already uses this email. Sign in instead.");

    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const tenantId = newTenantId();
    let slug = slugify(workspace);
    if (db.prepare("SELECT id FROM tenants WHERE slug = ?").get(slug)) slug = `${slug}-${crypto.randomBytes(3).toString("hex")}`;
    const userId = randomId();
    const trialEnds = new Date(now + 14 * day).toISOString();
    try {
      db.exec("BEGIN");
      db.prepare(
        `INSERT INTO tenants (id, name, slug, plan_id, subscription_status, billing_cycle, trial_ends_at, current_period_end, cancel_at_period_end, suspended, created_at, updated_at)
         VALUES (?, ?, ?, 'creator', 'trialing', 'monthly', ?, ?, 0, 0, ?, ?)`
      ).run(tenantId, workspace, slug, trialEnds, trialEnds, isoNow(), isoNow());
      db.prepare("INSERT INTO users (id, tenant_id, name, email, password_hash, role, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, 'owner', ?, ?)").run(
        userId, tenantId, name, email, hashPassword(password), isoNow(), isoNow()
      );
      db.prepare("INSERT INTO subscriptions (id, tenant_id, plan_id, status, billing_cycle, started_at, renews_at, cancel_at, amount, created_at) VALUES (?, ?, 'creator', 'trialing', 'monthly', ?, ?, 0, 0, ?)").run(
        randomId(), tenantId, isoNow(), trialEnds, isoNow()
      );
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    res.status(201).json({ token: issueToken(user), ...contextFor(user, tenantId) });
  })
);

app.post(
  "/api/auth/login",
  ah(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !password) fail(400, "MISSING_FIELDS", "Enter your email and password.");
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!user || !verifyPassword(password, user.password_hash)) fail(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    let tenant = null;
    if (user.role !== "superadmin") {
      tenant = normalizeTenant(user.tenant_id);
      if (!tenant) fail(403, "NO_WORKSPACE", "This account is not linked to a workspace.");
      if (tenant.suspended) fail(403, "WORKSPACE_SUSPENDED", "This workspace is suspended. Contact your administrator.");
    }
    db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(isoNow(), user.id);
    res.json({ token: issueToken(user), ...contextFor(user, user.tenant_id) });
  })
);

app.get("/api/auth/me", auth, (req, res) => {
  res.json(contextFor(req.user, req.user.tenant_id));
});

app.post("/api/auth/logout", (req, res) => {
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Billing                                                             */
/* ------------------------------------------------------------------ */

function subscriptionView(tenant) {
  const row = db.prepare("SELECT * FROM subscriptions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1").get(tenant.id);
  if (!row) {
    return {
      id: null,
      planId: tenant.plan_id,
      status: tenant.subscription_status,
      billingCycle: tenant.billing_cycle,
      startedAt: tenant.created_at,
      renewsAt: tenant.current_period_end,
      cancelAt: Boolean(tenant.cancel_at_period_end),
      amount: 0,
      createdAt: tenant.created_at,
    };
  }
  return {
    id: row.id,
    planId: row.plan_id,
    status: row.status,
    billingCycle: row.billing_cycle,
    startedAt: row.started_at,
    renewsAt: row.renews_at,
    cancelAt: Boolean(row.cancel_at),
    amount: row.amount,
    createdAt: row.created_at,
  };
}

function billingPayload(tenantId) {
  const tenant = normalizeTenant(tenantId);
  const plan = effectivePlan(tenant);
  const invoices = db.prepare("SELECT * FROM invoices WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 24").all(tenantId).map(serializeInvoice);
  const subscriptionRow = db.prepare("SELECT * FROM subscriptions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1").get(tenantId);
  const subscription = subscriptionRow
    ? {
        id: subscriptionRow.id,
        planId: subscriptionRow.plan_id,
        status: subscriptionRow.status,
        billingCycle: subscriptionRow.billing_cycle,
        startedAt: subscriptionRow.started_at,
        renewsAt: subscriptionRow.renews_at,
        cancelAt: Boolean(subscriptionRow.cancel_at),
        amount: subscriptionRow.amount,
        createdAt: subscriptionRow.created_at,
      }
    : null;
  return {
    tenant: serializeTenant(tenant),
    plan,
    status: tenantStatus(tenant),
    subscription,
    plans: getPlans(),
    invoices,
    usage: getUsage(tenantId),
  };
}

app.get("/api/billing", auth, requireTenant, (req, res) => {
  res.json(billingPayload(req.tenant.id));
});

app.post(
  "/api/billing/subscribe",
  auth,
  requireTenant,
  requireRole("owner"),
  ah(async (req, res) => {
    const tenantId = req.tenant.id;
    const planId = String(req.body?.planId || "");
    const cycle = req.body?.cycle === "yearly" ? "yearly" : "monthly";
    const planRow = getPlanRow(planId);
    if (!planRow) fail(400, "INVALID_PLAN", "Select a valid plan.");
    const plan = serializePlan(planRow);
    const now = Date.now();
    let amount = 0;
    let periodEnd = null;
    let status = "active";
    let billCycle = cycle;

    if (planId === "starter") {
      billCycle = "monthly";
      periodEnd = null;
    } else {
      amount = cycle === "yearly" ? plan.priceYearly : plan.priceMonthly;
      const days = cycle === "yearly" ? 365 : 30;
      periodEnd = new Date(now + days * 24 * 60 * 60 * 1000).toISOString();
    }

    db.prepare(
      "UPDATE tenants SET plan_id = ?, subscription_status = ?, billing_cycle = ?, trial_ends_at = NULL, current_period_end = ?, cancel_at_period_end = 0, updated_at = ? WHERE id = ?"
    ).run(planId, status, billCycle, periodEnd, isoNow(), tenantId);
    db.prepare("UPDATE subscriptions SET cancel_at = 0 WHERE tenant_id = ?").run(tenantId);
    db.prepare("UPDATE subscriptions SET status = 'ended' WHERE tenant_id = ? AND status IN ('active','trialing') AND id <> (SELECT id FROM subscriptions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1)").run(tenantId, tenantId);
    db.prepare("INSERT INTO subscriptions (id, tenant_id, plan_id, status, billing_cycle, started_at, renews_at, cancel_at, amount, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)").run(
      randomId(), tenantId, planId, status, billCycle, isoNow(), periodEnd, amount, isoNow()
    );
    const description = planId === "starter" ? "Switched to Starter plan" : `${plan.name} plan · ${billCycle === "yearly" ? "Yearly" : "Monthly"}`;
    createInvoice(tenantId, plan, billCycle, description, amount);

    res.json({ ...billingPayload(tenantId), message: planId === "starter" ? "You are now on the Starter plan." : `${plan.name} plan is active. This demo checkout did not charge a real card.` });
  })
);

app.post(
  "/api/billing/cancel",
  auth,
  requireTenant,
  requireRole("owner"),
  ah(async (req, res) => {
    const tenantId = req.tenant.id;
    const tenant = normalizeTenant(tenantId);
    if (tenant.plan_id === "starter") fail(400, "NO_SUBSCRIPTION", "The Starter plan is free and has no subscription to cancel.");
    db.prepare("UPDATE tenants SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?").run(isoNow(), tenantId);
    db.prepare("UPDATE subscriptions SET cancel_at = 1 WHERE tenant_id = ? AND status IN ('active','trialing')").run(tenantId);
    res.json({ ...billingPayload(tenantId), message: "Your plan will end at the close of the current period and move to Starter." });
  })
);

app.post(
  "/api/billing/resume",
  auth,
  requireTenant,
  requireRole("owner"),
  ah(async (req, res) => {
    const tenantId = req.tenant.id;
    db.prepare("UPDATE tenants SET cancel_at_period_end = 0, updated_at = ? WHERE id = ?").run(isoNow(), tenantId);
    db.prepare("UPDATE subscriptions SET cancel_at = 0 WHERE tenant_id = ? AND status IN ('active','trialing')").run(tenantId);
    res.json({ ...billingPayload(tenantId), message: "Your plan will renew as usual." });
  })
);

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

function projectView(row) {
  return {
    id: row.id,
    name: row.name,
    duration: row.duration,
    settings: safeJson(row.settings, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    author: row.author || undefined,
  };
}

function projectLimit(plan) {
  if (canUseUnlimited(plan.maxProjects)) return;
  const count = db.prepare("SELECT COUNT(*) AS c FROM projects WHERE tenant_id = ?").get(plan._tenantId).c;
  if (count >= plan.maxProjects) {
    fail(403, "PLAN_LIMIT", `Your ${plan.name} plan saves up to ${plan.maxProjects} projects. Delete one or upgrade to save more.`);
  }
}

app.get(
  "/api/projects",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const rows = db
      .prepare("SELECT p.*, u.name AS author FROM projects p LEFT JOIN users u ON u.id = p.user_id WHERE p.tenant_id = ? ORDER BY p.updated_at DESC")
      .all(req.tenant.id);
    res.json({ projects: rows.map(projectView), limit: effectivePlan(req.tenant).maxProjects });
  })
);

app.post(
  "/api/projects",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const plan = effectivePlan(req.tenant);
    plan._tenantId = req.tenant.id;
    projectLimit(plan);
    const name = String(req.body?.name || "Untitled bulletin").trim().slice(0, 80) || "Untitled bulletin";
    const settings = normalizeSettings(req.body?.settings || {});
    const duration = Number.isFinite(Number(req.body?.duration)) ? Math.max(0, Number(req.body.duration)) : 0;
    const id = randomId();
    db.prepare("INSERT INTO projects (id, tenant_id, user_id, name, settings, duration, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      id, req.tenant.id, req.user.id, name, JSON.stringify(settings), duration, isoNow(), isoNow()
    );
    const row = db.prepare("SELECT p.*, u.name AS author FROM projects p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?").get(id);
    res.status(201).json({ project: projectView(row), usage: getUsage(req.tenant.id), limit: plan.maxProjects });
  })
);

app.get(
  "/api/projects/:id",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const row = db.prepare("SELECT p.*, u.name AS author FROM projects p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ? AND p.tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Project not found.");
    res.json({ project: projectView(row) });
  })
);

app.put(
  "/api/projects/:id",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const row = db.prepare("SELECT * FROM projects WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Project not found.");
    const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 80) || row.name : row.name;
    const settings = req.body?.settings !== undefined ? normalizeSettings(req.body.settings) : safeJson(row.settings, {});
    const duration = req.body?.duration !== undefined && Number.isFinite(Number(req.body.duration)) ? Math.max(0, Number(req.body.duration)) : row.duration;
    db.prepare("UPDATE projects SET name = ?, settings = ?, duration = ?, updated_at = ? WHERE id = ? AND tenant_id = ?").run(name, JSON.stringify(settings), duration, isoNow(), req.params.id, req.tenant.id);
    const updated = db.prepare("SELECT p.*, u.name AS author FROM projects p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?").get(req.params.id);
    res.json({ project: projectView(updated) });
  })
);

app.delete(
  "/api/projects/:id",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const row = db.prepare("SELECT id FROM projects WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Project not found.");
    db.prepare("DELETE FROM projects WHERE id = ? AND tenant_id = ?").run(req.params.id, req.tenant.id);
    res.json({ ok: true });
  })
);

app.post(
  "/api/projects/:id/duplicate",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const plan = effectivePlan(req.tenant);
    plan._tenantId = req.tenant.id;
    projectLimit(plan);
    const row = db.prepare("SELECT * FROM projects WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Project not found.");
    const id = randomId();
    const name = `${row.name} (copy)`.slice(0, 80);
    db.prepare("INSERT INTO projects (id, tenant_id, user_id, name, settings, duration, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      id, req.tenant.id, req.user.id, name, row.settings, row.duration, isoNow(), isoNow()
    );
    const created = db.prepare("SELECT p.*, u.name AS author FROM projects p LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?").get(id);
    res.status(201).json({ project: projectView(created), usage: getUsage(req.tenant.id) });
  })
);

/* ------------------------------------------------------------------ */
/* Uploads                                                             */
/* ------------------------------------------------------------------ */

const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".m4v"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function kindFromReq(req) {
  const kind = String(req.query.kind || "video");
  return ["video", "gif", "logo", "image"].includes(kind) ? kind : "video";
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const dir = path.join(UPLOAD_DIR, req.tenant.id);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname || "").toLowerCase().replace(/[^.a-z0-9]/g, "");
    const safeExt = ext && ext.length <= 6 ? ext : "";
    cb(null, `${randomId()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 300 * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    const kind = kindFromReq(req);
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "");
    if (kind === "video") {
      if (!VIDEO_EXTS.has(ext)) return cb(new HttpError(400, "INVALID_FILE", "Import an MP4, WebM, MOV or M4V video."));
      if (mime && !mime.startsWith("video/") && mime !== "application/octet-stream") return cb(new HttpError(400, "INVALID_FILE", "This file is not a video."));
      return cb(null, true);
    }
    if (kind === "gif") {
      if (ext !== ".gif" || (mime && mime !== "image/gif")) return cb(new HttpError(400, "INVALID_FILE", "Upload an animated .gif file for the ad slot."));
      return cb(null, true);
    }
    if (!IMAGE_EXTS.has(ext)) return cb(new HttpError(400, "INVALID_FILE", "Upload a PNG, JPG or WebP image."));
    if (mime && !mime.startsWith("image/")) return cb(new HttpError(400, "INVALID_FILE", "This file is not an image."));
    return cb(null, true);
  },
});

app.post(
  "/api/uploads",
  auth,
  requireTenant,
  (req, res, next) => {
    const kind = kindFromReq(req);
    if (kind === "gif" && !["owner", "editor"].includes(req.user.role)) return next(new HttpError(403, "FORBIDDEN", "You cannot upload files."));
    upload.single("file")(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") return next(new HttpError(413, "FILE_TOO_LARGE", "File is larger than 300 MB."));
        return next(err);
      }
      next();
    });
  },
  ah(async (req, res) => {
    if (!req.file) fail(400, "NO_FILE", "Choose a file to upload.");
    const kind = kindFromReq(req);
    const filePath = req.file.path;
    const url = `/uploads/${req.tenant.id}/${req.file.filename}`;
    const original = String(req.file.originalname || "file").slice(0, 160);
    try {
      if (kind === "video") {
        const meta = probeMedia(filePath);
        if (!meta || meta.duration <= 0 || !meta.width) {
          fs.rmSync(filePath, { force: true });
          fail(400, "BAD_VIDEO", "This video could not be read. Try an MP4 (H.264) or WebM file.");
        }
        if (meta.duration > 3600) {
          fs.rmSync(filePath, { force: true });
          fail(400, "VIDEO_TOO_LONG", "Videos can be up to 60 minutes long.");
        }
        return res.status(201).json({ url, name: original, kind, size: req.file.size, duration: meta.duration, width: meta.width, height: meta.height, hasAudio: meta.hasAudio });
      }
      if (kind === "gif") {
        const meta = probeMedia(filePath);
        if (!meta || !meta.width) {
          fs.rmSync(filePath, { force: true });
          fail(400, "BAD_GIF", "This GIF could not be read.");
        }
        return res.status(201).json({ url, name: original, kind, size: req.file.size, width: meta.width, height: meta.height, duration: meta.duration || 2 });
      }
      return res.status(201).json({ url, name: original, kind, size: req.file.size });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      fs.rmSync(filePath, { force: true });
      throw err;
    }
  })
);

/* ------------------------------------------------------------------ */
/* Team                                                                */
/* ------------------------------------------------------------------ */

function teamPayload(tenantId) {
  const plan = effectivePlan(normalizeTenant(tenantId));
  const members = db.prepare("SELECT id, tenant_id, name, email, role, created_at, last_login_at FROM users WHERE tenant_id = ? ORDER BY created_at ASC").all(tenantId).map(publicUser);
  return { members, limit: plan.maxMembers, usage: getUsage(tenantId), planName: plan.name };
}

app.get(
  "/api/team",
  auth,
  requireTenant,
  ah(async (req, res) => {
    res.json(teamPayload(req.tenant.id));
  })
);

app.post(
  "/api/team",
  auth,
  requireTenant,
  requireRole("owner"),
  ah(async (req, res) => {
    const data = teamPayload(req.tenant.id);
    if (!canUseUnlimited(data.limit) && data.members.length >= data.limit) {
      fail(403, "PLAN_LIMIT", `Your ${data.planName} plan includes ${data.limit} seat${data.limit === 1 ? "" : "s"}. Upgrade to add more people.`);
    }
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const role = req.body?.role === "owner" ? "owner" : "editor";
    if (name.length < 2) fail(400, "INVALID_NAME", "Enter the team member's name.");
    if (!isEmail(email)) fail(400, "INVALID_EMAIL", "Enter a valid email address.");
    if (password.length < 8) fail(400, "WEAK_PASSWORD", "Use at least 8 characters for the password.");
    if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) fail(409, "EMAIL_IN_USE", "An account already uses this email.");
    const id = randomId();
    db.prepare("INSERT INTO users (id, tenant_id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, req.tenant.id, name, email, hashPassword(password), role, isoNow());
    res.status(201).json({ ...teamPayload(req.tenant.id), member: publicUser(db.prepare("SELECT * FROM users WHERE id = ?").get(id)) });
  })
);

app.patch(
  "/api/team/:id",
  auth,
  requireTenant,
  requireRole("owner"),
  ah(async (req, res) => {
    const target = db.prepare("SELECT * FROM users WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!target) fail(404, "NOT_FOUND", "Team member not found.");
    const role = req.body?.role === "owner" ? "owner" : req.body?.role === "editor" ? "editor" : target.role;
    if (target.role === "owner" && role === "editor") {
      const owners = db.prepare("SELECT COUNT(*) AS c FROM users WHERE tenant_id = ? AND role = 'owner'").get(req.tenant.id).c;
      if (owners <= 1) fail(400, "LAST_OWNER", "A workspace needs at least one owner.");
    }
    db.prepare("UPDATE users SET role = ? WHERE id = ? AND tenant_id = ?").run(role, target.id, req.tenant.id);
    res.json(teamPayload(req.tenant.id));
  })
);

app.delete(
  "/api/team/:id",
  auth,
  requireTenant,
  requireRole("owner"),
  ah(async (req, res) => {
    const target = db.prepare("SELECT * FROM users WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!target) fail(404, "NOT_FOUND", "Team member not found.");
    if (target.id === req.user.id) {
      if (target.role === "owner") {
        const owners = db.prepare("SELECT COUNT(*) AS c FROM users WHERE tenant_id = ? AND role = 'owner'").get(req.tenant.id).c;
        if (owners <= 1) fail(400, "LAST_OWNER", "You cannot remove the only owner of this workspace.");
      }
      fail(400, "SELF_REMOVE", "You cannot remove your own account.");
    }
    if (target.role === "owner") {
      const owners = db.prepare("SELECT COUNT(*) AS c FROM users WHERE tenant_id = ? AND role = 'owner'").get(req.tenant.id).c;
      if (owners <= 1) fail(400, "LAST_OWNER", "A workspace needs at least one owner.");
    }
    db.prepare("DELETE FROM users WHERE id = ? AND tenant_id = ?").run(target.id, req.tenant.id);
    res.json(teamPayload(req.tenant.id));
  })
);

/* ------------------------------------------------------------------ */
/* Exports                                                             */
/* ------------------------------------------------------------------ */

function exportView(row) {
  let downloadUrl = null;
  if (row.status === "completed" && row.file_name) {
    const f = path.join(EXPORT_DIR, row.tenant_id, row.file_name);
    if (fs.existsSync(f)) downloadUrl = `/api/exports/${row.id}/download`;
  }
  return {
    id: row.id,
    projectId: row.project_id || null,
    projectName: row.project_name,
    format: row.format,
    width: row.width,
    height: row.height,
    fps: row.fps,
    quality: row.quality,
    status: row.status,
    progress: row.progress,
    message: row.message,
    fileName: row.file_name,
    fileSize: row.file_size || 0,
    duration: row.duration || 0,
    error: row.error || null,
    downloadUrl,
    createdBy: row.author || undefined,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

function even(n) {
  return Math.max(2, Math.round(n / 2) * 2);
}

let exportQueue = Promise.resolve();
function enqueueExport(id) {
  exportQueue = exportQueue
    .then(() => runExportJob(id))
    .catch((err) => console.error(`Export ${id} crashed:`, err.message));
}

async function runExportJob(id) {
  const row = db.prepare("SELECT * FROM exports WHERE id = ?").get(id);
  if (!row || row.status !== "queued") return;
  const setProgress = db.prepare("UPDATE exports SET status = ?, progress = ?, message = ? WHERE id = ?");
  const tenant = normalizeTenant(row.tenant_id);
  const workDir = path.join(WORK_DIR, id);
  const outDir = path.join(EXPORT_DIR, row.tenant_id);
  const outPath = path.join(outDir, `${id}.${row.format}`);
  let lastWrite = 0;
  let lastProgress = -1;
  try {
    if (!tenant) throw new Error("Workspace not found");
    const plan = effectivePlan(tenant);
    const settings = normalizeSettings(safeJson(row.settings, {}));
    const videoPath = uploadPathFor(settings.video.url, row.tenant_id);
    const sourceMeta = videoPath ? probeMedia(videoPath) : null;
    if (settings.video.url && !sourceMeta) throw new Error("The imported video file is missing. Import it again.");
    const adGifPath = settings.adGif.enabled ? uploadPathFor(settings.adGif.url, row.tenant_id) : null;
    if (settings.adGif.enabled && !adGifPath) throw new Error("The ad GIF file is missing. Upload it again.");
    const logoPath = uploadPathFor(settings.channel.logoUrl, row.tenant_id);
    const introPath = settings.intro.enabled && settings.intro.url ? uploadPathFor(settings.intro.url, row.tenant_id) : null;
    if (settings.intro.enabled && settings.intro.url && !introPath) throw new Error("The intro video file is missing. Import it again.");
    const outroPath = settings.outro.enabled && settings.outro.url ? uploadPathFor(settings.outro.url, row.tenant_id) : null;
    if (settings.outro.enabled && settings.outro.url && !outroPath) throw new Error("The outro video file is missing. Import it again.");
    const timeline = computeTimeline(settings, sourceMeta);

    setProgress.run("rendering", 2, "Preparing graphics", id);
    fs.mkdirSync(outDir, { recursive: true });

    const onProgress = (p, message) => {
      const ip = Math.max(0, Math.min(99, Math.round(p)));
      const now = Date.now();
      if (ip !== lastProgress && (ip >= lastProgress + 1 || now - lastWrite > 700)) {
        lastProgress = ip;
        lastWrite = now;
        setProgress.run("rendering", ip, message, id);
      }
    };

    const result = await renderProject({
      settings,
      format: row.format,
      fps: row.fps,
      quality: row.quality,
      width: row.width,
      height: row.height,
      totalDuration: timeline.total,
      sourceMeta,
      videoPath,
      adGifPath,
      logoPath,
      introPath,
      outroPath,
      watermark: plan.watermark,
      outPath,
      workDir,
      onProgress,
    });

    const size = fileSizeSafe(outPath);
    if (!size) throw new Error("The render produced an empty file.");
    db.prepare("UPDATE exports SET status = 'completed', progress = 100, message = 'Ready to download', file_name = ?, file_size = ?, duration = ?, error = NULL, completed_at = ? WHERE id = ?").run(
      `${id}.${row.format}`, size, result.total, isoNow(), id
    );
  } catch (err) {
    console.error(`Export ${id} failed:`, err.message);
    db.prepare("UPDATE exports SET status = 'failed', message = 'Export failed', error = ? WHERE id = ?").run(String(err.message || "Export failed").slice(0, 900), id);
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {}
  }
}

app.get(
  "/api/exports",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const rows = db
      .prepare("SELECT e.*, u.name AS author FROM exports e LEFT JOIN users u ON u.id = e.user_id WHERE e.tenant_id = ? ORDER BY e.created_at DESC LIMIT 40")
      .all(req.tenant.id);
    res.json({ exports: rows.map(exportView), usage: getUsage(req.tenant.id), plan: effectivePlan(req.tenant) });
  })
);

app.post(
  "/api/exports",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const tenantId = req.tenant.id;
    const plan = effectivePlan(req.tenant);
    const usage = getUsage(tenantId);
    if (!canUseUnlimited(plan.maxExports) && usage.exportsThisMonth >= plan.maxExports) {
      fail(403, "PLAN_LIMIT", `Your ${plan.name} plan includes ${plan.maxExports} exports per month. Upgrade to render more.`);
    }
    const format = String(req.body?.format || "mp4").toLowerCase();
    if (!FORMATS.includes(format)) fail(400, "INVALID_FORMAT", `Choose one of: ${FORMATS.join(", ")}.`);
    const quality = QUALITIES.includes(req.body?.quality) ? req.body.quality : "standard";
    const fpsSet = [24, 25, 30, 50, 60];
    const fps = fpsSet.includes(Number(req.body?.fps)) ? Number(req.body.fps) : 30;
    let width = even(Number(req.body?.width));
    let height = even(Number(req.body?.height));
    if (!Number.isFinite(width) || !Number.isFinite(height)) fail(400, "INVALID_SIZE", "Enter a valid width and height.");
    if (width < 160 || height < 160) fail(400, "INVALID_SIZE", "The smallest export is 160 × 160.");
    const longest = Math.max(width, height);
    if (longest > 3840) fail(400, "INVALID_SIZE", "The largest supported export is 3840 px on the longest side.");
    if (longest > plan.maxResolution) {
      fail(403, "PLAN_LIMIT", `Your ${plan.name} plan exports up to ${plan.maxResolution}px on the longest side. Upgrade for higher resolution.`);
    }
    width = Math.min(width, 3840);
    height = Math.min(height, 3840);

    const settings = normalizeSettings(req.body?.settings || {});
    // Validate uploaded assets belong to this workspace and can be decoded.
    let sourceMeta = null;
    if (settings.video.url) {
      const vp = uploadPathFor(settings.video.url, tenantId);
      const m = vp ? probeMedia(vp) : null;
      if (!m || !m.duration) fail(400, "BAD_VIDEO", "The imported video file is missing or unreadable. Import it again.");
      sourceMeta = m;
    }
    if (settings.adGif.enabled) {
      const gp = uploadPathFor(settings.adGif.url, tenantId);
      const gm = gp ? probeMedia(gp) : null;
      if (!gm || !/\.gif$/i.test(gp)) fail(400, "BAD_GIF", "The ad GIF file is missing or unreadable. Upload it again.");
    }
    if (settings.channel.logoUrl && !uploadPathFor(settings.channel.logoUrl, tenantId)) {
      settings.channel.logoUrl = null;
    }

    const timeline = computeTimeline(settings, sourceMeta);
    if (timeline.total > plan.maxRenderSeconds) {
      fail(403, "PLAN_LIMIT", `Your ${plan.name} plan renders up to ${plan.maxRenderSeconds} seconds per export. This project is ${timeline.total} seconds. Trim it or upgrade.`);
    }

    const projectName = String(req.body?.projectName || "Untitled bulletin").trim().slice(0, 80) || "Untitled bulletin";
    const projectId = typeof req.body?.projectId === "string" ? req.body.projectId.slice(0, 80) : null;
    const allowedProject = projectId ? db.prepare("SELECT id FROM projects WHERE id = ? AND tenant_id = ?").get(projectId, tenantId) : null;

    const id = randomId();
    db.prepare(
      `INSERT INTO exports (id, tenant_id, user_id, project_name, project_id, settings, format, width, height, fps, quality, status, progress, message, duration, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0, 'Queued for render', ?, ?)`
    ).run(id, tenantId, req.user.id, projectName, allowedProject ? projectId : null, JSON.stringify(settings), format, width, height, fps, quality, timeline.total, isoNow());
    enqueueExport(id);
    const row = db.prepare("SELECT e.*, u.name AS author FROM exports e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = ?").get(id);
    res.status(202).json({ export: exportView(row), usage: getUsage(tenantId), timeline });
  })
);

app.get(
  "/api/exports/:id",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const row = db.prepare("SELECT e.*, u.name AS author FROM exports e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = ? AND e.tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Export not found.");
    res.json({ export: exportView(row) });
  })
);

app.get(
  "/api/exports/:id/download",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const row = db.prepare("SELECT * FROM exports WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Export not found.");
    if (row.status !== "completed") fail(409, "NOT_READY", "This export is not ready yet.");
    if (!row.file_name) fail(404, "NO_FILE", "This sample history record has no stored file.");
    const filePath = path.join(EXPORT_DIR, row.tenant_id, row.file_name);
    if (!fs.existsSync(filePath)) fail(404, "NO_FILE", "The export file is no longer on the server.");
    const base = row.project_name.replace(/[^\w\s\-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "newsforge-export";
    res.download(filePath, `${base}.${row.format}`);
  })
);

app.delete(
  "/api/exports/:id",
  auth,
  requireTenant,
  ah(async (req, res) => {
    const row = db.prepare("SELECT * FROM exports WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenant.id);
    if (!row) fail(404, "NOT_FOUND", "Export not found.");
    if (row.status === "queued" || row.status === "rendering") fail(409, "IN_PROGRESS", "Wait for the export to finish before deleting it.");
    if (row.file_name) {
      try {
        fs.rmSync(path.join(EXPORT_DIR, row.tenant_id, row.file_name), { force: true });
      } catch {}
    }
    db.prepare("DELETE FROM exports WHERE id = ? AND tenant_id = ?").run(row.id, req.tenant.id);
    res.json({ ok: true });
  })
);

/* ------------------------------------------------------------------ */
/* Super admin                                                         */
/* ------------------------------------------------------------------ */

function adminTenantRow(row) {
  const tenant = normalizeTenant(row.id);
  const plan = effectivePlan(tenant);
  const usage = getUsage(tenant.id);
  const owner = db.prepare("SELECT name, email FROM users WHERE tenant_id = ? AND role = 'owner' ORDER BY created_at ASC LIMIT 1").get(tenant.id);
  const monthlyValue = tenant.subscription_status === "active" && !tenant.suspended
    ? (tenant.billing_cycle === "yearly" ? plan.priceYearly / 12 : plan.priceMonthly)
    : 0;
  return {
    ...serializeTenant(tenant),
    status: tenantStatus(tenant),
    planName: plan.name,
    monthlyValue: Math.round(monthlyValue * 100) / 100,
    ownerName: owner?.name || "—",
    ownerEmail: owner?.email || "—",
    usage,
    members: db.prepare("SELECT name, email, role FROM users WHERE tenant_id = ? ORDER BY created_at ASC").all(tenant.id),
  };
}

app.get(
  "/api/admin/stats",
  auth,
  requireSuperAdmin,
  ah(async (req, res) => {
    const tenants = db.prepare("SELECT * FROM tenants ORDER BY created_at DESC").all().map(adminTenantRow);
    const plans = getPlans().map((plan) => {
      const inPlan = tenants.filter((t) => t.planId === plan.id);
      return {
        ...plan,
        tenants: inPlan.length,
        mrr: Math.round(inPlan.reduce((sum, t) => sum + t.monthlyValue, 0) * 100) / 100,
      };
    });
    const activeTenants = tenants.filter((t) => t.subscriptionStatus === "active" && !t.suspended).length;
    const trialing = tenants.filter((t) => t.subscriptionStatus === "trialing" && !t.suspended).length;
    const suspended = tenants.filter((t) => t.suspended).length;
    const mrr = Math.round(tenants.reduce((sum, t) => sum + t.monthlyValue, 0) * 100) / 100;
    const invoices = db.prepare("SELECT * FROM invoices ORDER BY created_at DESC").all();
    const totalRevenue = Math.round(invoices.filter((i) => i.status === "paid").reduce((sum, i) => sum + i.amount, 0) * 100) / 100;
    const totalUsers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role <> 'superadmin'").get().c;
    const totalProjects = db.prepare("SELECT COUNT(*) AS c FROM projects").get().c;
    const totalExports = db.prepare("SELECT COUNT(*) AS c FROM exports").get().c;
    const exportsThisMonth = db.prepare("SELECT COUNT(*) AS c FROM exports WHERE created_at >= ?").get(monthStartIso()).c;
    const formatRows = db.prepare("SELECT format, COUNT(*) AS c FROM exports GROUP BY format ORDER BY c DESC").all();
    const recentInvoices = invoices.slice(0, 6).map((i) => {
      const t = db.prepare("SELECT name FROM tenants WHERE id = ?").get(i.tenant_id);
      return { ...serializeInvoice(i), tenantName: t?.name || "—" };
    });
    // Six month signup trend
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      const count = db.prepare("SELECT COUNT(*) AS c FROM tenants WHERE created_at >= ? AND created_at < ?").get(d.toISOString(), next.toISOString()).c;
      months.push({ label: d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }), count });
    }
    // Seven day export activity
    const activity = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const next = new Date(d.getTime() + 24 * 60 * 60 * 1000);
      const count = db.prepare("SELECT COUNT(*) AS c FROM exports WHERE created_at >= ? AND created_at < ?").get(d.toISOString(), next.toISOString()).c;
      activity.push({ label: d.toLocaleString("en-US", { weekday: "short", timeZone: "UTC" }), count });
    }
    res.json({
      totals: { tenants: tenants.length, activeTenants, trialing, suspended, totalUsers, totalProjects, totalExports, exportsThisMonth, mrr, totalRevenue },
      plans,
      months,
      activity,
      formatUsage: formatRows.map((r) => ({ format: r.format, count: r.c })),
      recentInvoices,
      recentTenants: tenants.slice(0, 5),
    });
  })
);

app.get(
  "/api/admin/tenants",
  auth,
  requireSuperAdmin,
  ah(async (req, res) => {
    const q = String(req.query.search || "").trim().toLowerCase();
    let rows = db.prepare("SELECT * FROM tenants ORDER BY created_at DESC").all().map(adminTenantRow);
    if (q) {
      rows = rows.filter((t) => [t.name, t.slug, t.ownerEmail, t.ownerName, t.planName, t.id].join(" ").toLowerCase().includes(q));
    }
    res.json({ tenants: rows });
  })
);

app.patch(
  "/api/admin/tenants/:id",
  auth,
  requireSuperAdmin,
  ah(async (req, res) => {
    const tenant = db.prepare("SELECT * FROM tenants WHERE id = ?").get(req.params.id);
    if (!tenant) fail(404, "NOT_FOUND", "Workspace not found.");
    const b = req.body || {};
    const updates = {};
    if (b.planId !== undefined) {
      if (!getPlanRow(String(b.planId))) fail(400, "INVALID_PLAN", "Select a valid plan.");
      updates.plan_id = String(b.planId);
    }
    if (b.subscriptionStatus !== undefined) {
      const st = String(b.subscriptionStatus);
      if (!["active", "trialing", "canceled"].includes(st)) fail(400, "INVALID_STATUS", "Select a valid status.");
      if (st === "canceled") {
        updates.plan_id = "starter";
        updates.subscription_status = "active";
        updates.billing_cycle = "monthly";
        updates.cancel_at_period_end = 0;
        updates.trial_ends_at = null;
        updates.current_period_end = null;
      } else if (st === "trialing") {
        updates.subscription_status = "trialing";
        updates.trial_ends_at = tenant.trial_ends_at && Date.parse(tenant.trial_ends_at) > Date.now() ? tenant.trial_ends_at : isoNow(14 * 24 * 60 * 60 * 1000);
        updates.current_period_end = updates.trial_ends_at;
        updates.cancel_at_period_end = 0;
      } else {
        updates.subscription_status = "active";
        updates.trial_ends_at = null;
        if (!tenant.current_period_end || Date.parse(tenant.current_period_end) < Date.now()) {
          updates.current_period_end = isoNow(30 * 24 * 60 * 60 * 1000);
        }
      }
    }
    if (b.billingCycle !== undefined) {
      if (!["monthly", "yearly"].includes(b.billingCycle)) fail(400, "INVALID_CYCLE", "Billing cycle must be monthly or yearly.");
      updates.billing_cycle = b.billingCycle;
    }
    if (b.suspended !== undefined) updates.suspended = b.suspended ? 1 : 0;
    if (b.cancelAtPeriodEnd !== undefined) {
      updates.cancel_at_period_end = b.cancelAtPeriodEnd ? 1 : 0;
      db.prepare("UPDATE subscriptions SET cancel_at = ? WHERE tenant_id = ? AND status IN ('active','trialing')").run(b.cancelAtPeriodEnd ? 1 : 0, tenant.id);
    }
    if (b.extendTrialDays !== undefined) {
      const days = Math.round(Number(b.extendTrialDays));
      if (!Number.isFinite(days) || days < 1 || days > 60) fail(400, "INVALID_DAYS", "Enter between 1 and 60 trial days.");
      const base = Math.max(Date.now(), tenant.trial_ends_at ? Date.parse(tenant.trial_ends_at) : 0, tenant.current_period_end ? Date.parse(tenant.current_period_end) : 0);
      updates.subscription_status = "trialing";
      updates.trial_ends_at = new Date(base + days * 24 * 60 * 60 * 1000).toISOString();
      updates.current_period_end = updates.trial_ends_at;
      updates.cancel_at_period_end = 0;
    }
    const keys = Object.keys(updates);
    if (!keys.length) fail(400, "NO_CHANGES", "Nothing to update.");
    keys.push("updated_at");
    updates.updated_at = isoNow();
    const setSql = keys.map((k) => `${k} = ?`).join(", ");
    db.prepare(`UPDATE tenants SET ${setSql} WHERE id = ?`).run(...keys.map((k) => updates[k]), tenant.id);
    res.json({ tenant: adminTenantRow(db.prepare("SELECT * FROM tenants WHERE id = ?").get(tenant.id)), message: "Workspace updated." });
  })
);

app.delete(
  "/api/admin/tenants/:id",
  auth,
  requireSuperAdmin,
  ah(async (req, res) => {
    const tenant = db.prepare("SELECT * FROM tenants WHERE id = ?").get(req.params.id);
    if (!tenant) fail(404, "NOT_FOUND", "Workspace not found.");
    db.prepare("DELETE FROM exports WHERE tenant_id = ?").run(tenant.id);
    db.prepare("DELETE FROM projects WHERE tenant_id = ?").run(tenant.id);
    db.prepare("DELETE FROM invoices WHERE tenant_id = ?").run(tenant.id);
    db.prepare("DELETE FROM subscriptions WHERE tenant_id = ?").run(tenant.id);
    db.prepare("DELETE FROM users WHERE tenant_id = ?").run(tenant.id);
    db.prepare("DELETE FROM tenants WHERE id = ?").run(tenant.id);
    try {
      fs.rmSync(path.join(UPLOAD_DIR, tenant.id), { recursive: true, force: true });
      fs.rmSync(path.join(EXPORT_DIR, tenant.id), { recursive: true, force: true });
    } catch {}
    res.json({ ok: true });
  })
);

app.patch(
  "/api/admin/plans/:id",
  auth,
  requireSuperAdmin,
  ah(async (req, res) => {
    const plan = getPlanRow(req.params.id);
    if (!plan) fail(404, "NOT_FOUND", "Plan not found.");
    const b = req.body || {};
    const next = { ...plan };
    const numberFields = [
      ["priceMonthly", "price_monthly", 0, 10000],
      ["priceYearly", "price_yearly", 0, 100000],
      ["maxProjects", "max_projects", -1, 100000],
      ["maxExports", "max_exports", -1, 1000000],
      ["maxResolution", "max_resolution", 160, 3840],
      ["maxRenderSeconds", "max_render_seconds", 10, 86400],
      ["maxMembers", "max_members", 1, 500],
    ];
    for (const [jsKey, col, min, max] of numberFields) {
      if (b[jsKey] === undefined) continue;
      const n = Number(b[jsKey]);
      if (!Number.isFinite(n) || n < min || n > max) fail(400, "INVALID_VALUE", `${jsKey} must be between ${min} and ${max}.`);
      next[col] = col === "price_monthly" || col === "price_yearly" ? Math.round(n * 100) / 100 : Math.round(n);
    }
    if (b.name !== undefined) {
      const name = String(b.name).trim().slice(0, 40);
      if (name.length < 2) fail(400, "INVALID_NAME", "Enter a plan name.");
      next.name = name;
    }
    if (b.tagline !== undefined) next.tagline = String(b.tagline).trim().slice(0, 140);
    if (b.watermark !== undefined) next.watermark = b.watermark ? 1 : 0;
    if (b.features !== undefined) {
      if (!Array.isArray(b.features)) fail(400, "INVALID_FEATURES", "Features must be a list.");
      next.features = JSON.stringify(b.features.map((f) => String(f).trim().slice(0, 80)).filter(Boolean).slice(0, 14));
    }
    if (next.max_resolution > 3840) fail(400, "INVALID_VALUE", "Maximum resolution is 3840.");
    db.prepare(
      "UPDATE plans SET name = ?, tagline = ?, price_monthly = ?, price_yearly = ?, max_projects = ?, max_exports = ?, max_resolution = ?, max_render_seconds = ?, max_members = ?, watermark = ?, features = ? WHERE id = ?"
    ).run(next.name, next.tagline, next.price_monthly, next.price_yearly, next.max_projects, next.max_exports, next.max_resolution, next.max_render_seconds, next.max_members, next.watermark, next.features, plan.id);
    res.json({ plan: serializePlan(getPlanRow(plan.id)), message: "Plan updated." });
  })
);

/* ------------------------------------------------------------------ */
/* Static app + errors                                                 */
/* ------------------------------------------------------------------ */

const distDir = path.join(ROOT, "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: "1h" }));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/") || req.path.startsWith("/exports/")) return next();
    res.sendFile(path.join(distDir, "index.html"));
  });
}

app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found.", code: "NOT_FOUND" });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err?.status === 404) return res.status(404).json({ error: "File not found.", code: "NOT_FOUND" });
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "The request is too large.", code: "TOO_LARGE" });
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "File is larger than 300 MB.", code: "FILE_TOO_LARGE" });
  console.error("Unhandled API error:", err);
  res.status(500).json({ error: "Something went wrong on the server. Try again.", code: "SERVER_ERROR" });
});

/* ------------------------------------------------------------------ */
/* Startup                                                             */
/* ------------------------------------------------------------------ */

async function start() {
  seed();
  seedExports();
  // Mark unfinished exports from a previous process as failed.
  db.prepare("UPDATE exports SET status = 'failed', message = 'Export failed', error = 'The server restarted during this export. Start it again.' WHERE status IN ('queued','rendering')").run();
  await ensureDemoAssets();
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`NewsForge Studio running on http://0.0.0.0:${PORT}`);
    console.log("Demo login: demo@newsforge.app / Demo@12345");
    console.log("Super admin: admin@newsforge.app / Admin@12345");
  });
}

start().catch((err) => {
  console.error("Failed to start NewsForge Studio:", err);
  process.exit(1);
});
