// Website ownership check: the owner puts a secret code on the site (a file or a meta tag) and we look for it.
import { HttpError, json, now, rateLimit, audit } from "./lib.js";
import { fetchChain, readCapped } from "./audits.js";

export async function verifyRoutes(request, env, url, h) {
  const mm = url.pathname.match(/^\/api\/projects\/([A-Za-z0-9-]{1,60})\/verify$/);
  if (!mm || request.method !== "POST") return null;
  const u = await h.requireUser(env, request);
  const p = await h.ownedProject(env, u.id, mm[1]);
  if (p.verified_at) return json({ verified: true, already: true });
  await rateLimit(env, "verify:" + u.id, 20, 3600);
  const token = p.verify_token, origin = new URL("https://" + p.domain + "/");
  let found = false, why = "";
  try {
    const f = await fetchChain(env, new URL("/babaseo-verify.txt", origin), p.domain);
    if (f.res.status === 200 && !f.blocked) found = (await readCapped(f.res, 2000)).trim() === token; else await f.res.body?.cancel();
  } catch (e) { /* try the meta tag */ }
  if (!found) {
    try {
      const f = await fetchChain(env, origin, p.domain);
      if (f.res.status === 200 && !f.blocked) {
        const html = await readCapped(f.res, 300000);
        for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
          if (/name\s*=\s*["']babaseo-verification["']/i.test(tag)) { const c = tag.match(/content\s*=\s*["']([^"']*)["']/i); if (c && c[1].trim() === token) { found = true; break; } }
        }
      } else { why = f.blocked ? "The website redirects to another address that BabaSEO may not follow (only your own domain and its subdomains are allowed)." : f.res.status === 403 || f.res.status === 401 || f.res.status === 429 || f.res.status === 503 ? "Your website answered HTTP " + f.res.status + " to BabaSEO. A firewall, security plugin or bot protection is probably blocking visitors named BabaSEOBot. Allow it, then press Check now again." : "Your website answered HTTP " + f.res.status + " instead of a normal page."; await f.res.body?.cancel(); }
    } catch (e) { why = "BabaSEO could not open " + p.domain + " (no answer within 8 seconds, or a connection/certificate problem)."; }
  }
  if (!found) return json({ verified: false, error: (why || "The page opened, but the code was not in it. If you just added it, clear your site cache (cache plugin) and try again.") + " [checked " + p.domain + "]" }, 409);
  await env.DB.prepare("UPDATE projects SET verified_at = ? WHERE id = ? AND user_id = ?").bind(now(), p.id, u.id).run();
  await audit(env, request, u.id, "project_verified", p.id);
  return json({ verified: true });
}
