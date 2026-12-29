/*
 * The touch controls' stylesheet, injected by installTouch so that desktop
 * never downloads or parses a byte of it (this whole folder is a lazy chunk).
 *
 * Sizes are in CSS px off a single --tb (touch button) variable so the layout
 * can be scaled by one number later. Bedrock's buttons are ~48 dp; 54px is the
 * same thumb target on a 390pt-wide phone.
 */
export const TOUCH_CSS = `
html.touch, html.touch body {
  overscroll-behavior: none;            /* no pull-to-refresh, no rubber band */
  touch-action: none;                   /* no pinch / double-tap zoom on the page */
  -webkit-user-select: none; user-select: none;
  -webkit-touch-callout: none;          /* no long-press callout on iOS */
  -webkit-tap-highlight-color: transparent;
}
html.touch #crosshair { display: var(--touch-crosshair, none); }
#touch-ui {
  --tb: 54px;
  position: fixed; inset: 0; z-index: 9;
  touch-action: none; -webkit-user-select: none; user-select: none;
  -webkit-touch-callout: none;
}
#touch-ui.screen-open > :not(.tc-top) { display: none; }
#touch-ui.screen-open { pointer-events: none; }
#touch-ui .tc-top, #touch-ui .tc-top * { pointer-events: auto; }
#touch-ui .tc-btn {
  position: absolute; width: var(--tb); height: var(--tb);
  box-sizing: border-box; display: flex; align-items: center; justify-content: center;
  background: rgba(40, 40, 40, 0.45); border: 2px solid rgba(255, 255, 255, 0.35);
  color: rgba(255, 255, 255, 0.9); font: 22px/1 'Minecraft', monospace;
  pointer-events: none;                 /* hit testing is geometric, see index.js */
}
#touch-ui .tc-btn.on { background: rgba(255, 255, 255, 0.35); }
#touch-ui .tc-btn.hidden { display: none; }
#touch-ui .tc-dpad {
  position: absolute; left: calc(16px + env(safe-area-inset-left));
  bottom: calc(16px + env(safe-area-inset-bottom));
  width: calc(var(--tb) * 3); height: calc(var(--tb) * 3);
}
#touch-ui .tc-stick {
  position: absolute; left: calc(20px + env(safe-area-inset-left));
  bottom: calc(20px + env(safe-area-inset-bottom));
  width: calc(var(--tb) * 2.6); height: calc(var(--tb) * 2.6); border-radius: 50%;
  background: rgba(40, 40, 40, 0.35); border: 2px solid rgba(255, 255, 255, 0.3);
}
#touch-ui .tc-knob {
  position: absolute; left: 50%; top: 50%; width: var(--tb); height: var(--tb);
  margin: calc(var(--tb) / -2) 0 0 calc(var(--tb) / -2); border-radius: 50%;
  background: rgba(255, 255, 255, 0.4);
}
#touch-ui .tc-right {
  position: absolute; right: calc(24px + env(safe-area-inset-right));
  bottom: calc(28px + env(safe-area-inset-bottom));
  width: calc(var(--tb) * 1.2); height: calc(var(--tb) * 2.4);
}
#touch-ui .tc-top {
  position: absolute; top: calc(8px + env(safe-area-inset-top));
  right: calc(8px + env(safe-area-inset-right));
  display: flex; gap: 8px;
}
#touch-ui .tc-top .tc-btn { position: static; width: 44px; height: 44px; font-size: 18px; }
#touch-ui .tc-inv { width: 44px; height: 44px; font-size: 18px; }
#touch-settings {
  position: fixed; inset: 0; z-index: 26; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.6); color: #fff; font: 16px 'Minecraft', monospace;
}
#touch-settings .panel { display: grid; gap: 12px; padding: 16px; min-width: 260px;
  background: rgba(0, 0, 0, 0.7); border: 2px solid #555; }
#touch-settings label { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
#touch-settings button { font: inherit; padding: 8px; }
`
