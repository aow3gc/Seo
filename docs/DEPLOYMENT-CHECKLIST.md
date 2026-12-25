# Safe deployment checklist (Cloudflare)

Never share your Cloudflare password or API token with anyone, including me. You run these steps yourself.

1. **Node 22.19 or newer** (`node -v`), then `npm install`. (Wrangler 4 requires it; an earlier version of this file said Node 20, which was wrong.)
2. **Database:** `wrangler.toml` has no `database_id` on purpose; the first `wrangler deploy` creates `babaseo-db` in your account. If you created one by hand, add `database_id = "..."` under `[[d1_databases]]`. For GitHub deployment follow docs/GITHUB-CLOUDFLARE-DEPLOY.md.
3. **Apply migrations (0001 to 0007) to the remote database:** `npx wrangler d1 migrations apply babaseo-db --remote`. They only add things; no data is deleted. Back up first if you already have users: `npx wrangler d1 export babaseo-db --remote --output backup.sql`.
4. **Secrets** (each: `npx wrangler secret put NAME`): `TOKEN_ENC_KEY` (32 random bytes, base64: `openssl rand -base64 32`; needed for Google and for 2FA), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optional `PSI_API_KEY`, `RESEND_API_KEY` (+ `MAIL_FROM` var), `ANTHROPIC_API_KEY`. Keys never go into the website files.
5. `npx wrangler deploy --dry-run`, then `npx wrangler deploy`.
6. In Google Cloud Console add the redirect URI `https://YOUR-DOMAIN/api/google/callback`.
7. Register, add your website, publish the verification code, press **Check now**, run the first audit.
8. Change nothing in `_headers` unless you know why: it blocks inline scripts.

## What the Free plan can and cannot do
| Feature | Free | Needs Workers Paid |
|---|---|---|
| Sign-in (PBKDF2, 100k rounds) | May hit the 10 ms CPU limit; **not tested on real Cloudflare** | Reliable |
| Crawler (about 30 pages) | Many subrequests: free plan allows 50 per request, so small sites only | Up to 1000 |
| Automatic audits (Cron) | Not tested on free | Recommended |
| D1, static assets | Yes (within free limits) | - |

## Costs you may meet (nothing here is turned on for you)
PageSpeed (free key, quotas), Resend email (free tier then paid), Anthropic AI (paid per use, limited to 20 requests per user per day in the code). Rank tracking and backlinks need a paid data provider and are **not built**.

## Rollback
`wrangler rollback` returns to the earlier Worker. Migrations are additive and stay in place.
