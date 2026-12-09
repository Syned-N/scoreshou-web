# PickleShou / PadelShou

Live pickleball and padel scoring on every phone, mixed-partner rotations across courts, standings, and who pays whom (PayNow). Never holds or moves money. Part of ScoreShou (Pull Factor Pte. Ltd.).

- pickleshou.com opens pickleball, padelshou.com opens padel (one app, sport chosen per session).
- Pickleball: side-out (0-0-2) or rally scoring, to 11/15/21, win by 1 or 2, 1 game or best of 3/5, doubles or singles.
- Padel: golden point or advantage, 1 set or best of 3, tie-break at 6-6, optional super tie-break decider.
- A live match is stored as the list of rally winners; the score is replayed from it, so undo is exact and two phones can't double-count a point.

## Develop
```
npm install
npm test           # scoring, rotation and money tests
npm run build
npx wrangler dev   # http://localhost:8787/?sport=padel to try padel locally
```

## Deploy (Cloudflare Workers Builds)
Root directory `racket`, build `npm run build`, deploy `npx wrangler deploy`, custom domains pickleshou.com and padelshou.com.
