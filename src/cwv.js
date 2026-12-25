// Core Web Vitals through the Google PageSpeed Insights API (v5). Google fetches the page, not this Worker,
// and only pages of the website's own domain can be requested. The API key is an optional Worker secret.
import { HttpError, json, now, rateLimit, audit, requireVerified } from "./lib.js";

const PSI = (env) => env.PSI_API || "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const num = (a, k) => (a && a[k] && typeof a[k].numericValue === "number" ? a[k].numericValue : null);

export function shape(j, strategy, url) {
  const lr = j.lighthouseResult || {}, au = lr.audits || {}, cat = lr.categories || {};
  const score = cat.performance && typeof cat.performance.score === "number" ? Math.round(cat.performance.score * 100) : null;
  const fm = (j.loadingExperience && j.loadingExperience.metrics) || {};
  const f = (k, scale = 1) => (fm[k] && typeof fm[k].percentile === "number" ? { value: fm[k].percentile / scale, category: fm[k].category || null } : null);
  const opp = Object.values(au).filter((a) => a && a.score !== null && a.score !== undefined && a.score < 0.9 && a.details && (a.details.type === "opportunity" || a.details.type === "table") && a.title)
    .sort((x, y) => x.score - y.score).slice(0, 8).map((a) => ({ title: String(a.title).slice(0, 120), display: String(a.displayValue || "").slice(0, 60), score: Math.round(a.score * 100) }));
  return {
    source: "Google PageSpeed Insights API v5", strategy, url, status: "actual",
    performance_score: score,
    lab: { lcp_ms: num(au, "largest-contentful-paint"), cls: num(au, "cumulative-layout-shift"), tbt_ms: num(au, "total-blocking-time"), fcp_ms: num(au, "first-contentful-paint"), speed_index_ms: num(au, "speed-index") },
    field: { exists: !!Object.keys(fm).length, overall: (j.loadingExperience && j.loadingExperience.overall_category) || null, lcp_ms: f("LARGEST_CONTENTFUL_PAINT_MS"), inp_ms: f("INTERACTION_TO_NEXT_PAINT"), cls: f("CUMULATIVE_LAYOUT_SHIFT_SCORE", 100) },
    opportunities: opp,
    lighthouse_version: lr.lighthouseVersion || null,
    note: "Lab data is one simulated run. Field data comes from real Chrome users and only exists for pages with enough traffic.",
  };
}

export async function cwvRoutes(request, env, url, h) {
  const mm = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/cwv$/);
  if (!mm) return null;
  const u = await h.requireUser(env, request);
  const p = await h.ownedProject(env, u.id, mm[1]);
  if (request.method === "GET") {
    const rows = await env.DB.prepare("SELECT strategy, path, fetched_at, data FROM cwv_results WHERE project_id = ? ORDER BY fetched_at DESC, id DESC LIMIT 10").bind(p.id).all();
    return json({ configured: true, has_key: !!env.PSI_API_KEY, results: rows.results.map((r) => ({ ...JSON.parse(r.data), strategy: r.strategy, path: r.path, fetched_at: r.fetched_at })) });
  }
  if (request.method === "POST") {
    requireVerified(p);
    const b = await h.body(request);
    const strategy = b.strategy === "desktop" ? "desktop" : "mobile";
    const path = b.path === undefined || b.path === "" ? "/" : b.path;
    if (typeof path !== "string" || path.length > 200 || !/^\/(?!\/)[^\s#]*$/.test(path)) throw new HttpError(400, "Page path must start with / (for example /pricing).");
    await rateLimit(env, "cwv:" + u.id, 10, 3600);
    const target = "https://" + p.domain + path;
    const q = new URLSearchParams({ url: target, strategy, category: "performance" });
    if (env.PSI_API_KEY) q.set("key", env.PSI_API_KEY);
    let res;
    try { res = await fetch(PSI(env) + "?" + q, { signal: AbortSignal.timeout(55000) }); }
    catch (e) { throw new HttpError(504, "PageSpeed Insights did not answer in time. Try again later."); }
    if (res.status === 429) throw new HttpError(429, "Google PageSpeed quota reached." + (env.PSI_API_KEY ? "" : " Adding a free PageSpeed API key (README) raises the quota."));
    if (!res.ok) {
      let msg = ""; try { msg = ((await res.json()).error || {}).message || ""; } catch (e) {}
      throw new HttpError(502, "PageSpeed Insights could not test this page" + (msg ? ": " + msg.replace(/key=[^&\s]+/g, "key=…").slice(0, 160) : "."));
    }
    const out = shape(await res.json(), strategy, target);
    const t = now();
    await env.DB.prepare("INSERT INTO cwv_results (project_id, strategy, path, fetched_at, data) VALUES (?,?,?,?,?)").bind(p.id, strategy, path, t, JSON.stringify(out)).run();
    await env.DB.prepare("DELETE FROM cwv_results WHERE project_id = ? AND id NOT IN (SELECT id FROM cwv_results WHERE project_id = ? ORDER BY id DESC LIMIT 20)").bind(p.id, p.id).run();
    await audit(env, request, u.id, "cwv_run", p.id);
    return json({ result: { ...out, path, fetched_at: t } }, 201);
  }
  throw new HttpError(405, "Method not allowed.");
}
