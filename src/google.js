// Google OAuth + Search Console + GA4 (read-only). Secrets come from Worker secrets, never from the browser.
// Endpoints can be overridden by env vars; the automated tests point them at a local mock Google.
import { HttpError, json, now, uid, b64, unb64, b64url, sha256, enc, rateLimit, audit } from "./lib.js";

const SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/analytics.readonly"];
const CACHE_SECONDS = 6 * 3600;
const U = (env) => ({
  auth: env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
  token: env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token",
  revoke: env.GOOGLE_REVOKE_URL || "https://oauth2.googleapis.com/revoke",
  gsc: env.GSC_API || "https://www.googleapis.com/webmasters/v3",
  ga4: env.GA4_API || "https://analyticsdata.googleapis.com/v1beta",
  admin: env.GA4_ADMIN_API || "https://analyticsadmin.googleapis.com/v1beta",
});
const configured = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_ENC_KEY);

// ---- encryption of stored tokens (AES-GCM, key from a Worker secret) ----
async function key(env) {
  const raw = unb64(env.TOKEN_ENC_KEY);
  if (raw.length !== 32) throw new HttpError(500, "Server encryption key is not set correctly.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), enc.encode(text));
  return b64(iv) + "." + b64(ct);
}
export async function unseal(env, s) {
  const [iv, ct] = s.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(env), unb64(ct)));
}

async function tokenCall(env, params) {
  const r = await fetch(U(env).token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }), signal: AbortSignal.timeout(15000) });
  let j = {}; try { j = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, j };
}

async function accessToken(env, userId, force = false) {
  const c = await env.DB.prepare("SELECT * FROM google_connections WHERE user_id = ?").bind(userId).first();
  if (!c) throw new HttpError(409, "Google is not connected.");
  if (c.status !== "ok") throw new HttpError(409, "Google sign-in expired or was revoked. Connect Google again.");
  if (!force && c.access_enc && c.access_expires > now() + 60) return unseal(env, c.access_enc);
  const r = await tokenCall(env, { grant_type: "refresh_token", refresh_token: await unseal(env, c.refresh_enc) });
  if (!r.ok) {
    if (r.j.error === "invalid_grant") { await env.DB.prepare("UPDATE google_connections SET status='revoked', access_enc=NULL WHERE user_id=?").bind(userId).run(); throw new HttpError(409, "Google sign-in expired or was revoked. Connect Google again."); }
    throw new HttpError(502, "Google could not refresh the sign-in right now. Try again later.");
  }
  await env.DB.prepare("UPDATE google_connections SET access_enc=?, access_expires=? WHERE user_id=?").bind(await seal(env, r.j.access_token), now() + (Number(r.j.expires_in) || 3600), userId).run();
  return r.j.access_token;
}

// one Google API call: refresh once on 401, retry once on 429/5xx
async function gcall(env, userId, url, init = {}) {
  let tok = await accessToken(env, userId), refreshed = false, retried = false;
  for (;;) {
    const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), authorization: "Bearer " + tok, "content-type": "application/json" }, signal: AbortSignal.timeout(20000) });
    if (r.status === 401 && !refreshed) { refreshed = true; tok = await accessToken(env, userId, true); continue; }
    if ((r.status === 429 || r.status >= 500) && !retried) { retried = true; await new Promise((x) => setTimeout(x, 600)); continue; }
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) {
      const msg = String((j.error && (j.error.message || j.error)) || "Google returned an error").replace(/Bearer\s+\S+/g, "").slice(0, 200);
      if (r.status === 403) throw new HttpError(403, "Google refused access: " + msg);
      if (r.status === 429) throw new HttpError(429, "Google rate limit reached. Try again in a few minutes.");
      throw new HttpError(502, "Google error (" + r.status + "): " + msg);
    }
    return j;
  }
}

const ymd = (d) => d.toISOString().slice(0, 10);
function ranges(days, lag) {
  const end = new Date(Date.now() - lag * 86400000), start = new Date(end.getTime() - (days - 1) * 86400000);
  const pend = new Date(start.getTime() - 86400000), pstart = new Date(pend.getTime() - (days - 1) * 86400000);
  return { cur: [ymd(start), ymd(end)], prev: [ymd(pstart), ymd(pend)] };
}
async function cached(env, userId, k, force, fn) {
  const row = await env.DB.prepare("SELECT data, fetched_at FROM google_cache WHERE key = ? AND user_id = ?").bind(k, userId).first();
  if (row && !force && now() - row.fetched_at < CACHE_SECONDS) return { ...JSON.parse(row.data), fetched_at: row.fetched_at, from_cache: true };
  if (row && force && now() - row.fetched_at < 300) return { ...JSON.parse(row.data), fetched_at: row.fetched_at, from_cache: true, note: "Refreshed less than 5 minutes ago, showing saved data." };
  const data = await fn();
  const t = now();
  await env.DB.prepare("INSERT INTO google_cache (key, user_id, data, fetched_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data, fetched_at=excluded.fetched_at").bind(k, userId, JSON.stringify(data), t).run();
  return { ...data, fetched_at: t, from_cache: false };
}

export async function googleRoutes(request, env, url, h) {
  const path = url.pathname, m = request.method;

  if (path === "/api/google/status" && m === "GET") {
    const u = await h.requireUser(env, request);
    const c = await env.DB.prepare("SELECT status, connected_at FROM google_connections WHERE user_id = ?").bind(u.id).first();
    return json({ configured: configured(env), connected: !!c && c.status === "ok", needs_reconnect: !!c && c.status !== "ok", connected_at: c ? c.connected_at : null });
  }
  if (path === "/api/google/connect" && m === "POST") {
    const u = await h.requireUser(env, request);
    if (!configured(env)) throw new HttpError(503, "Google is not set up on this server yet (see README: Google setup).");
    await rateLimit(env, "gconnect:" + u.id, 10, 3600);
    const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
    await env.DB.prepare("INSERT INTO oauth_states (state_hash, user_id, expires_at) VALUES (?,?,?)").bind(await sha256(state), u.id, now() + 600).run();
    await env.DB.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now()).run();
    const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + "/api/google/callback", response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
    return json({ url: U(env).auth + "?" + q });
  }
  if (path === "/api/google/callback" && m === "GET") {
    // Arrives from Google. The browser may not send our cookie here (SameSite=Strict), so the one-time state identifies the user.
    const back = (msg) => new Response(null, { status: 302, headers: { location: "/#integrations" + (msg ? "?g=" + msg : "") } });
    const state = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
    // Atomic: reading and deleting the state is one statement, so a state can never be used twice, even by parallel requests.
    const row = state && state.length < 200 ? await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ? RETURNING user_id, expires_at").bind(await sha256(state)).first() : null;
    if (url.searchParams.get("error")) return back("denied"); // the state is already used up above
    if (!row || row.expires_at < now() || !code || code.length > 2000 || !configured(env)) return back("bad_state");
    const r = await tokenCall(env, { grant_type: "authorization_code", code, redirect_uri: url.origin + "/api/google/callback" });
    if (!r.ok || !r.j.access_token) return back("token_failed");
    const old = await env.DB.prepare("SELECT refresh_enc FROM google_connections WHERE user_id = ?").bind(row.user_id).first();
    if (!r.j.refresh_token && !old) return back("no_refresh");
    const refreshEnc = r.j.refresh_token ? await seal(env, r.j.refresh_token) : old.refresh_enc;
    await env.DB.prepare("INSERT INTO google_connections (user_id, refresh_enc, access_enc, access_expires, status, connected_at) VALUES (?,?,?,?, 'ok', ?) ON CONFLICT(user_id) DO UPDATE SET refresh_enc=excluded.refresh_enc, access_enc=excluded.access_enc, access_expires=excluded.access_expires, status='ok', connected_at=excluded.connected_at")
      .bind(row.user_id, refreshEnc, await seal(env, r.j.access_token), now() + (Number(r.j.expires_in) || 3600), now()).run();
    await audit(env, request, row.user_id, "google_connect");
    return back("");
  }
  if (path === "/api/google/disconnect" && m === "POST") {
    const u = await h.requireUser(env, request);
    const c = await env.DB.prepare("SELECT refresh_enc FROM google_connections WHERE user_id = ?").bind(u.id).first();
    if (c) {
      try { await fetch(U(env).revoke, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: await unseal(env, c.refresh_enc) }), signal: AbortSignal.timeout(8000) }); } catch (e) { /* still delete our copy */ }
      await env.DB.prepare("DELETE FROM google_connections WHERE user_id = ?").bind(u.id).run();
      await env.DB.prepare("DELETE FROM google_cache WHERE user_id = ?").bind(u.id).run();
      await audit(env, request, u.id, "google_disconnect");
    }
    return json({ ok: true });
  }
  if (path === "/api/google/sites" && m === "GET") {
    const u = await h.requireUser(env, request);
    const out = { gsc: [], ga4: [] };
    const g = await gcall(env, u.id, U(env).gsc + "/sites");
    out.gsc = (g.siteEntry || []).filter((s) => s.permissionLevel !== "siteUnverifiedUser").map((s) => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel }));
    try {
      const a = await gcall(env, u.id, U(env).admin + "/accountSummaries?pageSize=50");
      for (const acc of a.accountSummaries || []) for (const p of acc.propertySummaries || []) out.ga4.push({ property: p.property, displayName: p.displayName });
    } catch (e) { out.ga4_error = e.message; }
    return json(out);
  }

  let mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/google$/);
  if (mm && m === "PUT") {
    const u = await h.requireUser(env, request);
    const p = await h.ownedProject(env, u.id, mm[1]);
    const b = await h.body(request);
    const gsc = b.gsc_site === null || b.gsc_site === "" ? null : b.gsc_site, ga4 = b.ga4_property === null || b.ga4_property === "" ? null : b.ga4_property;
    if (gsc !== null && !(typeof gsc === "string" && gsc.length < 300 && /^(https?:\/\/[^\s]+|sc-domain:[a-z0-9.-]+)$/i.test(gsc))) throw new HttpError(400, "Invalid Search Console property.");
    if (ga4 !== null && !(typeof ga4 === "string" && /^properties\/\d{1,15}$/.test(ga4))) throw new HttpError(400, "Invalid GA4 property.");
    await env.DB.prepare("UPDATE projects SET gsc_site=?, ga4_property=? WHERE id=? AND user_id=?").bind(gsc, ga4, p.id, u.id).run();
    await env.DB.prepare("DELETE FROM google_cache WHERE key LIKE ? AND user_id=?").bind(p.id + ":%", u.id).run();
    return json({ ok: true, gsc_site: gsc, ga4_property: ga4 });
  }

  // Free rank history: for each target keyword, the average position per day straight from Search Console (no paid provider).
  mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/rank-history$/);
  if (mm && m === "GET") {
    const u = await h.requireUser(env, request);
    const p = await h.ownedProject(env, u.id, mm[1]);
    if (!p.gsc_site) throw new HttpError(409, "Choose a Search Console property for this website first.");
    const kws = (JSON.parse(p.keywords || "[]")).slice(0, 10);
    const force = url.searchParams.get("refresh") === "1";
    if (force) await rateLimit(env, "grefresh:" + u.id, 20, 3600);
    const out = await cached(env, u.id, `${p.id}:rank:${kws.join("|").toLowerCase().slice(0, 300)}`, force, async () => {
      const R = ranges(90, 3);
      const rows = await Promise.all(kws.map(async (k) => {
        const x = await gcall(env, u.id, `${U(env).gsc}/sites/${encodeURIComponent(p.gsc_site)}/searchAnalytics/query`, { method: "POST", body: JSON.stringify({ startDate: R.cur[0], endDate: R.cur[1], dimensions: ["date"], dimensionFilterGroups: [{ filters: [{ dimension: "query", operator: "equals", expression: k.toLowerCase() }] }], rowLimit: 100, type: "web" }) });
        const days = (x.rows || []).map((r) => ({ date: r.keys[0], position: r.position, clicks: r.clicks, impressions: r.impressions })).sort((a, b) => (a.date < b.date ? -1 : 1));
        return { keyword: k, days };
      }));
      return { source: "Google Search Console API", property: p.gsc_site, status: "actual", range: R.cur, keywords: rows, note: "Average position per day for the exact query. This is Google's own average over real impressions, not a live check of the results page. Days without impressions have no value." };
    });
    return json(out);
  }

  mm = path.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/(gsc|ga4)$/);
  if (mm && m === "GET") {
    const u = await h.requireUser(env, request);
    const p = await h.ownedProject(env, u.id, mm[1]);
    const days = [7, 28, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 28;
    const force = url.searchParams.get("refresh") === "1";
    if (force) await rateLimit(env, "grefresh:" + u.id, 20, 3600); // forced refresh calls Google; cached reads are not limited
    if (mm[2] === "gsc") {
      if (!p.gsc_site) throw new HttpError(409, "Choose a Search Console property for this website first.");
      const out = await cached(env, u.id, `${p.id}:gsc:${days}`, force, async () => {
        const R = ranges(days, 3); // Search Console API gives finalized data about 2 to 3 days late
        const q = (dims, range, limit) => gcall(env, u.id, `${U(env).gsc}/sites/${encodeURIComponent(p.gsc_site)}/searchAnalytics/query`, { method: "POST", body: JSON.stringify({ startDate: range[0], endDate: range[1], dimensions: dims, rowLimit: limit, type: "web" }) });
        const tot = (x) => (x.rows && x.rows[0]) ? { clicks: x.rows[0].clicks, impressions: x.rows[0].impressions, ctr: x.rows[0].ctr, position: x.rows[0].position } : { clicks: 0, impressions: 0, ctr: 0, position: null };
        const [t, pt, byDate, byQuery, byPage, byCountry, byDevice] = await Promise.all([q([], R.cur, 1), q([], R.prev, 1), q(["date"], R.cur, 100), q(["query"], R.cur, 25), q(["page"], R.cur, 25), q(["country"], R.cur, 10), q(["device"], R.cur, 5)]);
        const rows = (x, k) => (x.rows || []).map((r) => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
        return { source: "Google Search Console API", property: p.gsc_site, status: "actual", range: R.cur, compared_with: R.prev, totals: tot(t), previous: tot(pt), by_date: rows(byDate), queries: rows(byQuery), pages: rows(byPage), countries: rows(byCountry), devices: rows(byDevice), note: "Finalized data only: the last 2 to 3 days are not included." };
      });
      return json(out);
    }
    if (!p.ga4_property) throw new HttpError(409, "Choose a GA4 property for this website first.");
    const out = await cached(env, u.id, `${p.id}:ga4:${days}`, force, async () => {
      const R = ranges(days, 1);
      const rr = (dims, metrics, range, limit) => gcall(env, u.id, `${U(env).ga4}/${p.ga4_property}:runReport`, { method: "POST", body: JSON.stringify({ dateRanges: [{ startDate: range[0], endDate: range[1] }], dimensions: dims.map((name) => ({ name })), metrics: metrics.map((name) => ({ name })), limit }) });
      const M = ["sessions", "engagedSessions", "totalUsers"];
      const flat = (x) => (x.rows || []).map((r) => ({ key: r.dimensionValues.map((d) => d.value).join(" | "), sessions: Number(r.metricValues[0].value), engaged: r.metricValues[1] ? Number(r.metricValues[1].value) : null, users: r.metricValues[2] ? Number(r.metricValues[2].value) : null }));
      const [t, pt, byDate, byChannel, byCountry, byDevice, byPage] = await Promise.all([rr([], M, R.cur, 1), rr([], M, R.prev, 1), rr(["date"], M, R.cur, 100), rr(["sessionDefaultChannelGroup"], M, R.cur, 20), rr(["country"], M, R.cur, 10), rr(["deviceCategory"], M, R.cur, 5), rr(["landingPagePlusQueryString"], M, R.cur, 10)]);
      const tot = (x) => { const r = x.rows && x.rows[0]; return r ? { sessions: Number(r.metricValues[0].value), engaged: Number(r.metricValues[1].value), users: Number(r.metricValues[2].value) } : { sessions: 0, engaged: 0, users: 0 }; };
      return { source: "Google Analytics Data API (GA4)", property: p.ga4_property, status: "actual", range: R.cur, compared_with: R.prev, totals: tot(t), previous: tot(pt), by_date: flat(byDate), channels: flat(byChannel), countries: flat(byCountry), devices: flat(byDevice), landing_pages: flat(byPage), note: "Analytics sessions are visits measured by your tracking code. They are not Search Console clicks." };
    });
    return json(out);
  }
  return null;
}
