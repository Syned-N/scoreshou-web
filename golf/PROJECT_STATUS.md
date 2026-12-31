# GolfShou project status

**Phase 2 is awaiting review.** PR [#15](https://github.com/Syned-N/scoreshou-web/pull/15) is open from `codex/heritage-home` into `staging`. Do not merge or start phase 3 before approval.

## Current work

Welcome, Home and shared controls follow the [design system](design/DESIGN_SYSTEM.md). Use the scenic reference for composition. Keep only the gold pin, gold Cormorant Garamond Bold Italic wordmark and “MORE THAN A SCORE.” in Inter. Use Inter for all other text.

Primary pills use the Fairway-to-Imperial-Jade gradient, 1px Antique Gold stroke and soft gold glow. Keep the solid Porcelain pill input with gold person icon, 16px Porcelain cards with 16px padding, 12px secondary button corners, 4px spacing grid and 48px minimum tap targets.

Cheeky is largest on Welcome. Mask its rock. Focused is second largest on Home. Ground both on grass with contact shadows. Keep the small disclaimer, five navigation tabs and coloured player initials. Keep Keeper art away from money and payment surfaces.

## Verification and boundaries

- From `golf/`, run `npm run build` for type checking and the local Vite build, then `npm test -- --run`. Preserve the 399-test baseline.
- Review at 390px in Light and Night, using fictional players, Larkspur Glen and in-memory responses. Verify both signs of the calculated total and check compact screens for tab overlap.
- Leave scoring and settlement code unchanged. Retain scanning, course editing and finish-round as secondary actions.
- No deployments, production access, database connections or work on `main`. Push revisions only to the PR branch.
