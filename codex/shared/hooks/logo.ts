// SPDX-License-Identifier: AGPL-3.0-only
// Additional terms: see NOTICE.
// The Neanderthal face, drawn beside the name in the row and, as FACE, on the figures in ember.ts. assets/logo.svg is the same drawing: keep the two the same, but for the viewBox, which here is cut close so the face lines up with what is under it.
// Shaded in shades of the row's clay, lit from the upper left, so it reads on light and dark alike. Near-black brows and eyes on a pale face in dark hair carry it small and from far off; the clay rim holds the outline on a dark background. The strands and glints are for large sizes.
// No transforms or classed animation here: a drawing that wants the eyes to blink animates .eyes itself.

const stop = (at: number, color: string) => `<stop offset="${at}" stop-color="${color}"/>`
const ramp = (id: string, end: string, ...stops: string[]) => `<linearGradient id="${id}" x1="0" y1="0" ${end}>${stops.join('')}</linearGradient>`

// Long hair and beard as one shape.
const HAIR = 'M32 5C46 5 56 14 56 28L59 34L55.5 37L58 43L53.5 45L54 51.5L48 52L46 58L40.5 55.5L36.5 61L32 56.5L27.5 61L23.5 55.5L18 58L16 52L10 51.5L10.5 45L6 43L8.5 37L5 34L8 28C8 14 18 5 32 5Z'

export const FACE =
  '<defs>' +
  ramp('ap-hair', 'x2=".55" y2="1"', stop(0, '#b4502f'), stop(0.45, '#7a2a14'), stop(1, '#4a1407')) +
  ramp('ap-brow', 'x2="0" y2="1"', stop(0, '#ffc9ae'), stop(1, '#ffe6d8')) +
  ramp('ap-skin', 'x2=".35" y2="1"', stop(0, '#fff3ec'), stop(0.6, '#ffdac6'), stop(1, '#f6b293')) +
  '</defs>' +
  `<path fill="url(#ap-hair)" stroke="#d97757" stroke-width="2.6" stroke-linejoin="round" d="${HAIR}"/>` +
  // Light along the crown, strands down the sides and in the beard.
  '<path fill="none" stroke="#f29a79" stroke-width="1.8" stroke-linecap="round" opacity=".8" d="M12 24C14 13.5 22 8.5 31 8.2"/>' +
  '<path fill="none" stroke="#2a0a03" stroke-width="1.1" stroke-linecap="round" opacity=".55" d="M10 33l2.5 5M9.5 40l4 6M54 33l-2.5 5M54.5 40l-4 6M20 53l2.5 3.5M44 53l-2.5 3.5M32 57v-2"/>' +
  // The low forehead, then the face under the heavy brow, which is the hair colour left between the two.
  '<path fill="url(#ap-brow)" d="M12.5 26.5Q12.5 11.5 32 11.5Q51.5 11.5 51.5 26.5Q41 22 32 26.5Q23 22 12.5 26.5Z"/>' +
  // A ragged fringe over it.
  '<path fill="url(#ap-hair)" d="M12.5 25C12.5 14 20 11 32 11C44 11 51.5 14 51.5 25L48 18.5L45.5 21L41 15.5L37.5 19L32 14L28 19.5L23.5 15.5L19.5 21L16.5 18.5Z"/>' +
  '<path fill="url(#ap-skin)" d="M11.5 33.5L52.5 33.5L52.5 42C52.5 51 44 56.5 32 56.5C20 56.5 11.5 51 11.5 42Z"/>' +
  '<path fill="none" stroke="#d97757" stroke-width="1.3" stroke-linecap="round" opacity=".7" d="M14 29.6Q23 25.4 31 29.2M33 29.2Q41 25.4 50 29.6"/>' +
  // The brows, the darkest line of the upper face: at small sizes they and the eyes are what make it a face.
  '<path fill="none" stroke="#240802" stroke-width="4.2" stroke-linecap="round" d="M13 34.4Q21 31.8 29.5 35.2M34.5 35.2Q43 31.8 51 34.4"/>' +
  // Beard along the jaw, closing round the mouth.
  '<path fill="url(#ap-hair)" d="M11.5 43C14 47 19 47.5 24 48.5Q32 45.5 40 48.5C45 47.5 50 47 52.5 43C52 52 44 56.8 32 56.8C20 56.8 12 52 11.5 43Z"/>' +
  '<g class="eyes"><circle fill="#1c0501" cx="21" cy="40.4" r="4.1"/><circle fill="#1c0501" cx="43" cy="40.4" r="4.1"/>' +
  '<circle fill="#fff1ea" cx="19.6" cy="39" r="1.2"/><circle fill="#fff1ea" cx="41.6" cy="39" r="1.2"/></g>' +
  // A broad nose: its lit side, its shaded side, the nostrils.
  '<path fill="#e8906c" d="M30.5 33L33.5 33L38 44.5Q32 48 26 44.5Z"/>' +
  '<path fill="#a8431f" d="M32.6 33L33.5 33L38 44.5Q35 46.6 32.6 46.2Z"/>' +
  '<path fill="#3a0f05" d="M27.6 44.6q1.6-1.8 3.2 0q-1.6 1.2-3.2 0zM33.2 44.6q1.6-1.8 3.2 0q-1.6 1.2-3.2 0z"/>' +
  '<path fill="none" stroke="#240802" stroke-width="3" stroke-linecap="round" d="M26.5 51Q32 49.6 37.5 51"/>'

export const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 3 58 60" role="img" aria-label="Ape-PI: a Neanderthal face"><title>Ape-PI</title>${FACE}</svg>`
