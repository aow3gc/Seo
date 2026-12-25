// Integration tests: run against `wrangler dev` (real Workers runtime + local D1).
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (name, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + name + (d ? " | " + d : "")); };
class Client {
  constructor() { this.cookie = ""; }
  async req(method, path, data, h = {}) {
    const headers = { "x-bsa": "1", "content-type": "application/json", ...h };
    if (this.cookie) headers.cookie = this.cookie;
    for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
    const r = await fetch(BASE + path, { method, headers, body: data === undefined ? undefined : (typeof data === "string" ? data : JSON.stringify(data)) });
    const sc = r.headers.get("set-cookie");
    if (sc) { const v = sc.split(";")[0]; this.cookie = v.endsWith("=") ? "" : v; this.raw = sc; }
    let j = {}; try { j = await r.json(); } catch (e) {}
    return { s: r.status, j, h: r.headers };
  }
}
const run = Date.now().toString(36);
const A = new Client(), B = new Client(), X = new Client();
const pw = "correct-horse-battery";

let r = await X.req("GET", "/api/me"); ck("me without login is 401", r.s === 401);
r = await X.req("GET", "/api/projects"); ck("projects without login is 401", r.s === 401);
r = await X.req("POST", "/api/auth/register", { email: "bad", name: "x", password: pw }); ck("bad email refused", r.s === 400);
r = await X.req("POST", "/api/auth/register", { email: `a${run}@example.com`, name: "x", password: "short" }); ck("short password refused", r.s === 400);
r = await A.req("POST", "/api/auth/register", { email: `a${run}@example.com`, name: "Alice", password: pw }); ck("register user A", r.s === 201 && r.j.user.email === `a${run}@example.com`);
ck("cookie is HttpOnly, Secure, SameSite=Strict", /HttpOnly/.test(A.raw) && /Secure/.test(A.raw) && /SameSite=Strict/.test(A.raw));
ck("password hash never returned", !JSON.stringify(r.j).includes("pbkdf2"));
r = await X.req("POST", "/api/auth/register", { email: `A${run}@EXAMPLE.com`, name: "dup", password: pw }); ck("duplicate email (any case) refused", r.s === 409);
r = await A.req("GET", "/api/me"); ck("A is signed in", r.s === 200 && r.j.limits.projects === 5);
r = await B.req("POST", "/api/auth/register", { email: `b${run}@example.com`, name: "Bob", password: pw }); ck("register user B", r.s === 201);

// CSRF
r = await A.req("POST", "/api/projects", { name: "n", domain: "csrf.com" }, { "x-bsa": null }); ck("write without x-bsa header refused (403)", r.s === 403);
r = await A.req("POST", "/api/projects", { name: "n", domain: "csrf.com" }, { origin: "https://evil.example" }); ck("write from another origin refused (403)", r.s === 403);

// projects
r = await A.req("POST", "/api/projects", { name: "Shop", domain: "https://Shop-Example.com/path", keywords: ["shoes"], countries: ["AE", "SA"], lang: "Arabic" });
ck("create project, domain cleaned", r.s === 201 && r.j.project.domain === "shop-example.com" && r.j.project.countries.length === 2, JSON.stringify(r.j).slice(0, 120));
const pid = r.j.project.id;
r = await A.req("POST", "/api/projects", { name: "x", domain: "not a domain" }); ck("bad domain refused", r.s === 400);
r = await A.req("POST", "/api/projects", { name: "x", domain: "a.com", countries: ["usa"] }); ck("bad country code refused", r.s === 400);
r = await A.req("POST", "/api/projects", { name: "x", domain: "a.com", lang: "Klingon" }); ck("unknown language refused", r.s === 400);
r = await A.req("POST", "/api/projects", { name: "x".repeat(61), domain: "a.com" }); ck("too long name refused", r.s === 400);
r = await A.req("POST", "/api/projects", "{not json"); ck("broken JSON refused", r.s === 400);
r = await A.req("POST", "/api/projects", JSON.stringify({ name: "x", domain: "a.com", pad: "y".repeat(25000) })); ck("oversized body refused (413)", r.s === 413);
r = await A.req("POST", "/api/projects", { name: "'; DROP TABLE projects;--", domain: "sqli.com" });
ck("SQL injection text stored as plain text", r.s === 201 && r.j.project.name === "'; DROP TABLE projects;--");
r = await A.req("GET", "/api/projects"); ck("tables still exist after injection text", r.s === 200 && r.j.projects.length === 2);
r = await A.req("POST", "/api/projects", { name: "<script>alert(1)</script>", domain: "xss.com" }); ck("HTML in name is stored as text (UI escapes it)", r.s === 201 && r.j.project.name.startsWith("<script>"));

// isolation
r = await B.req("GET", "/api/projects"); ck("B sees none of A's websites", r.s === 200 && r.j.projects.length === 0);
r = await B.req("PATCH", `/api/projects/${pid}`, { name: "hacked" }); ck("B cannot edit A's website (404)", r.s === 404);
r = await B.req("DELETE", `/api/projects/${pid}`); ck("B cannot delete A's website (404)", r.s === 404);
r = await B.req("POST", `/api/projects/${pid}/checks`, { score: 50, label: "x" }); ck("B cannot add a check to A's website (404)", r.s === 404);
r = await B.req("GET", `/api/projects/${pid}/checks`); ck("B cannot read A's checks (404)", r.s === 404);
r = await A.req("GET", "/api/projects"); ck("A's data unchanged", r.j.projects.some((p) => p.id === pid && p.name === "Shop"));

// update, checks, limits
r = await A.req("PATCH", `/api/projects/${pid}`, { archived: true, keywords: ["a", "b"] }); ck("archive + keywords update", r.s === 200 && r.j.project.archived === true && r.j.project.keywords.length === 2);
r = await A.req("PATCH", `/api/projects/${pid}`, { archived: "yes" }); ck("archived must be boolean", r.s === 400);
r = await A.req("PATCH", `/api/projects/${pid}`, { domain: "other.com", user_id: "x" }); ck("domain and user_id cannot be changed", r.s === 200 && r.j.project.domain === "shop-example.com");
r = await A.req("POST", `/api/projects/${pid}/checks`, { score: 101, label: "x" }); ck("score above 100 refused", r.s === 400);
r = await A.req("POST", `/api/projects/${pid}/checks`, { score: 72.5, label: "x" }); ck("fractional score refused", r.s === 400);
r = await A.req("POST", `/api/projects/${pid}/checks`, { score: 72, label: "https://shop-example.com/", issues: 4 }); ck("save page check", r.s === 201 && r.j.project.last_check.score === 72);
r = await A.req("GET", `/api/projects/${pid}/checks`); ck("check history returned", r.s === 200 && r.j.checks.length === 1);
for (let i = 0; i < 3; i++) await A.req("POST", "/api/projects", { name: "p" + i, domain: `p${i}.com` });
r = await A.req("POST", "/api/projects", { name: "over", domain: "over.com" }); ck("free plan limit of 5 websites (402)", r.s === 402);
r = await A.req("DELETE", `/api/projects/${pid}`); ck("owner can delete", r.s === 200);
r = await A.req("GET", `/api/projects/${pid}/checks`); ck("deleted website is gone (404)", r.s === 404);

// sessions
const oldCookie = A.cookie;
r = await A.req("POST", "/api/auth/logout"); ck("logout", r.s === 200);
const Z = new Client(); Z.cookie = oldCookie; r = await Z.req("GET", "/api/me"); ck("old session token no longer works", r.s === 401);
const F = new Client(); F.cookie = "bsa_session=" + "a".repeat(43); r = await F.req("GET", "/api/me"); ck("forged session token refused", r.s === 401);
r = await A.req("POST", "/api/auth/login", { email: `a${run}@example.com`, password: pw }); ck("login works", r.s === 200);

// brute force
const V = new Client(); let last = 0;
for (let i = 0; i < 7; i++) { r = await V.req("POST", "/api/auth/login", { email: `b${run}@example.com`, password: "wrong-password-" + i }); last = r.s; }
ck("login locked after repeated wrong passwords (429)", last === 429);
r = await V.req("POST", "/api/auth/login", { email: `nobody${run}@example.com`, password: "whatever-pass" }); ck("unknown email gives the same 401 message", r.s === 401 && r.j.error === "Email or password is wrong.");
r = await X.req("GET", "/api/nothing"); ck("unknown API path is 404", r.s === 404);
r = await X.req("GET", "/api/health"); ck("security headers present", r.h.get("x-content-type-options") === "nosniff" && r.h.get("x-frame-options") === "DENY");

// static site
const idx = await fetch(BASE + "/"); const html = await idx.text();
ck("web interface is served", idx.status === 200 && html.includes("BabaSEO AI"));
ck("CSP header on pages", /script-src 'self'/.test(idx.headers.get("content-security-policy") || ""));
ck("no inline script in the page (CSP-safe)", !/<script>[^<]/.test(html));
const th = await fetch(BASE + "/vendor/three.min.js"); ck("3D engine is self-hosted", th.status === 200);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
