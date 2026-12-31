// Touch device, decided once at load: `(hover: none) and (pointer: coarse)` asks about the primary input.
// Flipping the `touch` class later would reflow the GUI. `?touch` forces it; user agents lie (iPadOS).
const forced = typeof location !== 'undefined' && /[?&]touch(=1|&|$)/.test(location.search)
const media = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches

export const TOUCH_UI = forced || media

// Only for what feature tests cannot see: iPadOS's Mac user agent.
export const IS_IOS = typeof navigator !== 'undefined'
  && (/iP(hone|ad|od)/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

if (TOUCH_UI && typeof document !== 'undefined') document.documentElement.classList.add('touch')
