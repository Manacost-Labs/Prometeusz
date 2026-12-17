import './player.css';
import { readAppQuery, tellFrame, tellHost, type HostWindow } from './app-query.ts';
import { DEFAULT_CARD_IMAGE_BASE } from './mount.ts';
import { createPlayer } from './player/player.ts';
import { createScene } from './scene/index.ts';

// The page the Hearthpulse app opens (its own window with a web view, or the system browser), served by the app's
// local server next to the pack and the replay (docs/player.md "In the Hearthpulse app"). The whole window is the
// player. Every address is of this host and relative to the page, so the same build works under any path prefix:
//   ?src=<path>      the replay (.hpr, text or gzip)
//   ?id=<10 base62>  or a replay shared on the site (/api/v1/replays/<id> of this host); src wins
//   ?assets=<path/>  the pack's folder (current.json), default `replay-assets/` beside the page
//   ?lang=ru|en      default ru
//   ?step=<n>        the step to open on, from 0
//   ?autoplay=1      play at once
//   ?cdn=<path/>     a host path that serves the card pictures itself (else the CDN)

const query = readAppQuery(location.href);
document.documentElement.lang = query.lang;
document.title = query.lang === 'en' ? 'Hearthpulse — replay' : 'Hearthpulse — повтор';

const host = document.getElementById('app');
if (!host) throw new Error('#app is missing');

createPlayer(host, {
  source: query.source,
  assetsBase: query.assetsBase,
  cardImageBase: query.cardImageBase ?? DEFAULT_CARD_IMAGE_BASE,
  lang: query.lang,
  autoplay: query.autoplay,
  startStep: query.startStep,
  createScene,
  fetch: (url, init) => fetch(url, init),
  onState: (state, error) => { tellFrame(window, state, error); },
  onStep: (step, turn) => { tellHost(window as unknown as HostWindow, step, turn); },
});
host.focus();
