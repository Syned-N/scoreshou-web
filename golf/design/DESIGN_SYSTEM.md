# GolfShou design system

## Reference and scope

Use the central phone in [scenic_reference.png](https://github.com/Syned-N/scoreshou-web/blob/0125ad4/golf/design/scenic_reference.png) for the warm light, open landscape, grass and grounded character. The written rules below take precedence. Ignore the reference lettering and extra tagline. The Light and Night backgrounds are original scenic illustrations in `public/scenes/welcome-{day,night}.webp`. Keep text, characters and controls in the app layer.

## Type and colour

- On Welcome and Home, follow header_reference.jpg at ca7f127. Set GolfShou in Cormorant Garamond Bold Italic with a cream-to-gold gradient (#FFF6D6, #EBC75A, #C79A35). Clip the f just below the baseline. Center the pennant and mountain line 6px above the letters. Feather deep sky blue and jade behind the header to maintain 3:1 contrast without a text halo. Reserve bright gold for this lettering, flag, mountain line and tagline rules.
- Use Inter elsewhere, with labels at 600 and buttons and headings at 700. Keep “MORE THAN A SCORE.” as the only tagline, in Porcelain Inter 600 at 13px with 0.18em tracking between gold rules.
- Use Imperial Jade `#10382B`, Fairway `#0E6B45`, Porcelain `#F6F5EF` and Antique Gold. Reserve Ember `#E8551C` for small accents.
- Show positive live totals in Fairway and negative totals in red. Keep signs and currency codes visible. Use the calculated balance and round currency.

## Controls and layout

- Primary actions are pills with a vertical gradient from Fairway at the top to Imperial Jade at the bottom. Use a 1.5px Antique Gold border, a thin inner top highlight and a `0 0 20px rgba(184,154,94,0.55)` glow. On Welcome Light, use a 2px rim, a jade outer edge and a stronger glow over grass.
- Use solid Porcelain and a gold person icon for the fully rounded name field. Use a 12px radius for secondary buttons.
- Use a 4px spacing grid, 16px card padding, 16px corners and solid Porcelain card surfaces. Make tap targets at least 48px tall.
- Keep the floating jade bar with a gold active tile. The five destinations in order are Home, Players, Games, Score and Settle. Allow room for the bottom safe area.
- On Welcome keep the financial disclaimer small and legible. On Home keep Rounds, the active round, New round and Join by code above navigation at normal text size. Allow scrolling for extra content and larger type.

## Keeper

Use Cheeky on Welcome as the largest pose and Focused on Home as the second largest. Keep the paws and golf ball on the grass, with a low, soft contact shadow. The Cheeky image has a baked-in rock. Its mask follows the original 384 × 384 artwork, so check the outline if the asset changes. Focused already has a transparent lower edge.

Use coloured initials for players. Keep the Keeper away from amounts, coins, payment cards, both settlement heroes and financial exports. Keep a distinct scene and heading between the Home Keeper and the balance.

## Review

Check Light and Night at 390px wide and verify the narrow layout too. Use fictional players and Larkspur Glen with mocked local responses. Do not copy course lengths or financial figures from reference images. Preserve the settlement engine, scorecard scanning, course editing and finish-round actions.
