import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { hashPassword, isoNow, randomId, safeJson } from "./util.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const EXPORT_DIR = path.join(DATA_DIR, "exports");
export const WORK_DIR = path.join(DATA_DIR, "work");
export const FONT_DIR = path.join(ROOT, "server", "assets", "fonts");
for (const dir of [DATA_DIR, UPLOAD_DIR, path.join(UPLOAD_DIR, "demo"), EXPORT_DIR, WORK_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, "newsforge.sqlite"));
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  price_monthly REAL NOT NULL DEFAULT 0,
  price_yearly REAL NOT NULL DEFAULT 0,
  max_projects INTEGER NOT NULL DEFAULT 3,
  max_exports INTEGER NOT NULL DEFAULT 10,
  max_resolution INTEGER NOT NULL DEFAULT 1280,
  max_render_seconds INTEGER NOT NULL DEFAULT 120,
  max_members INTEGER NOT NULL DEFAULT 1,
  watermark INTEGER NOT NULL DEFAULT 0,
  features TEXT NOT NULL DEFAULT '[]',
  highlight INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan_id TEXT NOT NULL DEFAULT 'starter',
  subscription_status TEXT NOT NULL DEFAULT 'trialing',
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  trial_ends_at TEXT,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  suspended INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  started_at TEXT NOT NULL,
  renews_at TEXT,
  cancel_at INTEGER NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  number TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  description TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'paid',
  cycle TEXT NOT NULL DEFAULT 'monthly',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  settings TEXT NOT NULL,
  duration REAL NOT NULL DEFAULT 20,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS exports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  project_name TEXT NOT NULL,
  project_id TEXT,
  settings TEXT,
  format TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  fps INTEGER NOT NULL DEFAULT 30,
  quality TEXT NOT NULL DEFAULT 'standard',
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT 'Queued',
  file_name TEXT,
  file_size INTEGER DEFAULT 0,
  duration REAL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_projects_tenant ON projects(tenant_id);
CREATE INDEX IF NOT EXISTS idx_exports_tenant ON exports(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON invoices(tenant_id);
`);

// Lightweight migrations for databases created by earlier builds.
for (const [col, type] of [["project_id", "TEXT"], ["settings", "TEXT"]]) {
  try {
    db.exec(`ALTER TABLE exports ADD COLUMN ${col} ${type}`);
  } catch {
    /* column already exists */
  }
}

const DEFAULT_PLANS = [
  {
    id: "starter",
    name: "Starter",
    tagline: "For solo creators testing the newsroom.",
    price_monthly: 0,
    price_yearly: 0,
    max_projects: 3,
    max_exports: 8,
    max_resolution: 1280,
    max_render_seconds: 120,
    max_members: 1,
    watermark: 1,
    highlight: 0,
    sort: 0,
    features: ["Up to 720p exports", "8 exports per month", "3 saved projects", "MP4, MKV, AVI, MOV, WebM & GIF", "NewsForge watermark", "1 workspace seat"],
  },
  {
    id: "creator",
    name: "Creator",
    tagline: "For growing channels publishing every day.",
    price_monthly: 29,
    price_yearly: 278,
    max_projects: 40,
    max_exports: 150,
    max_resolution: 1920,
    max_render_seconds: 600,
    max_members: 4,
    watermark: 0,
    highlight: 1,
    sort: 1,
    features: ["Up to 1080p Full HD", "150 exports per month", "40 saved projects", "No watermark", "4 team seats", "Logo, ticker, lower third & ad GIF", "Custom frame size & resolution"],
  },
  {
    id: "network",
    name: "Network",
    tagline: "For newsrooms running a 24/7 operation.",
    price_monthly: 89,
    price_yearly: 854,
    max_projects: -1,
    max_exports: -1,
    max_resolution: 3840,
    max_render_seconds: 1800,
    max_members: 15,
    watermark: 0,
    highlight: 0,
    sort: 2,
    features: ["Up to 4K UHD", "Unlimited exports", "Unlimited projects", "No watermark", "15 team seats", "Priority render queue", "All 6 export formats", "Custom frame size & resolution"],
  },
];

function booleanInt(value) {
  return value ? 1 : 0;
}

export function serializePlan(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    priceMonthly: row.price_monthly,
    priceYearly: row.price_yearly,
    maxProjects: row.max_projects,
    maxExports: row.max_exports,
    maxResolution: row.max_resolution,
    maxRenderSeconds: row.max_render_seconds,
    maxMembers: row.max_members,
    watermark: Boolean(row.watermark),
    features: safeJson(row.features, []),
    highlight: Boolean(row.highlight),
    sort: row.sort,
  };
}

export function getPlanRow(id) {
  return db.prepare("SELECT * FROM plans WHERE id = ?").get(id) || null;
}

export function getPlans() {
  return db.prepare("SELECT * FROM plans ORDER BY sort ASC").all().map(serializePlan);
}

export function serializeTenant(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    planId: row.plan_id,
    subscriptionStatus: row.subscription_status,
    billingCycle: row.billing_cycle,
    trialEndsAt: row.trial_ends_at,
    currentPeriodEnd: row.current_period_end,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    suspended: Boolean(row.suspended),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Applies time-based plan rules: expired trials and ended cancellations move to Starter.
 */
export function normalizeTenant(tenantId) {
  let row = db.prepare("SELECT * FROM tenants WHERE id = ?").get(tenantId);
  if (!row) return null;
  const now = Date.now();
  let changed = false;
  const updates = {};
  if (row.subscription_status === "trialing" && row.trial_ends_at && Date.parse(row.trial_ends_at) < now) {
    updates.plan_id = "starter";
    updates.subscription_status = "active";
    updates.billing_cycle = "monthly";
    updates.cancel_at_period_end = 0;
    updates.trial_ends_at = null;
    changed = true;
  }
  if (row.cancel_at_period_end && row.current_period_end && Date.parse(row.current_period_end) < now) {
    updates.plan_id = "starter";
    updates.subscription_status = "active";
    updates.billing_cycle = "monthly";
    updates.cancel_at_period_end = 0;
    updates.current_period_end = null;
    changed = true;
  }
  if (changed) {
    db.prepare(
      `UPDATE tenants SET plan_id = ?, subscription_status = ?, billing_cycle = ?, cancel_at_period_end = ?, trial_ends_at = ?, current_period_end = ?, updated_at = ? WHERE id = ?`
    ).run(
      updates.plan_id,
      updates.subscription_status,
      updates.billing_cycle,
      updates.cancel_at_period_end,
      updates.trial_ends_at ?? row.trial_ends_at,
      updates.current_period_end ?? row.current_period_end,
      isoNow(),
      tenantId
    );
    row = db.prepare("SELECT * FROM tenants WHERE id = ?").get(tenantId);
  }
  return row;
}

export function tenantStatus(row) {
  if (!row) return "unknown";
  if (row.suspended) return "suspended";
  if (row.subscription_status === "trialing") return "trialing";
  if (row.cancel_at_period_end) return "canceling";
  return row.subscription_status || "active";
}

export function monthStartIso() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

export function getUsage(tenantId) {
  const projects = db.prepare("SELECT COUNT(*) AS c FROM projects WHERE tenant_id = ?").get(tenantId).c;
  const exportsThisMonth = db
    .prepare("SELECT COUNT(*) AS c FROM exports WHERE tenant_id = ? AND created_at >= ?")
    .get(tenantId, monthStartIso()).c;
  const members = db.prepare("SELECT COUNT(*) AS c FROM users WHERE tenant_id = ?").get(tenantId).c;
  return { projects, exportsThisMonth, members };
}

export function remainingLabel(limit, used) {
  if (limit === -1) return "Unlimited";
  return `${Math.max(0, limit - used)} left`;
}

export function createInvoice(tenantId, plan, cycle, description, amount) {
  const count = db.prepare("SELECT COUNT(*) AS c FROM invoices").get().c;
  const year = new Date().getFullYear();
  const number = `NF-${year}-${String(count + 1).padStart(4, "0")}`;
  const id = randomId();
  db.prepare(
    "INSERT INTO invoices (id, tenant_id, number, plan_id, description, amount, status, cycle, created_at) VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)"
  ).run(id, tenantId, number, plan.id, description, amount, cycle, isoNow());
  return db.prepare("SELECT * FROM invoices WHERE id = ?").get(id);
}

export function serializeInvoice(row) {
  return {
    id: row.id,
    number: row.number,
    planId: row.plan_id,
    description: row.description,
    amount: row.amount,
    status: row.status,
    cycle: row.cycle,
    createdAt: row.created_at,
  };
}

const DEMO_PROJECT_SETTINGS = {
  version: 1,
  video: {
    url: "/uploads/demo/demo-newsroom.mp4",
    name: "demo-newsroom.mp4",
    duration: 20,
    trimStart: 0,
    trimEnd: 20,
    volume: 75,
    fit: "cover",
  },
  channel: {
    name: "Metro News 24",
    logoUrl: null,
    effect: "cube",
    position: "top-left",
    size: 100,
    accent: "#ff4d3d",
    bg: "#101a2e",
         showName: false,
  },
  ticker: {
    enabled: true,
    text: "BREAKING: Markets rally as tech shares climb  •  Weather alert issued for coastal districts  •  City clinches a late winner in a dramatic final  •  Stay with Metro News 24 for live updates",
    label: "BREAKING",
    showLabel: true,
    speed: 2,
    direction: "left",
    position: "bottom",
    bgColor: "#0a111d",
    textColor: "#ffffff",
    accent: "#ff4d3d",
    fontSize: 31,
    showClock: true,
    clockSide: "left",
  },
  ticker2: {
    enabled: true,
    text: "SECOND TICKER: Markets, weather and live updates continue on Metro News 24",
    label: "UPDATE",
    showLabel: true,
    speed: 2,
    direction: "left",
    position: "bottom",
    bgColor: "#111827",
    textColor: "#ffffff",
    accent: "#3b82f6",
    fontSize: 28,
  },
  lowerThird: {
    enabled: true,
    title: "Maya Chen",
    subtitle: "Senior Correspondent · Live from the newsroom",
    bgColor: "#0a111d",
    accentColor: "#ff4d3d",
    textColor: "#ffffff",
    position: "left",
    start: 2.5,
    duration: 6,
  },
  intro: { enabled: false, url: null, name: "", duration: 0, trimStart: 0, trimEnd: 0, volume: 80, fit: "cover" },
  outro: { enabled: false, url: null, name: "", duration: 0, trimStart: 0, trimEnd: 0, volume: 80, fit: "cover" },
  adGif: {
    enabled: true,
    url: "/uploads/demo/ad-break.gif",
    name: "ad-break.gif",
    position: "top-right",
    width: 21,
    start: 4.5,
    duration: 8,
    opacity: 92,
  },
  clock: {
    enabled: true,
    format: "24h",
    showDate: true,
    showSeconds: true,
    position: "bottom-right",
    textColor: "#ffffff",
    bgColor: "#0a111d",
    useIpTime: true,
    timezone: "UTC",
  },
};

export const DEMO_PROJECT = { name: "Evening Bulletin — Dec 25", settings: DEMO_PROJECT_SETTINGS, duration: 26.5 };

export function seed() {
  // Plans
  const insertPlan = db.prepare(`
    INSERT INTO plans (id, name, tagline, price_monthly, price_yearly, max_projects, max_exports, max_resolution, max_render_seconds, max_members, watermark, features, highlight, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `);
  for (const p of DEFAULT_PLANS) {
    insertPlan.run(
      p.id,
      p.name,
      p.tagline,
      p.price_monthly,
      p.price_yearly,
      p.max_projects,
      p.max_exports,
      p.max_resolution,
      p.max_render_seconds,
      p.max_members,
      booleanInt(p.watermark),
      JSON.stringify(p.features),
      booleanInt(p.highlight),
      p.sort
    );
  }

  const hasAdmin = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'superadmin'").get().c;
  if (hasAdmin) return;

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const insertTenant = db.prepare(`
    INSERT INTO tenants (id, name, slug, plan_id, subscription_status, billing_cycle, trial_ends_at, current_period_end, cancel_at_period_end, suspended, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `);
  const insertUser = db.prepare(`
    INSERT INTO users (id, tenant_id, name, email, password_hash, role, created_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSub = db.prepare(`
    INSERT INTO subscriptions (id, tenant_id, plan_id, status, billing_cycle, started_at, renews_at, cancel_at, amount, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Super admin (not attached to a tenant)
  insertUser.run(
    randomId(),
    null,
    "Ava Sterling",
    "admin@newsforge.app",
    hashPassword("Admin@12345"),
    "superadmin",
    new Date(now - 120 * day).toISOString(),
    null
  );

  const demoPass = hashPassword("Demo@12345");

  // Tenant 1: demo workspace
  const metroId = "t_metro";
  insertTenant.run(
    metroId,
    "Metro News 24",
    "metro-news-24",
    "creator",
    "active",
    "monthly",
    null,
    isoNow(18 * day),
    0,
    new Date(now - 64 * day).toISOString(),
    isoNow()
  );
  const demoOwnerId = "u_demo_owner";
  insertUser.run(demoOwnerId, metroId, "Jordan Blake", "demo@newsforge.app", demoPass, "owner", new Date(now - 64 * day).toISOString(), isoNow(-1 * 3600 * 1000));
  insertUser.run("u_demo_editor", metroId, "Riley Morgan", "producer@newsforge.app", demoPass, "editor", new Date(now - 41 * day).toISOString(), isoNow(-2 * day));
  insertSub.run(randomId(), metroId, "creator", "active", "monthly", isoNow(-64 * day), isoNow(18 * day), 0, 29, isoNow(-64 * day));
  for (let i = 2; i >= 0; i--) {
    db.prepare("INSERT INTO invoices (id, tenant_id, number, plan_id, description, amount, status, cycle, created_at) VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)").run(
      randomId(),
      metroId,
      `NF-2026-${String(101 + i).padStart(4, "0")}`,
      "creator",
      "Creator plan · Monthly",
      29,
      "monthly",
      isoNow(-(i * 30 + 8) * day)
    );
  }
  db.prepare("INSERT INTO projects (id, tenant_id, user_id, name, settings, duration, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    "p_demo_bulletin",
    metroId,
    demoOwnerId,
    DEMO_PROJECT.name,
    JSON.stringify(DEMO_PROJECT.settings),
    DEMO_PROJECT.duration,
    isoNow(-3 * day),
    isoNow(-4 * 3600 * 1000)
  );

  // Tenant 2: trialing starter workspace
  const coastalId = "t_coastal";
  insertTenant.run(
    coastalId,
    "Coastal Daily",
    "coastal-daily",
    "starter",
    "trialing",
    "monthly",
    isoNow(6 * day),
    isoNow(6 * day),
    0,
    new Date(now - 8 * day).toISOString(),
    isoNow()
  );
  insertUser.run(randomId(), coastalId, "Sam Rivera", "editor@coastaldaily.test", demoPass, "owner", new Date(now - 8 * day).toISOString(), isoNow(-3 * 3600 * 1000));
  insertSub.run(randomId(), coastalId, "starter", "trialing", "monthly", isoNow(-8 * day), isoNow(6 * day), 0, 0, isoNow(-8 * day));

  // Tenant 3: network workspace, yearly
  const globalId = "t_global";
  insertTenant.run(
    globalId,
    "Global Desk",
    "global-desk",
    "network",
    "active",
    "yearly",
    null,
    isoNow(212 * day),
    0,
    new Date(now - 196 * day).toISOString(),
    isoNow()
  );
  insertUser.run(randomId(), globalId, "Priya Nair", "newsroom@globaldesk.test", demoPass, "owner", new Date(now - 196 * day).toISOString(), isoNow(-1 * day));
  insertSub.run(randomId(), globalId, "network", "active", "yearly", isoNow(-153 * day), isoNow(212 * day), 0, 854, isoNow(-153 * day));
  db.prepare("INSERT INTO invoices (id, tenant_id, number, plan_id, description, amount, status, cycle, created_at) VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)").run(
    randomId(),
    globalId,
    "NF-2026-0201",
    "network",
    "Network plan · Yearly",
    854,
    "yearly",
    isoNow(-153 * day)
  );

  // Tenant 4: creator plan, canceling at period end
  const cityId = "t_city";
  insertTenant.run(
    cityId,
    "City Pulse",
    "city-pulse",
    "creator",
    "active",
    "monthly",
    null,
    isoNow(4 * day),
    1,
    new Date(now - 102 * day).toISOString(),
    isoNow()
  );
  insertUser.run(randomId(), cityId, "Alex Turner", "hello@citypulse.test", demoPass, "owner", new Date(now - 102 * day).toISOString(), isoNow(-5 * day));
  insertSub.run(randomId(), cityId, "creator", "active", "monthly", isoNow(-57 * day), isoNow(4 * day), 1, 29, isoNow(-57 * day));
  for (let i = 1; i >= 0; i--) {
    db.prepare("INSERT INTO invoices (id, tenant_id, number, plan_id, description, amount, status, cycle, created_at) VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)").run(
      randomId(),
      cityId,
      `NF-2026-${String(301 + i).padStart(4, "0")}`,
      "creator",
      "Creator plan · Monthly",
      29,
      "monthly",
      isoNow(-(i * 30 + 2) * day)
    );
  }

  // A few extra tenants for a realistic admin view
  const extras = [
    ["t_harbor", "Harbor Report", "harbor-report", "starter", "active", "monthly", null, null, 20],
    ["t_summit", "Summit News Live", "summit-news-live", "creator", "active", "monthly", null, isoNow(12 * day), 34],
  ];
  for (const [id, name, slug, plan, status, cycle, trial, period, age] of extras) {
    insertTenant.run(id, name, slug, plan, status, cycle, trial, period, 0, new Date(now - age * day).toISOString(), isoNow());
    insertUser.run(randomId(), id, `${name.split(" ")[0]} Desk`, `${slug}@news.test`, demoPass, "owner", new Date(now - age * day).toISOString(), isoNow(-age * 3600 * 1000));
    if (plan !== "starter") {
      insertSub.run(randomId(), id, plan, "active", cycle, isoNow(-age * day), period, 0, 29, isoNow(-age * day));
      db.prepare("INSERT INTO invoices (id, tenant_id, number, plan_id, description, amount, status, cycle, created_at) VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, ?)").run(
        randomId(), id, `NF-2026-${String(400 + age).padStart(4, "0")}`, plan, "Creator plan · Monthly", 29, cycle, isoNow(-age * day)
      );
    }
  }
}

export function seedExports() {
  // Seed two completed historical exports for the demo workspace when the table is empty.
  const count = db.prepare("SELECT COUNT(*) AS c FROM exports").get().c;
  if (count > 0) return;
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const rows = [
    ["Morning Briefing — Dec 24", "mp4", 1920, 1080, 30, "high", 84, 28.5, 38_420_000, 2],
    ["Market Wrap — Dec 23", "mp4", 1280, 720, 30, "standard", 92, 41.2, 19_800_000, 3],
    ["Weather Update — Dec 22", "gif", 960, 540, 15, "standard", 58, 6.4, 5_400_000, 4],
  ];
  for (const [name, format, w, h, fps, quality, progress, duration, size, ageDays] of rows) {
    db.prepare(
      `INSERT INTO exports (id, tenant_id, user_id, project_name, format, width, height, fps, quality, status, progress, message, file_name, file_size, duration, created_at, completed_at)
       VALUES (?, 't_metro', 'u_demo_owner', ?, ?, ?, ?, ?, ?, 'completed', 100, 'Ready to download', NULL, ?, ?, ?, ?)`
    ).run(randomId(), name, format, w, h, fps, quality, size, duration, isoNow(-ageDays * day), isoNow(-ageDays * day + 60_000));
  }
}

export function fileSizeSafe(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

export function uploadPathFor(url, tenantId) {
  if (!url || typeof url !== "string" || !url.startsWith("/uploads/")) return null;
  const rel = decodeURIComponent(url.slice("/uploads/".length));
  const parts = rel.split("/");
  if (parts.length !== 2) return null;
  const [folder, file] = parts;
  if (folder !== tenantId && folder !== "demo") return null;
  if (!/^[a-zA-Z0-9_.-]+$/.test(file)) return null;
  const full = path.join(UPLOAD_DIR, folder, file);
  if (!fs.existsSync(full)) return null;
  return full;
}

export function newTenantId() {
  return `t_${crypto.randomBytes(6).toString("hex")}`;
}
