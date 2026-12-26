// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
// The drawings of the row's look. Strings only: the row in register.tsx places them.
// Each Svg carries its own ink and its own motion, so light appearance and reduced motion are handled inside it.

import { FACE } from './logo'

/** The clay of the card's border and the walk. */
export const EMBER = '#d97757'

// The box the light runs around, 728 wide like the row's column. 8 in from the edges: room for the blur, and near enough to line up with the other boxes.
const box = (more: string) => `<rect x="8" y="8" width="712" height="152" rx="12" fill="none" ${more}/>`
// One layer of a running light: two dashes half a lap apart. Shorter layers on longer ones make a head with a fading tail.
const runner = (length: number) =>
  box(`class="run" pathLength="100" stroke-opacity=".13" stroke-dasharray="${length} ${50 - length}" style="animation-delay:${((length - 30) / 100) * 2.4}s"`)
const runners = [30, 24, 19, 15, 11, 8, 5, 3].map(runner).join('')

const line = (width: number, d: string) => `<path fill="none" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`
const head = (cx: number, cy: number, r: number) => `<circle stroke="none" cx="${cx}" cy="${cy}" r="${r}"/>`
// `dx` spaces the figures 113 apart, middle to middle. The outer group moves them: the inner one's transform belongs to the animation.
const figure = (n: number, dx: number, parts: string) => `<g transform="translate(${dx} 12)"><g class="ink fig f${n}" opacity=".16">${parts}</g></g>`

/**
 * What shows while a rewrite or a send is under way: a box whose light runs, catches and pulses, and in it a monkey
 * evolving into a Neanderthal. Each figure lights in turn and the Neanderthal lands with a burst.
 * With reduced motion nothing moves: the box glows and the Neanderthal is lit.
 */
export const THINKING =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 728 168" role="img" aria-label="A monkey evolving into a Neanderthal"><style>' +
  `.ink{fill:${EMBER};stroke:${EMBER}}.run,.rim{stroke:#ff9a6c;stroke-width:5}.run{animation:run 2.4s cubic-bezier(.6,.1,.4,.9) infinite}` +
  '@media (prefers-color-scheme:light){.ink{fill:#a8431f;stroke:#a8431f}.run,.rim{stroke:#d9571f}}' +
  // Half a lap each beat, slow then fast: the light gathers, shoots on and gathers again, like something loading.
  '@keyframes run{0%{stroke-dashoffset:0}50%{stroke-dashoffset:-50}100%{stroke-dashoffset:-100}}' +
  '.pulse{animation:pulse 1.2s ease-in-out infinite alternate}@keyframes pulse{from{opacity:.25}to{opacity:.9}}' +
  '.fig{transform-box:fill-box;transform-origin:50% 100%;animation:lit 4.8s ease-out infinite}' +
  '.f2{animation-delay:.55s}.f3{animation-delay:1.1s}.f4{animation-delay:1.65s}.f5{animation-delay:2.2s}.f6{animation-name:last;animation-delay:2.8s}' +
  '@keyframes lit{0%{opacity:.16;transform:scale(.92)}5%{opacity:1;transform:scale(1.14)}11%{opacity:1;transform:scale(1)}30%,100%{opacity:.16;transform:scale(1)}}' +
  '@keyframes last{0%{opacity:.16;transform:scale(.7)}6%{opacity:1;transform:scale(1.1)}11%,36%{opacity:1;transform:scale(1)}44%,100%{opacity:.16;transform:scale(1)}}' +
  '.burst{fill:none;transform-box:fill-box;transform-origin:center;animation:burst 4.8s ease-out 2.8s infinite}' +
  '@keyframes burst{0%{opacity:0;transform:scale(.2)}4%{opacity:.9}20%,100%{opacity:0;transform:scale(1.35)}}' +
  '.beam{animation:beam 4.8s linear infinite}@keyframes beam{0%{transform:translateX(0);opacity:0}6%{opacity:.55}58%{transform:translateX(580px);opacity:.55}66%,100%{transform:translateX(580px);opacity:0}}' +
  '.ground{animation:ground 1.2s linear infinite}@keyframes ground{to{stroke-dashoffset:-20}}' +
  // He breathes, and blinks once while he is lit.
  '.breath{transform-box:fill-box;transform-origin:50% 100%;animation:breath 2.4s ease-in-out infinite}@keyframes breath{50%{transform:scale(1.012,1.025)}}' +
  '.eyes{transform-box:fill-box;transform-origin:center;animation:blink 4.8s linear infinite}@keyframes blink{0%,77%,81%,100%{transform:none}79%{transform:scaleY(.1)}}' +
  '.flame{transform-box:fill-box;transform-origin:50% 100%;animation:flame .5s ease-in-out infinite alternate}@keyframes flame{to{transform:scale(1.2,.85)}}' +
  '@media (prefers-reduced-motion:reduce){*{animation:none!important}.f6{opacity:1}.beam,.burst{opacity:0}}' +
  '</style><defs><filter id="g" filterUnits="userSpaceOnUse" x="0" y="0" width="728" height="168"><feGaussianBlur stdDeviation="4"/></filter>' +
  '<linearGradient id="s"><stop offset="0" stop-color="#ff9a6c" stop-opacity="0"/><stop offset=".5" stop-color="#ff9a6c" stop-opacity=".6"/><stop offset="1" stop-color="#ff9a6c" stop-opacity="0"/></linearGradient></defs>' +
  // The glow: a blurred rim that pulses, the runners blurred under it, then the same runners sharp.
  `<g filter="url(#g)"><g class="pulse">${box('class="rim"')}</g>${runners}${runners}</g>` +
  box('class="rim" style="stroke-width:1.5" opacity=".45"') +
  runners +
  '<rect class="beam" x="40" y="28" width="70" height="112" fill="url(#s)" filter="url(#g)" opacity="0"/>' +
  '<path class="ink ground" fill="none" stroke-width="2" stroke-linecap="round" stroke-dasharray="3 17" opacity=".5" d="M40 140H688"/>' +
  // Monkey: small, on all fours, curled tail.
  figure(1, 4, line(9, 'M62 108Q74 100 86 106') + line(5, 'M64 110L58 124M70 110L72 124M82 108L80 124M86 108L92 124') + line(3.5, 'M61 107C46 104 44 86 56 84C65 83 66 95 57 95') + head(94, 100, 9) + head(101, 94, 3.5)) +
  // Ape: knuckle walking, long arms.
  figure(2, 24, line(17, 'M146 104L170 88') + line(8, 'M148 106L142 116L150 126M154 104L158 115L164 126M169 90L180 108L184 126M164 90L170 110L170 126') + head(183, 80, 11)) +
  // Upright ape.
  figure(3, 52, line(15, 'M240 96L252 70') + line(7.5, 'M240 98L232 112L234 126M244 98L252 111L256 126M251 74L264 90L266 108M247 74L238 90L240 106') + head(259, 58, 11)) +
  // Early human, striding.
  figure(4, 68, line(13, 'M340 86L346 58') + line(7, 'M340 88L328 106L320 126M342 88L354 105L356 126M346 62L358 76L370 78M344 62L332 76L330 92') + head(349, 45, 11)) +
  // Hunter with a spear.
  figure(5, 84, line(14, 'M430 84L433 52') + line(7.5, 'M429 87L420 106L416 126M433 87L442 106L448 126M434 56L448 68L460 58M431 56L418 72L416 88') + line(3, 'M466 30L452 126') + '<path d="M467 20l6 14h-11z"/>' + head(434, 38, 11.5)) +
  // Neanderthal: broad, a fur wrap, a torch, the logo's face.
  `<circle class="ink burst" cx="645" cy="88" r="44" stroke-width="3" opacity="0"/>` +
  figure(
    6,
    109,
    '<g class="breath">' +
    line(26, 'M536 92V74') + line(11, 'M529 96L520 112L518 126M543 96L552 112L556 126M524 72L508 86L508 102M548 72L564 82L572 66') +
      '<path stroke="none" d="M520 90h32l5 20l-8-5l-5 8l-7-7l-6 8l-5-9l-9 5z"/>' +
      line(5, 'M575 72L567 46') + '<path class="flame" stroke="none" d="M566 18c8 8 12 14 10 21c-2 6-6 8-10 8s-9-3-10-8c-1-7 5-10 6-17c3 3 4-1 4-4z"/>' +
      `<g stroke="none" transform="translate(507 16) scale(.9)">${FACE}</g></g>`,
  ) +
  '</svg>'

// The Neanderthal of the skill search, waist up: `body` is its arms and what it holds, `extra` what floats round it.
const scout = (label: string, style: string, body: string, extra: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100" role="img" aria-label="${label}"><style>` +
  `.ink{fill:${EMBER};stroke:${EMBER}}@media (prefers-color-scheme:light){.ink{fill:#a8431f;stroke:#a8431f}}` +
  'g,path,circle{transform-box:fill-box;transform-origin:center}' +
  style +
  '@media (prefers-reduced-motion:reduce){*{animation:none!important}}' +
  `</style><g class="ink"><g class="man">${line(20, 'M60 70V88')}<path stroke="none" d="M42 84h36l4 15l-8-5l-6 6l-8-6l-8 6l-6-6l-8 5z"/>${body}` +
  `<g class="head"><g stroke="none" transform="translate(33 6) scale(.85)">${FACE}</g></g></g>${extra}</g></svg>`

/** Looking for a skill: he turns his head this way and that, peering from under a hand, while a magnifying glass sweeps. */
export const SEARCHING = scout(
  'A Neanderthal looking around for a skill',
  '.head{animation:look 2.4s ease-in-out infinite}@keyframes look{0%,100%{transform:translateX(-9px) rotate(-10deg)}25%{transform:translateX(-9px) rotate(-6deg)}50%,75%{transform:translateX(9px) rotate(10deg)}}' +
    '.glass{animation:sweep 2.4s ease-in-out infinite}@keyframes sweep{0%,100%{transform:translate(-8px,4px)}50%{transform:translate(6px,-12px)}}' +
    '.dot{animation:dot 1.2s ease-in-out infinite}.d2{animation-delay:.2s}.d3{animation-delay:.4s}@keyframes dot{0%,100%{opacity:.2}40%{opacity:1}}',
  line(8, 'M48 66L28 60L36 30') + line(8, 'M72 66L90 74L96 62'),
  '<g class="glass"><circle cx="100" cy="46" r="13" fill="none" stroke-width="4"/>' + line(6, 'M96 58L92 70') + '</g>' +
    '<circle class="dot" stroke="none" cx="8" cy="12" r="3"/><circle class="dot d2" stroke="none" cx="18" cy="9" r="3"/><circle class="dot d3" stroke="none" cx="28" cy="8" r="3"/>',
)

const star = (cls: string, x: number, y: number) => `<path class="star ${cls}" stroke="none" d="M${x} ${y - 9}l2.6 6.4l6.4 2.6l-6.4 2.6l-2.6 6.4l-2.6-6.4l-6.4-2.6l6.4-2.6z"/>`
/** Found one: he jumps with both arms up and sparks fly. */
export const FOUND = scout(
  'A Neanderthal cheering: a skill was found',
  '.man{animation:jump .9s ease-in-out infinite}@keyframes jump{0%,100%{transform:translateY(3px)}50%{transform:translateY(-6px)}}' +
    '.star{animation:pop 1.2s ease-out infinite}.s2{animation-delay:.4s}.s3{animation-delay:.8s}@keyframes pop{0%{opacity:0;transform:scale(.2) rotate(0)}40%{opacity:1;transform:scale(1.2) rotate(30deg)}100%{opacity:0;transform:scale(.8) rotate(60deg)}}.man,.star{animation-iteration-count:3}',
  line(8, 'M48 66L26 54L20 30') + line(8, 'M72 66L94 54L100 30'),
  star('', 14, 16) + star('s2', 104, 14) + star('s3', 108, 68),
)

/** None found: he shrugs, shakes his head, and a question mark floats. */
export const NOT_FOUND = scout(
  'A Neanderthal shrugging: no skill was found',
  '.man{opacity:.75}.head{animation:no 2.8s ease-in-out infinite}@keyframes no{0%,40%,100%{transform:rotate(0)}10%,30%{transform:rotate(-9deg)}20%{transform:rotate(9deg)}}' +
    '.q{animation:q 2s ease-in-out infinite alternate}@keyframes q{to{transform:translateY(-6px)}}.head,.q{animation-iteration-count:2}',
  line(8, 'M48 68L30 80L16 64') + line(8, 'M72 68L90 80L104 64'),
  '<g class="q">' + line(5, 'M98 16q0-9 9-9t9 8q0 5-6 8q-3 2-3 7') + '<circle stroke="none" cx="107" cy="39" r="3.2"/></g>',
)
