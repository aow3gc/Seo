// Tests for the crawler/audit, Google OAuth, Search Console and GA4. Uses the mock servers (see mock-servers.mjs).
// These prove our code behaves correctly against the documented API shapes. They are NOT tests against real Google.
import fs from "node:fs";
import { execSync } from "node:child_process";
import { verifyProject } from "./verify-helper.mjs";
const BASE = process.env.BASE || "http://localhost:8787";
let pass = 0, fail = 0;
const ck = (name, ok, d = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS" : "FAIL") + " | " + name + (d ? " | " + String(d).slice(0, 160) : "")); };
const mode = (m) => fs.writeFileSync("/tmp/gmode2", m);
const mlog = () => fs.readFileSync("/tmp/mock2.log", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
class C {
  constructor() { this.cookie = ""; }
  async req(method, path, data, h = {}, follow = "follow") {
    const headers = { "x-bsa": "1", "content-type": "application/json", ...h };
    if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + path, { method, headers, redirect: follow, body: data === undefined ? undefined : JSON.stringify(data) });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    let j = {}; try { j = await r.json(); } catch (e) {}
    return { s: r.status, j, h: r.headers };
  }
}
const run = Date.now().toString(36);
mode("ok"); fs.writeFileSync("/tmp/mock2.log", "");
const A = new C(), B = new C();
await A.req("POST", "/api/auth/register", { email: `fa${run}@example.com`, name: "A", password: "long-enough-pass-1" });
await B.req("POST", "/api/auth/register", { email: `fb${run}@example.com`, name: "B", password: "long-enough-pass-2" });
let r = await A.req("POST", "/api/projects", { name: "Test site", domain: "testsite.example" }); const pid = r.j.project.id;
r = await A.req("POST", "/api/projects", { name: "Shop", domain: "shop.example", countries: ["AE"] }); const sid = r.j.project.id;
await verifyProject(A, pid); await verifyProject(A, sid);

// ---------- audit ----------
r = await B.req("POST", `/api/projects/${pid}/audits`); ck("B cannot audit A's website (404)", r.s === 404);
r = await X().req("POST", `/api/projects/${pid}/audits`); function X() { return new C(); } ck("audit needs sign-in (401)", r.s === 401);
r = await A.req("POST", `/api/projects/${pid}/audits`); ck("audit runs", r.s === 201 && r.j.audit.pages >= 8, JSON.stringify(r.j));
const aid = r.j.audit.id;
r = await A.req("GET", `/api/audits/${aid}?severity=`); const all = []; let pg = 1, d;
do { d = await A.req("GET", `/api/audits/${aid}?page=${pg}`); all.push(...d.j.issues); pg++; } while (d.j.issues.length && all.length < d.j.total);
const codes = (c) => all.filter((i) => i.code === c);
ck("broken page found (404)", codes("broken_link").some((i) => i.url.endsWith("/broken/") && i.severity === "critical"));
ck("noindex page found", codes("noindex").length === 1);
ck("duplicate titles found on both pages", codes("duplicate_title").length === 2);
ck("duplicate descriptions found", codes("duplicate_description").length === 2);
ck("missing description found (page A)", codes("missing_description").some((i) => i.url.endsWith("/a/")));
ck("multiple H1 found (page A)", codes("multiple_h1").some((i) => i.url.endsWith("/a/")));
ck("canonical pointing elsewhere found (page A)", codes("canonical_other").some((i) => i.url.endsWith("/a/")));
ck("image without ALT found (home)", codes("images_no_alt").some((i) => i.url === "https://testsite.example/"));
ck("redirect chain found", codes("redirect_chain").length >= 1);
ck("invalid JSON-LD found", codes("invalid_schema").length === 1);
ck("heading level skip found (page B)", codes("heading_skip").some((i) => i.url.endsWith("/b/")));
ck("robots.txt Disallow respected (private page not fetched)", !mlog().some((l) => l.site && l.site.startsWith("/private/")));
ck("crawler identifies itself with its own user agent", mlog().some((l) => l.site && /BabaSEOBot/.test(l.ua || "")));
ck("sitemap read as valid", d.j.audit.summary.meta.sitemap === "valid" && d.j.audit.summary.meta.sitemapUrls === 4);
ck("mailto and external links are not crawled as pages", !mlog().some((l) => l.site && /example\.org|mailto/.test(l.site)));
ck("every issue has severity and affected URL", all.every((i) => ["critical", "high", "medium", "low"].includes(i.severity) && i.url));
ck("score between 0 and 100", d.j.audit.score >= 0 && d.j.audit.score <= 100, d.j.audit.score);
ck("crawl graph data returned (pages + links)", d.j.crawled.length >= 8 && d.j.edges.length >= 8);
r = await A.req("GET", `/api/audits/${aid}?severity=critical`); ck("severity filter works", r.j.issues.length > 0 && r.j.issues.every((i) => i.severity === "critical"));
r = await A.req("GET", `/api/audits/${aid}?q=dup1`); ck("search filter works", r.j.issues.length > 0 && r.j.issues.every((i) => /dup1/.test(i.url + i.detail + i.code)));
r = await A.req("GET", `/api/audits/${aid}?q=%27%20OR%201%3D1--`); ck("SQL injection in search is harmless", r.s === 200 && r.j.total === 0);
r = await B.req("GET", `/api/audits/${aid}`); ck("B cannot read A's audit (404)", r.s === 404);
r = await A.req("POST", `/api/projects/${pid}/audits`); r = await A.req("GET", `/api/audits/${r.j.audit.id}`); ck("second audit compares with the first", r.j.compare && Array.isArray(r.j.compare.fixed), JSON.stringify(r.j.compare));
r = await A.req("POST", "/api/projects", { name: "Priv", domain: "localhost.example" }); const bad = r.j.project;
r = await A.req("GET", `/api/projects/${pid}/audits`); ck("audit history listed", r.s === 200 && r.j.audits.length >= 2);

// ---------- google ----------
r = await A.req("GET", "/api/google/status"); ck("google configured on server, not connected", r.j.configured === true && r.j.connected === false);
r = await A.req("GET", `/api/projects/${sid}/gsc`); ck("gsc before connecting is refused clearly (409)", r.s === 409);
r = await A.req("POST", "/api/google/connect"); const au = new URL(r.j.url);
ck("auth URL has offline access, consent prompt, both read-only scopes, state", au.searchParams.get("access_type") === "offline" && au.searchParams.get("prompt") === "consent" && /webmasters\.readonly/.test(au.searchParams.get("scope")) && /analytics\.readonly/.test(au.searchParams.get("scope")) && au.searchParams.get("state").length > 20 && au.searchParams.get("redirect_uri").endsWith("/api/google/callback") && au.searchParams.get("client_id") === "cid");
ck("no write scopes requested", !/analytics\.edit|auth\/webmasters(?!\.readonly)/.test(au.searchParams.get("scope").replace(/webmasters\.readonly/g, "")));
const state = au.searchParams.get("state");
const cb = (qs) => fetch(BASE + "/api/google/callback?" + qs, { redirect: "manual" });
let x = await cb("code=GOODCODE&state=wrongstate"); ck("callback with unknown state refused", (x.headers.get("location") || "").includes("bad_state"));
x = await cb("error=access_denied&state=" + state); ck("user denying access handled", (x.headers.get("location") || "").includes("denied"));
x = await cb("code=BADCODE&state=" + state); ck("bad code handled (state already consumed or code refused)", /bad_state|token_failed/.test(x.headers.get("location") || ""));
r = await A.req("POST", "/api/google/connect"); const st2 = new URL(r.j.url).searchParams.get("state");
x = await cb("code=GOODCODE&state=" + st2); ck("callback connects without needing the cookie", x.status === 302 && x.headers.get("location") === "/#integrations", x.headers.get("location"));
x = await cb("code=GOODCODE&state=" + st2); ck("state cannot be used twice", (x.headers.get("location") || "").includes("bad_state"));
r = await A.req("GET", "/api/google/status"); ck("now connected", r.j.connected === true);
const dump = execSync(`npx wrangler d1 execute babaseo-db --local --command "SELECT refresh_enc, access_enc FROM google_connections" --json 2>/dev/null`, { encoding: "utf8" });
ck("tokens are stored encrypted (not readable in the database)", dump.includes("refresh_enc") && !dump.includes("RT-SECRET-1") && !dump.includes("AT-0"));
r = await B.req("GET", "/api/google/status"); ck("B is not connected (per-user connection)", r.j.connected === false);
r = await B.req("GET", "/api/google/sites"); ck("B cannot use A's Google connection", r.s === 409);
r = await A.req("GET", "/api/google/sites"); ck("lists verified GSC properties and GA4 properties", r.s === 200 && r.j.gsc.length === 2 && !r.j.gsc.some((s) => /other\.example/.test(s.siteUrl)) && r.j.ga4[0].property === "properties/123456", JSON.stringify(r.j));
r = await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "javascript:alert(1)", ga4_property: null }); ck("invalid GSC property refused", r.s === 400);
r = await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: null, ga4_property: "properties/12;DROP" }); ck("invalid GA4 property refused", r.s === 400);
r = await B.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "https://shop.example/" }); ck("B cannot set A's property (404)", r.s === 404);
r = await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "https://shop.example/", ga4_property: "properties/123456" }); ck("property saved", r.s === 200);
fs.writeFileSync("/tmp/mock2.log", "");
r = await A.req("GET", `/api/projects/${sid}/gsc?days=28`);
ck("GSC data: totals, previous period, provenance", r.s === 200 && r.j.totals.clicks === 1000 && r.j.previous.clicks === 800 && r.j.source === "Google Search Console API" && r.j.status === "actual" && r.j.fetched_at > 0 && r.j.range.length === 2 && r.j.compared_with.length === 2, JSON.stringify(r.j).slice(0, 200));
ck("GSC data: queries, pages, countries, devices, by date", r.j.queries.length === 3 && r.j.pages.length === 2 && r.j.countries.length === 3 && r.j.devices.length === 2 && r.j.by_date.length === 28);
ck("GSC range ends 3 days ago (finalized data)", r.j.range[1] === new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10));
const calls1 = mlog().filter((l) => /searchAnalytics/.test(l.path || "")).length;
r = await A.req("GET", `/api/projects/${sid}/gsc?days=28`); const calls2 = mlog().filter((l) => /searchAnalytics/.test(l.path || "")).length;
ck("second view uses the saved copy (no new Google calls)", r.j.from_cache === true && calls2 === calls1 && calls1 === 7, `${calls1} then ${calls2}`);
r = await A.req("GET", `/api/projects/${sid}/gsc?days=28&refresh=1`); ck("refresh within 5 minutes does not hammer Google", r.j.from_cache === true && mlog().filter((l) => /searchAnalytics/.test(l.path || "")).length === calls2);
r = await A.req("GET", `/api/projects/${sid}/gsc?days=5`); ck("unsupported period falls back to 28 days", r.j.range && r.j.by_date.length > 0);
r = await A.req("GET", `/api/projects/${sid}/ga4?days=28`);
ck("GA4 data: totals, previous period, provenance", r.s === 200 && r.j.totals.sessions === 5000 && r.j.previous.sessions === 4500 && /Analytics Data API/.test(r.j.source) && r.j.channels.some((c) => c.key === "Organic Search") && r.j.countries.length === 2 && r.j.landing_pages.length === 2, JSON.stringify(r.j).slice(0, 200));
ck("GA4 note separates analytics sessions from Search Console clicks", /not Search Console clicks/.test(r.j.note));
r = await B.req("GET", `/api/projects/${sid}/gsc`); ck("B cannot read A's Google data (404)", r.s === 404);

// token refresh, retry, revocation
await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "https://shop.example/", ga4_property: "properties/123456" }); // clears cache
mode("stale"); fs.writeFileSync("/tmp/mock2.log", "");
r = await A.req("GET", `/api/projects/${sid}/gsc?days=7`); ck("expired access token is refreshed once and the call succeeds", r.s === 200 && mlog().some((l) => l.path === "/token" && /refresh_token/.test(l.body)), r.s);
mode("flaky"); await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "https://shop.example/", ga4_property: "properties/123456" });
r = await A.req("GET", `/api/projects/${sid}/ga4?days=7`); ck("one temporary Google 500 is retried and succeeds", r.s === 200, r.s + " " + JSON.stringify(r.j).slice(0, 100));
mode("403"); await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "https://shop.example/", ga4_property: "properties/123456" });
r = await A.req("GET", `/api/projects/${sid}/gsc?days=90`); ck("Google 403 shown as a clear error, token text removed", r.s === 403 && !/AT-\d/.test(JSON.stringify(r.j)) && /refused access/.test(r.j.error), JSON.stringify(r.j));
mode("revoked"); await A.req("PUT", `/api/projects/${sid}/google`, { gsc_site: "https://shop.example/", ga4_property: "properties/123456" });
await A.req("GET", "/api/google/sites"); // may use cached token
const dbq = execSync(`npx wrangler d1 execute babaseo-db --local --command "UPDATE google_connections SET access_expires = 0" --json 2>/dev/null`, { encoding: "utf8" });
r = await A.req("GET", `/api/projects/${sid}/ga4?days=90`); ck("revoked sign-in gives a clear 'connect again' message (409)", r.s === 409 && /Connect Google again/.test(r.j.error), JSON.stringify(r.j));
r = await A.req("GET", "/api/google/status"); ck("status shows reconnect needed", r.j.connected === false && r.j.needs_reconnect === true);
mode("ok"); r = await A.req("POST", "/api/google/connect"); x = await cb("code=GOODCODE&state=" + new URL(r.j.url).searchParams.get("state"));
r = await A.req("GET", "/api/google/status"); ck("reconnecting works after revocation", r.j.connected === true);
fs.writeFileSync("/tmp/mock2.log", "");
r = await A.req("POST", "/api/google/disconnect"); ck("disconnect asks Google to revoke and deletes our copy", r.s === 200 && mlog().some((l) => l.path === "/revoke" && /RT-SECRET-1/.test(l.body)));
r = await A.req("GET", "/api/google/status"); ck("disconnected", r.j.connected === false && r.j.needs_reconnect === false);
r = await A.req("GET", `/api/projects/${sid}/gsc`); ck("no Google data kept after disconnect", r.s === 409);
r = await A.req("GET", "/api/me"); ck("no secrets in /api/me", !/RT-SECRET|csec|TOKEN_ENC/.test(JSON.stringify(r.j)));

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
