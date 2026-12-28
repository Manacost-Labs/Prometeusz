# Third-party notices: `@hearthpulse/player`

Shipped with the player:

| Package | Version | Licence | Use |
|---|---|---|---|
| [@mdi/js](https://github.com/Templarian/MaterialDesign-JS) | 7.4.47 | Pictogrammers Free License: icons Apache-2.0, code MIT | icon paths of the panel and the state cards (Material Design Icons, Pictogrammers) |
| [Manrope](https://github.com/sharanda/manrope), from `@fontsource-variable/manrope` | 6.0.0 | SIL Open Font License 1.1 (`public/fonts/OFL.txt`) | the text of the interface |
| [Rubik](https://github.com/googlefonts/rubik), from `@fontsource-variable/rubik` | 6.0.0 | SIL Open Font License 1.1 (`public/fonts/OFL.txt`) | its numbers |

Development only (not shipped): Vite (MIT), Vitest (MIT), Playwright (Apache-2.0), TypeScript (Apache-2.0), ESLint
(MIT), typescript-eslint (MIT).

The board, its meshes, textures and animations come from the asset pack built from the installed Hearthstone client
(© Blizzard Entertainment, Inc.); none of it is in this repository. The card renders of the hand, the choice and the
hover preview come from the same pack (HearthstoneJSON, `art.hearthstonejson.com`; Hearthstone © Blizzard
Entertainment, Inc.), those it lacks from the site's CDN `cdn.hearthpulse.net`. The scene's own notices (three.js) are in
`packages/scene`.
