/** Styles of the report form (injected once). Dark panel and orange accent like the title screen. */
export const REPORT_CSS = `
.rp-backdrop {
  position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
  padding: 16px; background: rgba(5, 6, 14, 0.72); font: 15px/1.4 system-ui, -apple-system, sans-serif; color: #f3f3f6;
}
.rp-panel {
  width: min(900px, 100%); max-height: 100%; overflow: auto; box-sizing: border-box; padding: 18px 20px;
  background: #1c1e2b; border: 2px solid #000; border-radius: 10px; box-shadow: 0 10px 40px rgba(0,0,0,.6);
}
.rp-panel h2 { margin: 0 0 12px; font-size: 22px; color: #ff8c1a; }
.rp-row { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; margin-bottom: 10px; }
.rp-segs { display: inline-flex; border: 1px solid #555a70; border-radius: 7px; overflow: hidden; }
.rp-seg, .rp-tool, .rp-btn {
  font: inherit; color: inherit; background: #2c2f40; border: 0; padding: 6px 12px; cursor: pointer;
}
.rp-seg + .rp-seg { border-left: 1px solid #555a70; }
.rp-seg.rp-on, .rp-tool.rp-on { background: #ff8c1a; color: #000; font-weight: 600; }
.rp-check { display: inline-flex; gap: 6px; align-items: center; cursor: pointer; }
.rp-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.rp-tool { border-radius: 6px; padding: 4px 10px; }
.rp-hint { color: #a4a8bb; font-size: 13px; margin-left: 4px; }
.rp-shot { position: relative; line-height: 0; }
.rp-canvas { width: 100%; height: auto; border: 1px solid #000; border-radius: 6px; touch-action: none; cursor: crosshair; }
.rp-text-input {
  position: absolute; transform: translateY(-50%); min-width: 120px; padding: 0 4px; line-height: 1.2;
  font-weight: bold; color: #ff2d2d; background: rgba(255,255,255,.85); border: 2px dashed #ff2d2d; border-radius: 4px; outline: none;
}
.rp-label { display: block; margin: 12px 0 4px; font-weight: 600; }
.rp-input {
  display: block; width: 100%; box-sizing: border-box; font: inherit; color: #f3f3f6;
  background: #11131c; border: 1px solid #555a70; border-radius: 6px; padding: 7px 9px; resize: vertical;
}
.rp-input:focus { outline: 2px solid #ff8c1a; outline-offset: 0; }
.rp-input.rp-invalid { border-color: #ff5a5a; }
.rp-note { margin: 10px 0 0; color: #a4a8bb; font-size: 13px; }
.rp-status { min-height: 1.4em; margin: 8px 0 0; color: #7dff7d; }
.rp-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.rp-btn { border-radius: 7px; padding: 8px 16px; }
.rp-primary { background: #ff8c1a; color: #000; font-weight: 700; }
.rp-btn:disabled { opacity: .6; cursor: wait; }
.rp-seg:focus-visible, .rp-tool:focus-visible, .rp-btn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
`;
