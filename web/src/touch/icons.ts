/**
 * Icons of the touch buttons: flat colours and thick black outlines, like the rest of the art.
 * The log, the hook and the wood use the colours they have in the game.
 */
const svg = (content: string) => `<svg viewBox="0 0 48 48" fill="none" stroke="#000" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${content}</svg>`;

/** A line with a black outline. */
const outlined = (d: string, color: string, width: number) => `<path d="${d}" stroke-width="${width + 4.5}"/><path d="${d}" stroke="${color}" stroke-width="${width}"/>`;

export const ICONS = {
  jump: svg('<path fill="#fff" d="M24 5 41 23H31V42H17V23H7Z"/>'),
  throw: svg('<path fill="#b8bcc4" d="M24 3 29.5 18.5 45 24 29.5 29.5 24 45 18.5 29.5 3 24 18.5 18.5Z"/><circle fill="#2c2f40" cx="24" cy="24" r="3.5"/>'),
  slash: svg(`<path fill="#dfe8f5" d="M44 4C43 17 35 27 21 34L15 28C22 14 31 5 44 4Z"/>${outlined('M15 34 6 43', '#c8402a', 5)}${outlined('M12 27 22 37', '#e0a030', 4)}`),
  dash: svg('<path fill="#fff" d="M5 9H15L28 24 15 39H5L18 24Z"/><path fill="#fff" d="M22 9H32L45 24 32 39H22L35 24Z"/>'),
  hook: svg(`<g transform="rotate(45 24 24)">${outlined('M24 48V28', '#d9b46a', 3)}${outlined('M24 29V5M9 21C9 11 16 6 24 6S39 11 39 21', '#b8bcc4', 4)}</g>`),
  log: svg('<g transform="rotate(-14 24 24)"><path fill="#7a4a1e" d="M4 15H38V33H4Z"/><path stroke="#9c6530" d="M7 19.5H32"/><path stroke-width="1.8" d="M10 25H20M17 29H29"/><ellipse fill="#e8c48a" cx="38" cy="24" rx="6" ry="9"/><ellipse stroke="#b98a4e" stroke-width="1.8" cx="38" cy="24" rx="2.5" ry="4.5"/></g>'),
  gnaw: svg('<path fill="#7a4a1e" d="M6 3H28V15L15 24 28 33V45H6Z"/><path fill="#e8c48a" d="M28 15 15 24 28 33 22 24Z"/><path fill="#fff" d="M27 14H36V24Q31.5 27 27 24ZM36 14H45V24Q40.5 27 36 24Z"/>'),
  fullscreen: svg(outlined('M8 18V8H18M30 8H40V18M40 30V40H30M18 40H8V30', '#fff', 4)),
  leaveFullscreen: svg(outlined('M18 8V18H8M40 18H30V8M30 40V30H40M8 30H18V40', '#fff', 4)),
  menu: svg('<path fill="#fff" d="M12 9H20V39H12ZM28 9H36V39H28Z"/>'),
};
