/*
 * The touch controls' stylesheet, injected by installTouch so that desktop
 * never downloads or parses a byte of it (this whole folder is a lazy chunk).
 *
 * Sizes are in CSS px off a single --tb (touch button) variable so the layout
 * can be scaled by one number later. Bedrock's buttons are ~48 dp; 54px is the
 * same thumb target on a 390pt-wide phone.
 */
export const TOUCH_CSS = `
/*
 * Stacking, with mobileUi.js's layer: this full-screen touch layer at z 6
 * sits over the canvas and the crosshair (5), and UNDER the HUD (raised to
 * 8 here so the hotbar and the inventory button take their own taps), the
 * top buttons (7) and every screen (20+). The HUD is pointer-events: none
 * apart from those two, so a touch anywhere else on it falls through to here.
 * Page-level gesture blocking (touch-action, overscroll, callouts) is
 * mobileUi.js's html.touch rule; this layer repeats touch-action for itself.
 */
html.touch #crosshair { display: var(--touch-crosshair, none); }
html.touch #hud { z-index: 8; }
#touch-ui {
  --tb: 54px;
  position: fixed; inset: 0; z-index: 6;
  touch-action: none; -webkit-user-select: none; user-select: none;
  -webkit-touch-callout: none;
}
#touch-ui.screen-open { display: none; }
#touch-ui .tc-btn {
  position: absolute; width: var(--tb); height: var(--tb);
  box-sizing: border-box; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.45); border: 2px solid rgba(255, 255, 255, 0.55);
  color: #fff; font-size: 22px; line-height: 1; text-shadow: 2px 2px 0 #3f3f3f;
  pointer-events: none;                 /* hit testing is geometric, see index.js */
}
#touch-ui .tc-btn.on { background: rgba(255, 255, 255, 0.3); }
#touch-ui .tc-btn.hidden { display: none; }
#touch-ui .tc-dpad .tc-diag { visibility: hidden; }
#touch-ui .tc-dpad.fwd .tc-diag { visibility: visible; }
/*
 * Bottom offsets are set by the HUD, not by taste. At GUI scale 2 (every
 * phone's, settings.js) the hotbar, hearts and xp bar take the bottom 84 px
 * of the screen's middle 364, so on a phone under ~730 px wide (iPhone SE,
 * small Androids) the d-pad's right arrow would sit on the hearts. 34 px up
 * puts that row above the bars on every phone; the down arrow, the one
 * button lower than that, is left of the hotbar even at 640 wide.
 * test/153-mobile-layout.spec.js measures it on four phones.
 */
#touch-ui .tc-dpad {
  position: absolute; left: calc(16px + var(--sa-left, 0px));
  bottom: calc(34px + var(--sa-bottom, 0px));
  width: calc(var(--tb) * 3); height: calc(var(--tb) * 3);
}
#touch-ui .tc-stick {
  position: absolute; left: calc(16px + var(--sa-left, 0px));
  bottom: calc(56px + var(--sa-bottom, 0px));
  width: calc(var(--tb) * 2.4); height: calc(var(--tb) * 2.4); border-radius: 50%;
  background: rgba(0, 0, 0, 0.3); border: 2px solid rgba(255, 255, 255, 0.4);
}
#touch-ui .tc-knob {
  position: absolute; left: 50%; top: 50%; width: var(--tb); height: var(--tb);
  margin: calc(var(--tb) / -2) 0 0 calc(var(--tb) / -2); border-radius: 50%;
  background: rgba(255, 255, 255, 0.4);
}
#touch-ui .tc-right {
  position: absolute; right: calc(16px + var(--sa-right, 0px));
  bottom: calc(28px + var(--sa-bottom, 0px));
  width: calc(var(--tb) * 1.2); height: calc(var(--tb) * 2.4);
}
#touch-settings {
  position: fixed; inset: 0; z-index: 26; display: flex; align-items: center; justify-content: center;
  /* Opaque enough that the pause menu under it does not read through the
   * panel: at 0.6/0.7 its button labels showed between the settings rows. */
  background: rgba(0, 0, 0, 0.8); color: #fff;
}
/* The pause grid under it showed its labels through the panel rows. */
body:has(#touch-settings) #pause-buttons { visibility: hidden; }
#touch-settings .panel { display: grid; gap: 12px; padding: 16px; min-width: 260px;
  background: #1c1c1c; border: 2px solid #555; }
#touch-settings label { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
#touch-settings select, #touch-settings input { font: inherit; font-size: 16px; }
`
