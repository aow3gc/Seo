// BabaSEO AI backend: Cloudflare Worker + D1. Plain JavaScript with JSDoc types.
// Security: PBKDF2 passwords, hashed session tokens, HttpOnly cookies, CSRF header + Origin check,
// per-user data isolation (every query filters by user_id), rate limits, audit log, input validation.

import { checkSecondFactor, twofaRoutes } from "./twofa.js";
import { b64, unb64, b64url, now, uid, sha256, enc, HttpError, json, SEC_HEADERS, ip, rateLimit, audit } from "./lib.js";
import { googleRoutes } from "./google.js";
import { auditRoutes, scheduledAudits } from "./audits.js";
import { cwvRoutes } from "./cwv.js";
import { aiRoutes } from "./ai.js";
import { verifyRoutes } from "./verify.js";
import { accountRoutes, sendVerification } from "./account.js";

const PBKDF2_ITER = 100000; // Cloudflare Workers allows at most 100000.
const SESSION_DAYS = 7;
const COOKIE = "bsa_session";
const LIMITS = { free: { projects: 5 } };
async function pbkdf2(password, salt, iter) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256);
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(await pbkdf2(password, salt, PBKDF2_ITER))}`;
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function verifyPassword(password, stored) {
  const [kind, iter, salt, hash] = String(stored).split("$");
  if (kind !== "pbkdf2") return false;
  return safeEqual(b64(await pbkdf2(password, unb64(salt), Number(iter))), hash);
}

function readCookie(request, name) {
  const m = (request.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : "";
}
function sessionCookie(value, maxAge) {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
async function currentUser(env, request) {
  const token = readCookie(request, COOKIE);
  if (!token || token.length > 100) return null;
  const row = await env.DB.prepare(
    "SELECT u.id, u.email, u.name, u.role, u.plan, u.email_verified FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?"
  ).bind(await sha256(token), now()).first();
  return row || null;
}
async function requireUser(env, request) {
  const u = await currentUser(env, request);
  if (!u) throw new HttpError(401, "Please sign in.");
  return u;
}
function checkCsrf(request, url) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  if (request.headers.get("x-bsa") !== "1") throw new HttpError(403, "Missing request header.");
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) throw new HttpError(403, "Request from another site was refused.");
}

async function body(request) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > 20000) throw new HttpError(413, "Request too large.");
  const text = await request.text();
  if (text.length > 20000) throw new HttpError(413, "Request too large.");
  try { const v = JSON.parse(text || "{}"); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch (e) { /* fall through */ }
  throw new HttpError(400, "Send a JSON object.");
}

// ---- validation ----
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const LANGS = ["English", "Arabic", "Urdu", "Hindi", "French", "Spanish", "German", "Turkish"];
const COUNTRY_RE = /^[A-Z]{2}$/;
function str(v, max, label, { required = true } = {}) {
  if (v === undefined || v === null || v === "") { if (required) throw new HttpError(400, `${label} is required.`); return ""; }
  if (typeof v !== "string") throw new HttpError(400, `${label} must be text.`);
  const s = v.trim();
  if (required && !s) throw new HttpError(400, `${label} is required.`);
  if (s.length > max) throw new HttpError(400, `${label} is too long.`);
  return s;
}
function cleanDomain(v) {
  const d = str(v, 253, "Domain").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!DOMAIN_RE.test(d) || /^[\d.]+$/.test(d) || !/[a-z]{2,}$/.test(d) || /(^|\.)(localhost|local|internal|intranet|lan|corp|home|private|home\.arpa)$/.test(d))
    throw new HttpError(400, "Enter a public website domain such as example.com (no IP addresses or local names).");
  return d;
}
function cleanList(v, max, itemMax, label, test) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) throw new HttpError(400, `${label} must be a list of at most ${max}.`);
  return v.map((x) => { if (typeof x !== "string" || x.length > itemMax || (test && !test.test(x))) throw new HttpError(400, `${label} has an invalid item.`); return x.trim(); }).filter(Boolean);
}
function projectOut(r) {
  return { id: r.id, name: r.name, domain: r.domain, lang: r.lang, keywords: JSON.parse(r.keywords), verified: !!r.verified_at, verify_token: r.verify_token || null, audit_schedule: r.audit_schedule || "off", alert_email: r.alert_email === undefined ? 1 : r.alert_email, countries: JSON.parse(r.countries), archived: !!r.archived, gsc_site: r.gsc_site || null, ga4_property: r.ga4_property || null, last_check: r.c_score === null || r.c_score === undefined ? null : { score: r.c_score, label: r.c_label, at: r.c_at * 1000 } };
}
const PROJECT_SQL = `SELECT p.*, c.score AS c_score, c.label AS c_label, c.created_at AS c_at FROM projects p
  LEFT JOIN page_checks c ON c.id = (SELECT id FROM page_checks WHERE project_id = p.id ORDER BY id DESC LIMIT 1)`;
async function ownedProject(env, userId, id) {
  const r = await env.DB.prepare(PROJECT_SQL + " WHERE p.id = ? AND p.user_id = ?").bind(String(id).slice(0, 60), userId).first();
  if (!r) throw new HttpError(404, "Website not found.");
  return r;
}

// ---- routes ----
async function route(request, env, url, ctx) {
  const path = url.pathname;
  const m = request.method;
  checkCsrf(request, url);

  if (path === "/api/health" && m === "GET") return json({ ok: true });

  if (path === "/api/auth/register" && m === "POST") {
    if (env.ALLOW_REGISTRATION === "false") throw new HttpError(403, "Registration is closed.");
    await rateLimit(env, "reg:" + (await sha256(ip(request))), 10, 3600);
    const b = await body(request);
    const email = str(b.email, 254, "Email").toLowerCase();
    const name = str(b.name, 80, "Name");
    const password = typeof b.password === "string" ? b.password : "";
    if (!EMAIL_RE.test(email)) throw new HttpError(400, "Enter a valid email.");
    if (password.length < 10 || password.length > 200) throw new HttpError(400, "Password must be 10 to 200 characters.");
    const id = uid();
    try {
      await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, email, name, await hashPassword(password), now()).run();
    } catch (e) {
      if (String(e.message).includes("UNIQUE")) throw new HttpError(409, "This email is already registered.");
      throw e;
    }
    await audit(env, request, id, "register");
    try { await sendVerification(env, request, { id, email, name }); } catch (e) { /* signing up must not fail because of email */ }
    return startSession(env, request, id, { id, email, name, role: "owner", plan: "free", email_verified: 0 }, 201);
  }

  if (path === "/api/auth/login" && m === "POST") {
    const b = await body(request);
    const email = str(b.email, 254, "Email").toLowerCase();
    const password = typeof b.password === "string" ? b.password.slice(0, 200) : "";
    await rateLimit(env, "login:" + (await sha256(ip(request) + "|" + email)), 5, 900);
    const u = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
    // Same work whether or not the email exists, to avoid revealing accounts.
    const ok = u ? await verifyPassword(password, u.password_hash) : (await pbkdf2(password, new Uint8Array(16), PBKDF2_ITER), false);
    if (!u || !ok) { await audit(env, request, u ? u.id : null, "login_failed"); throw new HttpError(401, "Email or password is wrong."); }
    if (u.totp_enabled) {
      if (!b.code) return json({ need_2fa: true, error: "Enter the 6-digit code from your authenticator app (or a recovery code)." }, 401);
      if (!(await checkSecondFactor(env, u, b.code))) { await audit(env, request, u.id, "login_2fa_failed"); throw new HttpError(401, "The code is not right."); }
    }
    await audit(env, request, u.id, "login");
    return startSession(env, request, u.id, { id: u.id, email: u.email, name: u.name, role: u.role, plan: u.plan, email_verified: u.email_verified }, 200);
  }

  if (path === "/api/auth/logout" && m === "POST") {
    const token = readCookie(request, COOKIE);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
  }

  if (path === "/api/auth/change-password" && m === "POST") {
    const u = await requireUser(env, request);
    await rateLimit(env, "chpw:" + u.id, 5, 3600);
    const b = await body(request);
    const np = typeof b.password === "string" ? b.password : "";
    if (np.length < 10 || np.length > 200) throw new HttpError(400, "New password must be 10 to 200 characters.");
    const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(u.id).first();
    if (!(typeof b.current === "string" && await verifyPassword(b.current.slice(0, 200), row.password_hash))) throw new HttpError(403, "The current password is wrong.");
    await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(np), u.id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(u.id, await sha256(readCookie(request, COOKIE))).run(); // other devices are signed out
    await audit(env, request, u.id, "password_changed");
    return json({ ok: true });
  }

  if (path === "/api/me" && m === "GET") {
    const u = await requireUser(env, request);
    return json({ user: u, limits: LIMITS[u.plan] || LIMITS.free });
  }

  if (path === "/api/projects" && m === "GET") {
    const u = await requireUser(env, request);
    const rows = await env.DB.prepare(PROJECT_SQL + " WHERE p.user_id = ? ORDER BY p.created_at").bind(u.id).all();
    return json({ projects: rows.results.map(projectOut) });
  }

  if (path === "/api/projects" && m === "POST") {
    const u = await requireUser(env, request);
    const b = await body(request);
    const name = str(b.name, 60, "Name");
    const domain = cleanDomain(b.domain);
    const lang = b.lang === undefined ? "English" : b.lang;
    if (!LANGS.includes(lang)) throw new HttpError(400, "Unknown language.");
    const keywords = cleanList(b.keywords, 30, 80, "Keywords");
    const countries = cleanList(b.countries, 30, 2, "Countries", COUNTRY_RE);
    const limit = (LIMITS[u.plan] || LIMITS.free).projects;
    const id = uid(), vtoken = b64url(crypto.getRandomValues(new Uint8Array(16)));
    // one statement: inserts only while the user is under the limit, so parallel requests cannot exceed it
    const ins = await env.DB.prepare("INSERT INTO projects (id, user_id, name, domain, lang, keywords, countries, created_at, verify_token) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE (SELECT COUNT(*) FROM projects WHERE user_id = ?2) < ?10")
      .bind(id, u.id, name, domain, lang, JSON.stringify(keywords), JSON.stringify(countries), now(), vtoken, limit).run();
    if (!ins.meta.changes) throw new HttpError(402, `Your ${u.plan} plan allows ${limit} websites.`);
    await audit(env, request, u.id, "project_create", id);
    return json({ project: projectOut(await ownedProject(env, u.id, id)) }, 201);
  }

  let mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})$/);
  if (mm && m === "PATCH") {
    const u = await requireUser(env, request);
    const cur = await ownedProject(env, u.id, mm[1]);
    const b = await body(request);
    const name = b.name === undefined ? cur.name : str(b.name, 60, "Name");
    const lang = b.lang === undefined ? cur.lang : b.lang;
    if (!LANGS.includes(lang)) throw new HttpError(400, "Unknown language.");
    const keywords = b.keywords === undefined ? cur.keywords : JSON.stringify(cleanList(b.keywords, 30, 80, "Keywords"));
    const countries = b.countries === undefined ? cur.countries : JSON.stringify(cleanList(b.countries, 30, 2, "Countries", COUNTRY_RE));
    const archived = b.archived === undefined ? cur.archived : (typeof b.archived === "boolean" ? (b.archived ? 1 : 0) : (() => { throw new HttpError(400, "archived must be true or false."); })());
    await env.DB.prepare("UPDATE projects SET name = ?, lang = ?, keywords = ?, countries = ?, archived = ? WHERE id = ? AND user_id = ?").bind(name, lang, keywords, countries, archived, cur.id, u.id).run();
    await audit(env, request, u.id, "project_update", cur.id);
    return json({ project: projectOut(await ownedProject(env, u.id, cur.id)) });
  }
  if (mm && m === "DELETE") {
    const u = await requireUser(env, request);
    const cur = await ownedProject(env, u.id, mm[1]);
    await env.DB.prepare("DELETE FROM page_checks WHERE project_id = ?").bind(cur.id).run();
    await env.DB.prepare("DELETE FROM google_cache WHERE user_id = ? AND key LIKE ?").bind(u.id, cur.id + ":%").run();
    await env.DB.prepare("DELETE FROM projects WHERE id = ? AND user_id = ?").bind(cur.id, u.id).run();
    await audit(env, request, u.id, "project_delete", cur.id);
    return json({ ok: true });
  }

  mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/checks$/);
  if (mm && m === "POST") {
    const u = await requireUser(env, request);
    const cur = await ownedProject(env, u.id, mm[1]);
    await rateLimit(env, "check:" + u.id, 120, 3600);
    const b = await body(request);
    if (!Number.isInteger(b.score) || b.score < 0 || b.score > 100) throw new HttpError(400, "score must be a whole number from 0 to 100.");
    const issues = Number.isInteger(b.issues) && b.issues >= 0 && b.issues < 1000 ? b.issues : 0;
    const label = str(b.label, 200, "Label");
    await env.DB.prepare("INSERT INTO page_checks (project_id, score, label, issues, created_at) VALUES (?, ?, ?, ?, ?)").bind(cur.id, b.score, label, issues, now()).run();
    await env.DB.prepare("DELETE FROM page_checks WHERE project_id = ? AND id NOT IN (SELECT id FROM page_checks WHERE project_id = ? ORDER BY id DESC LIMIT 50)").bind(cur.id, cur.id).run();
    return json({ project: projectOut(await ownedProject(env, u.id, cur.id)) }, 201);
  }
  if (mm && m === "GET") {
    const u = await requireUser(env, request);
    const cur = await ownedProject(env, u.id, mm[1]);
    const rows = await env.DB.prepare("SELECT score, label, issues, created_at FROM page_checks WHERE project_id = ? ORDER BY id DESC LIMIT 50").bind(cur.id).all();
    return json({ checks: rows.results.map((r) => ({ ...r, at: r.created_at * 1000 })) });
  }

  const helpers = { verifyPassword, requireUser, ownedProject, body, str, hashPassword, waitUntil: (p) => ctx.waitUntil(p) };
  const extra = (await googleRoutes(request, env, url, helpers)) || (await auditRoutes(request, env, url, helpers)) || (await cwvRoutes(request, env, url, helpers)) || (await accountRoutes(request, env, url, helpers)) || (await twofaRoutes(request, env, url, helpers)) || (await aiRoutes(request, env, url, helpers)) || (await verifyRoutes(request, env, url, helpers));
  if (extra) return extra;
  throw new HttpError(404, "Not found.");
}

async function startSession(env, request, userId, user, status) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const t = now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(await sha256(token), userId, t + SESSION_DAYS * 86400, t).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(t).run();
  return json({ user }, status, { "set-cookie": sessionCookie(token, SESSION_DAYS * 86400) });
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(scheduledAudits(env)); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await route(request, env, url, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error("unhandled", e && e.message);
      return json({ error: "Something went wrong on our side." }, 500);
    }
  },
};
