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

## Scorecard scan

New round → **Scan the scorecard** sends a shrunk photo to `POST /api/scan-card`, which asks Claude (Anthropic API) to read par, stroke index and tee ratings, then checks the result (`src/engine/scorecard.ts`). The organiser reviews it against their photo before creating the round, and the course is saved to the library with source `scan`.

- Needs the Worker secret `ANTHROPIC_API_KEY` (Cloudflare dashboard → Workers → golfshou → Settings → Variables and Secrets → Add → type Secret). Without it the button says scan isn't switched on.
- Optional variable `SCAN_MODEL` (default `claude-sonnet-5-5`).
- Limit: 20 scans per account per 24 hours (table `scans`).
- Local testing: put `ANTHROPIC_API_KEY=...` in `golf/.dev.vars` (git-ignored).
