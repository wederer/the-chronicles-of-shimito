/**
 * Styles of the touch controls (injected once). `--u` is one layout unit: a CSS pixel on a phone
 * that is 390 px across its short side (set by controls.ts). Same colours as the overlays.
 */
export const TOUCH_CSS = `
.tc {
  position: fixed; inset: 0; z-index: 10; pointer-events: none; touch-action: none;
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
  font: 700 calc(11.5 * var(--u))/1 system-ui, -apple-system, sans-serif; color: #fff;
}
.tc[hidden] { display: none; }
.tc * { pointer-events: none; touch-action: none; }
.tc .tc-touchable { pointer-events: auto; }
.tc-stick-area { position: absolute; left: 0; bottom: 0; width: min(46%, calc(300 * var(--u))); height: min(66%, calc(280 * var(--u))); }
.tc-stick {
  position: absolute; left: calc(68 * var(--u)); top: calc(100% - 66 * var(--u)); /* its centre, while nobody touches it */
  box-sizing: border-box; margin: calc(-52 * var(--u)) 0 0 calc(-52 * var(--u));
  width: calc(104 * var(--u)); height: calc(104 * var(--u)); border-radius: 50%;
  background: rgba(28, 30, 43, .45); border: 3px solid #000; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, .55);
}
.tc-knob {
  position: absolute; left: 50%; top: 50%; box-sizing: border-box; width: calc(48 * var(--u)); height: calc(48 * var(--u));
  margin: calc(-24 * var(--u)) 0 0 calc(-24 * var(--u)); border-radius: 50%; background: #f3f3f6; border: 3px solid #000;
}
.tc-held .tc-knob { background: #ff8c1a; }
/* Around the buttons, so that a thumb that just misses one does not throw a shuriken there. */
.tc-guard { position: absolute; border-radius: 50%; }
.tc-btn {
  position: absolute; box-sizing: border-box; margin: 0; padding: 0; border-radius: 50%; border: 3px solid #000;
  background: #2c2f40; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, .35); color: inherit; font: inherit; -webkit-appearance: none; appearance: none;
}
.tc-btn::before { content: ''; position: absolute; inset: calc(-8 * var(--u)); border-radius: 50%; } /* a bit more to hit than to see */
.tc-btn svg { position: absolute; left: 20%; top: 20%; width: 60%; height: 60%; }
.tc-btn.tc-held { background: #ff8c1a; }
.tc-jump { background: #b9560a; }
.tc-label {
  position: absolute; left: 50%; bottom: calc(-4 * var(--u)); transform: translateX(-50%); white-space: nowrap;
  text-shadow: -1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 2px 0 #000, 0 -2px 0 #000, 2px 0 0 #000, -2px 0 0 #000;
}
.tc-count {
  position: absolute; right: calc(-5 * var(--u)); top: calc(-5 * var(--u)); min-width: calc(20 * var(--u)); padding: calc(3 * var(--u)) 0; box-sizing: border-box;
  border: 2px solid #000; border-radius: calc(12 * var(--u)); background: #e8c48a; color: #000; text-align: center;
}
.tc-empty svg { opacity: .4; }
.tc-gnaw { transition: transform .15s, opacity .15s; }
.tc-gnaw:not(.tc-usable) { transform: scale(.3); opacity: 0; }
.tc .tc-gnaw:not(.tc-usable) { pointer-events: none; }
.tc-corner { position: absolute; top: 10px; right: 10px; display: flex; gap: calc(12 * var(--u)); }
.tc-corner .tc-btn { position: relative; width: calc(44 * var(--u)); height: calc(44 * var(--u)); border-radius: calc(10 * var(--u)); }
.tc-corner .tc-btn[hidden] { display: none; }
.tc-turn { display: none; position: absolute; top: 14px; left: 14px; right: calc(125 * var(--u)); margin: 0; font-weight: 400; font-size: 14px; line-height: 1.4; color: #a4a8bb; }
@media (orientation: portrait) { .tc-turn { display: block; } }
`;
