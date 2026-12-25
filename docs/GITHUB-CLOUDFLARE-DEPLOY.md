# Deploy BabaSEO from GitHub to Cloudflare (beginner guide)

## Why "This uploader does not yet support projects that require a build process"
That message belongs to the old **Direct Upload** box (for plain static sites). This project is a Worker with a database, so it must be deployed with Wrangler or through **Workers Builds** (Git integration). **There is no build step**: the project has no `npm run build`; leave the Build command empty.

## What you need
A free GitHub account and a free Cloudflare account. Nothing here creates a paid resource. (D1 database, Worker and static files are within the free plan; the hourly Cron needs no paid plan, but crawls on the free plan are limited, see DEPLOYMENT-CHECKLIST.md.)

## Step 1: put the code on GitHub
1. On github.com click **New repository**, name it `babaseo`, choose **Private**, do not add a README. Create it.
2. Unzip `babaseo-cloud.zip` on your computer. In that folder open a terminal and run (replace YOURNAME):
```
git init
git add .
git commit -m "BabaSEO first version"
git branch -M main
git remote add origin https://github.com/YOURNAME/babaseo.git
git push -u origin main
```
3. Check on GitHub that there is **no** `.dev.vars` or `.env` file. The included `.gitignore` already blocks them. Never type a real secret into any file in this folder.

## Step 2: connect Cloudflare
1. Cloudflare dashboard > **Workers & Pages** > **Create** > **Import a repository** (Workers Builds). Allow Cloudflare to read the `babaseo` repository.
2. **Project name must be exactly `babaseo-ai`** (it must match `name` in `wrangler.toml`). Production branch: `main`.
3. Build command: **leave empty**. Deploy command: `npx wrangler deploy` (this is the default).
4. Variables for the build: add `NODE_VERSION` = `22` (the repository also has `.nvmrc`).
5. Save and deploy. On the first deploy Wrangler creates the D1 database `babaseo-db` in your account by itself (needs a Wrangler version with automatic resource creation; this project uses 4.177).

## Step 3: create the tables (once, and after each update that adds a migration)
Workers Builds does not touch your data on its own. Choose one:
- From your computer: `npx wrangler login`, then `npx wrangler d1 migrations apply babaseo-db --remote`
- Or set the Deploy command to `npx wrangler d1 migrations apply babaseo-db --remote && npx wrangler deploy`. Migrations in this project only add things, never delete. Do this only if you accept that every push may change your production database. Take a backup first: `npx wrangler d1 export babaseo-db --remote --output backup.sql` (keep that file out of GitHub).

## Step 4: secrets (never in GitHub)
Cloudflare dashboard > Workers & Pages > babaseo-ai > **Settings > Variables and Secrets** > add as **Secret**: `TOKEN_ENC_KEY` (create with `openssl rand -base64 32`), and only if you use them: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PSI_API_KEY`, `RESEND_API_KEY`, `ANTHROPIC_API_KEY`. Plain variable `MAIL_FROM` for email. The names are listed in `.dev.vars.example`.

## Step 5: first use
Open `https://babaseo-ai.YOURNAME.workers.dev`, register, add your website, publish its verification code, press Check now. After you registered, set `ALLOW_REGISTRATION = "false"` in `wrangler.toml`, commit and push: Cloudflare redeploys by itself.

## Every later update
Change files, `git add . && git commit -m "message" && git push`. Cloudflare builds and deploys automatically. GitHub also runs a check (`.github/workflows/ci.yml`: syntax + `wrangler deploy --dry-run`, no tokens needed).

## If it fails
- Build log says Node too old: set `NODE_VERSION=22`.
- "Worker name mismatch": rename the project/Worker to `babaseo-ai`.
- Site opens but sign-in errors: tables missing, do Step 3.
- Error 1102 on sign-in or crawling: free plan CPU limit, see DEPLOYMENT-CHECKLIST.md (Workers Paid, $5/month, is the fix; not tested by me on real Cloudflare).
- Rollback: Worker > Deployments > choose an older version > Rollback.
