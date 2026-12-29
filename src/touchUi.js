/*
 * Is this a phone or tablet? Decided ONCE, at module load, and never again.
 *
 * `(hover: none) and (pointer: coarse)` asks about the PRIMARY input, so a
 * touchscreen laptop with a trackpad stays a desktop and gets the desktop
 * game exactly. Decided once because a device does not change kind
 * mid-session, and every touch-only rule in the stylesheet hangs off the
 * `touch` class this sets on <html>: flipping it later would reflow the whole
 * GUI under the player's thumb.
 *
 * `?touch` forces it on for a desktop browser, for looking at the phone
 * layout without a phone. Rejected: sniffing the user agent, which lies
 * (iPadOS reports itself as a Mac) and is the one test this cannot trust.
 */
const forced = typeof location !== 'undefined' && /[?&]touch(=1|&|$)/.test(location.search)
const media = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches

export const TOUCH_UI = forced || media

/* iOS has no Element.requestFullscreen and no navigator.vibrate; asked by
 * feature where possible, this only names the one thing feature tests cannot:
 * iPadOS's Mac user agent. */
export const IS_IOS = typeof navigator !== 'undefined'
  && (/iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

if (TOUCH_UI && typeof document !== 'undefined') document.documentElement.classList.add('touch')
