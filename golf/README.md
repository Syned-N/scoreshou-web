# GolfShou

Golf side games for a group: live scores on every phone, match play (front / back / overall with strokes), skins, Stableford and net medal pots, and one list of who pays whom with PayNow QR codes. It never holds or moves money.

Part of ScoreShou (Pull Factor Pte. Ltd.).

## How it runs

One Cloudflare Worker (`worker/index.ts`) serves the React app from `dist/` and the API under `/api/*`, backed by a D1 database (binding `DB`). Tables are created on the first API request. No email or passwords: each phone holds a secret token; the database stores only its hash. Phones poll the round every 3 seconds for changes.

## Develop

```
npm install
npm test            # game engine tests
npm run build       # typecheck + build the app into dist/
npx wrangler dev    # app + API + local D1 on http://localhost:8787
```

## Deploy (Cloudflare Workers Builds, from this repo)

- Root directory: `golf`
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Custom domain: golfshou.com

The first deploy creates the `golfshou` D1 database automatically.

## Staging

A separate copy for prototypes and upgrades: its own Worker (`golfshou-staging`) and its **own D1 database** (`golfshou-staging`), so tests never touch real players' rounds. Defined in `wrangler.toml` under `[env.staging]`.

- Builds from the `staging` branch; the live site keeps building from `main`.
- URL: `golfshou-staging.<account>.workers.dev`. No custom domain, so golfshou.com is never involved.
- Staging builds show an orange **STAGING** bar, say "(staging)" in the tab title, and ask search engines not to index them. Live builds contain none of this.
- The database starts empty; tables are created on the first request. Don't copy live data into it: it holds real players' names and PayNow numbers.
- Scan needs its own `ANTHROPIC_API_KEY` secret on the `golfshou-staging` Worker; without one, scan just says it isn't switched on.

Cloudflare Workers Builds, second project (Workers → Create → Import a repository, same repo):

- Worker name: `golfshou-staging`
- Production branch: `staging`
- Root directory: `golf`
- Build command: `npm run build:staging`
- Deploy command: `npx wrangler deploy --env staging`
- Non-production branch builds: off

From a laptop instead: `npm run deploy:staging`. Local run against a local staging DB: `npm run dev:staging`.

Workflow: branch off `staging`, test on the staging URL, then merge `staging` into `main` to go live.

## Scorecard scan

New round → **Scan the scorecard** sends a shrunk photo to `POST /api/scan-card`, which asks Claude (Anthropic API) to read par, stroke index and tee ratings, then checks the result (`src/engine/scorecard.ts`). The organiser reviews it against their photo before creating the round, and the course is saved to the library with source `scan`.

- Needs the Worker secret `ANTHROPIC_API_KEY` (Cloudflare dashboard → Workers → golfshou → Settings → Variables and Secrets → Add → type Secret). Without it the button says scan isn't switched on.
- Optional variable `SCAN_MODEL` (default `claude-sonnet-5-5`).
- Limits per 24 hours (table `scans`): 20 per account, 40 per network (IP), and 300 across the whole app. Change the app-wide cap with the variable `SCAN_DAILY_CAP`. Scans and club-site imports both count.
- Club-site imports follow at most 4 redirects, and every hop must pass the same address check as the link itself.
- Local testing: put `ANTHROPIC_API_KEY=...` in `golf/.dev.vars` (git-ignored).
