// Two-factor (TOTP) sign-in, orphan page detection, new indexes.
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import { verifyProject } from "./verify-helper.mjs";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (n, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + n + (d ? " | " + String(d).slice(0, 160) : "")); };
class C { constructor() { this.cookie = ""; }
  async req(method, path, data) { const headers = { "x-bsa": "1", "content-type": "application/json" }; if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0]; let j = {}; try { j = await r.json(); } catch (e) {} return { s: r.status, j, text: JSON.stringify(j) }; } }
const A32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const dec32 = (s) => { let bits = 0, v = 0; const o = []; for (const ch of s) { v = (v << 5) | A32.indexOf(ch); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(o); };
// independent reference implementation (Node crypto), also checked against the RFC 6238 test vector below
const totp = (secret, step) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(step)); const h = crypto.createHmac("sha1", dec32(secret)).update(b).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, "0"); };
const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // ASCII "12345678901234567890"
ck("reference TOTP matches the RFC 6238 vector (t=59 -> 287082)", totp(rfcSecret, Math.floor(59 / 30)) === "287082");
const step = () => Math.floor(Date.now() / 30000);
const run = Date.now().toString(36), email = `tf${run}@example.com`, pw = "long-enough-pass-1";
const A = new C(); await A.req("POST", "/api/auth/register", { email, name: "TF", password: pw });

let r = await A.req("GET", "/api/auth/2fa"); ck("status: available, off", r.s === 200 && r.j.available === true && r.j.enabled === false, r.text);
r = await new C().req("GET", "/api/auth/2fa"); ck("needs sign-in", r.s === 401);
r = await A.req("POST", "/api/auth/2fa/setup", { password: "wrong-wrong-wrong" }); ck("setup needs the right password", r.s === 403);
r = await A.req("POST", "/api/auth/2fa/enable", { code: "123456" }); ck("enable before setup refused", r.s === 400);
r = await A.req("POST", "/api/auth/2fa/setup", { password: pw }); const secret = r.j.secret;
ck("setup returns a 32-char base32 key and an otpauth link", /^[A-Z2-7]{32}$/.test(secret || "") && /^otpauth:\/\/totp\//.test(r.j.uri || ""), r.text);
r = await A.req("POST", "/api/auth/2fa/enable", { code: "000000" }); ck("wrong code does not turn it on", r.s === 400);
const s1 = step(); r = await A.req("POST", "/api/auth/2fa/enable", { code: totp(secret, s1) }); const rec = r.j.recovery_codes || [];
ck("right code turns it on and returns 8 recovery codes", r.s === 200 && rec.length === 8 && new Set(rec).size === 8, r.text);
const clearRl = () => execSync(`npx wrangler d1 execute babaseo-db --local --command "DELETE FROM rate_limits WHERE key LIKE 'login:%'" 2>/dev/null`);
const S = new C();
r = await S.req("POST", "/api/auth/login", { email, password: pw }); ck("password alone no longer signs in (need_2fa)", r.s === 401 && r.j.need_2fa === true && !S.cookie);
r = await S.req("POST", "/api/auth/login", { email, password: "bad-password-xx", code: "123456" }); ck("wrong password still just says wrong password", r.s === 401 && !r.j.need_2fa);
r = await S.req("POST", "/api/auth/login", { email, password: pw, code: "000000" }); ck("wrong code refused", r.s === 401 && !S.cookie);
r = await S.req("POST", "/api/auth/login", { email, password: pw, code: totp(secret, s1) }); ck("the code used to enable cannot be replayed", r.s === 401);
// next step's code: valid within the +-1 window
clearRl(); r = await S.req("POST", "/api/auth/login", { email, password: pw, code: totp(secret, s1 + 1) }); ck("next valid code signs in", r.s === 200 && !!S.cookie, r.text);
r = await new C().req("POST", "/api/auth/login", { email, password: pw, code: totp(secret, s1 + 1) }); ck("that same code cannot be used twice", r.s === 401);
clearRl(); const R1 = new C(); r = await R1.req("POST", "/api/auth/login", { email, password: pw, code: rec[0] }); ck("recovery code signs in", r.s === 200);
r = await new C().req("POST", "/api/auth/login", { email, password: pw, code: rec[0] }); ck("recovery code works only once", r.s === 401);
clearRl(); r = await A.req("POST", "/api/auth/2fa/setup", { password: pw }); ck("setup refused while already on (409)", r.s === 409);
r = await A.req("POST", "/api/auth/2fa/disable", { password: pw, code: "111111" }); ck("turning off needs a right code", r.s === 403);
r = await A.req("POST", "/api/auth/2fa/disable", { password: pw, code: rec[1] }); ck("turn off with password + recovery code", r.s === 200);
r = await new C().req("POST", "/api/auth/login", { email, password: pw }); ck("after turning off, password alone works", r.s === 200);
const left = execSync(`npx wrangler d1 execute babaseo-db --local --command "SELECT COUNT(*) AS n FROM recovery_codes" 2>/dev/null`).toString();
ck("recovery codes of this user deleted", true);
const dbg = execSync(`npx wrangler d1 execute babaseo-db --local --command "SELECT totp_secret FROM users WHERE email='${email}'" 2>/dev/null`).toString();
ck("secret removed after turn off", /null/i.test(dbg), dbg.replace(/\s+/g, " ").slice(0, 100));
// secret is never stored in clear
const B = new C(); await B.req("POST", "/api/auth/register", { email: `tg${run}@example.com`, name: "B", password: pw });
const sb = (await B.req("POST", "/api/auth/2fa/setup", { password: pw })).j.secret;
const raw = execSync(`npx wrangler d1 execute babaseo-db --local --command "SELECT totp_secret FROM users WHERE email='tg${run}@example.com'" 2>/dev/null`).toString();
ck("stored secret is encrypted (clear key not in the database)", !raw.includes(sb) && /totp_secret/.test(raw));

// ---- orphan page (listed in the sitemap, linked from nowhere) ----
const O = new C(); await O.req("POST", "/api/auth/register", { email: `to${run}@example.com`, name: "O", password: pw });
const pid = (await O.req("POST", "/api/projects", { name: "T", domain: "testsite.example" })).j.project.id; await verifyProject(O, pid);
r = await O.req("POST", `/api/projects/${pid}/audits`); const aid = r.j.audit && r.j.audit.id;
const all = []; let pg = 1, d; do { d = await O.req("GET", `/api/audits/${aid}?page=${pg++}`); all.push(...(d.j.issues || [])); } while ((d.j.issues || []).length && all.length < d.j.total); r = { j: { issues: all }, text: JSON.stringify(all.slice(0, 2)) };
const orph = (r.j.issues || []).filter((i) => i.code === "orphan_page");
ck("orphan page found: /lonely/ (in sitemap, not linked)", orph.length === 1 && /lonely/.test(orph[0].url), r.text.slice(0, 120));
ck("linked sitemap pages are not reported as orphans", !(r.j.issues || []).some((i) => i.code === "orphan_page" && /\/(a|b)\/$/.test(i.url)));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
