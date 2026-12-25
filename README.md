# BabaSEO AI (Cloudflare edition) — Phases 2 to 8

Dashboard + real backend on Cloudflare Workers and D1 (database).

What works:
- Sign up / sign in, secure sessions, websites per user (free plan: 5).
- Technical SEO audit: a polite crawler (own domain only, robots.txt respected, 30 pages per audit) with severity levels, explanations, fixes, search, filters, paging, comparison with the previous audit, and a 3D crawl map drawn from the real crawl.
- Google Search Console and GA4 (read-only) with OAuth, encrypted tokens, caching (6 hours), previous-period comparison and data provenance. Search Console clicks and Analytics sessions are shown separately.
- Dashboard, Traffic, Keywords (your own Search Console queries), Reports (copy or print), page check, 3D world map.
- Every number shows its source, last sync, status and comparison period. Anything without a real source stays "Unavailable".

Also built: Core Web Vitals (PageSpeed), AI assistant (needs your own key), automatic audits and alerts (Cron), email verification and password reset (needs Resend), optional two-factor sign-in, website ownership verification, free rank history from Search Console.

Not built (needs a paid data provider or more work): live SERP rank tracking, backlinks, competitors, keyword volume/difficulty/CPC, index inspection, billing, teams/organizations. These screens say "No data available"; nothing is invented.

## Deploy
Recommended: GitHub + Cloudflare Workers Builds (automatic deploy on every push). Step by step for beginners: **docs/GITHUB-CLOUDFLARE-DEPLOY.md**.
Manual way (Node.js 22.19 or newer): `npm install`, `npx wrangler login` (you approve it in your own browser; never give your password or token to anyone), `npm run deploy`, then `npm run db:remote` to create the tables. See docs/DEPLOYMENT-CHECKLIST.md for secrets.

## Google setup (needed only for Search Console and GA4)
1. Google Cloud Console: create a project, enable "Google Search Console API", "Google Analytics Data API" and "Google Analytics Admin API".
2. OAuth consent screen: add yourself as a test user. Credentials > Create OAuth client ID > Web application. Authorized redirect URI: `https://YOUR-ADDRESS/api/google/callback` (exactly).
3. Add three secrets (never put them in files): 
   - `npx wrangler secret put GOOGLE_CLIENT_ID`
   - `npx wrangler secret put GOOGLE_CLIENT_SECRET`
   - `npx wrangler secret put TOKEN_ENC_KEY` — paste the output of `openssl rand -base64 32`
4. Run `npm run db:remote` again (adds the new tables), then `npm run deploy`.
5. In the app: Integrations > Connect Google, then choose the properties for each website.
Note: while the consent screen is in "Testing", Google may expire sign-ins after about 7 days. Press Reconnect when asked.

## Run on your computer
`npm run db:local`, then `npm run dev`, open http://localhost:8787. Tests: in three terminals run `npm run mocks`, `npm run dev:test`, then `npm test` (uses a fake Google and a fake website; it never contacts real services).

## Security built in
- Passwords: PBKDF2-SHA256 (100,000 rounds), unique salt. Sessions: random token, only its hash is stored; cookie is HttpOnly, Secure, SameSite=Strict; 7 days.
- CSRF: every write needs the `x-bsa` header and a matching Origin.
- Every database query is parameterized; every query filters by the signed-in user, so one account cannot read or change another's data.
- Login lockout (5 wrong tries per 15 minutes per address+email), sign-up limit, request size limit, input validation, audit log table.
- Content-Security-Policy: scripts only from this site. The 3D engine (three.js r128) is hosted inside this project.

## Known limits (honest)
- **Cloudflare plan:** the free Workers plan allows only 10 ms of CPU per request. Password hashing (100,000 PBKDF2 rounds) and crawling can exceed that and fail with error 1102. Use the Workers Paid plan (about 5 USD per month). I could not test on a real Cloudflare plan.
- **Google was tested only against a fake Google server** that follows the documented API shapes. It has not been tried with real Google. Expect to fix small differences on first real use, and check numbers against the Search Console and GA4 websites yourself.
- The crawler checks one site at a time, at most 30 pages, and cannot run JavaScript, so pages built only by JavaScript are not seen.
- Core Web Vitals and mobile usability are not measured (they need PageSpeed Insights).
- Search Console data lags 2 to 3 days, so the last days are missing by design.
- Email verification and password reset exist but only work after you set up Resend (see Email setup); until then public sign-up has no email checks, so keep `ALLOW_REGISTRATION = "false"` after you registered.
- The audit_log is written but has no screen yet.
- Rate limiting uses the database; for heavy traffic add Cloudflare's WAF rate limiting rules.
- Passwords are limited to 100,000 PBKDF2 rounds, the maximum Cloudflare Workers allows.
- Tested locally on the real Workers runtime (workerd) with a local database. It was NOT deployed to a real Cloudflare account by me.
- The page check reads HTML you paste. It does not fetch other sites (a safe crawler comes in a later phase).


## Automatic audits and alerts (optional, needs Workers Paid)
`wrangler.toml` contains a Cron Trigger that runs every hour and audits at most 2 websites that are due (set per website under SEO Audit: weekly or monthly). A crawl makes many web requests, so this needs the Workers Paid plan; on the free plan remove the `[triggers]` lines. Alert emails need the email setup below and a confirmed email address. Optionally set `APP_URL = "https://your-address"` under `[vars]` so alerts include a link. Run `npm run db:remote` once (adds columns). Tested locally with Wrangler's test-scheduled endpoint, not on real Cloudflare Cron.

## AI assistant (optional)
Create an API key at console.anthropic.com, then `npx wrangler secret put ANTHROPIC_API_KEY`. The model defaults to `claude-sonnet-5-5`; change it with `AI_MODEL` under `[vars]` in `wrangler.toml`. Each request uses a little of your own API credit; the app allows 20 per user per day. Only your audit data is sent. Tested against a mock, not the real API.

## Email setup (password reset and email confirmation)
Without it, "Forgot password" says email is not set up and nothing else breaks. To enable it: create an account at resend.com, verify your sending domain there, create an API key, then
`npx wrangler secret put RESEND_API_KEY` and put your sender in `wrangler.toml` under `[vars]` as `MAIL_FROM = "BabaSEO <noreply@yourdomain.com>"`. Run `npm run db:remote` once (adds tables). Links use the part after `#`, which browsers never send to servers. Not tested against real Resend, only against a mock.

## PageSpeed / Core Web Vitals (optional key)
The Core Web Vitals page works without a key but Google's shared quota is small. For reliable use create a free API key (Google Cloud Console, enable "PageSpeed Insights API", then Credentials) and run `npx wrangler secret put PSI_API_KEY`. Re-run `npm run db:remote` once (adds a table).

## Tests (run locally)
Start `npm run mocks` and `npm run dev:test` in two terminals, then `npm test` (API 50, features 64, regression 41, Core Web Vitals 23, account 27, AI 26, schedule 21 checks). They use a fake Google server and fake website; they do not prove anything about real Google.

## Reports
See `docs/BUG-REPORT.md` and `docs/SECURITY-REPORT.md`.

## Website ownership verification (new)
Each website you add gets a secret code (Websites page). Audits and speed tests only run after you prove you own the site: put the code in `https://YOURSITE/babaseo-verify.txt` **or** add `<meta name="babaseo-verification" content="CODE">` to your home page, then press **Check now**. Sites added before this update must be verified once. Run `npx wrangler d1 migrations apply babaseo-db --remote` to add the new columns (migration 0006).

## Two-factor sign-in (optional)
Settings > Two-factor sign-in. Needs the `TOKEN_ENC_KEY` secret. Works with any authenticator app (type the setup key; no QR code is drawn). Save the 8 recovery codes; each works once. Run migration 0007. See `docs/DEPLOYMENT-CHECKLIST.md`.

## Rank Tracker (free version)
Uses only the free Search Console API: for each target keyword (max 10) it shows the real average position per day for the last ~90 days, and the change since the first day. A keyword needs impressions to appear. This is **not** a live Google results check; exact rankings by country/device and backlink data need a paid provider and are not built (shown as "No data available").
