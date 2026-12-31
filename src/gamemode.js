// Adventure is the default so visitors cannot mine the site away. authority.js decides who may change mode.

export const DEFAULT_GAMEMODE = 'adventure'

// Gates read `caps`, never the mode name.
export const GAMEMODES = {
  survival: {
    id: 0,
    label: 'Survival Mode',
    caps: {
      mayBuild: true, mayBreak: true, instantBreak: false, infiniteResources: false,
      damage: true, hunger: true,
      mayFly: false, startsFlying: false, noClip: false,
      visible: true, hud: 'full',
    },
  },
  creative: {
    id: 1,
    label: 'Creative Mode',
    caps: {
      mayBuild: true, mayBreak: true, instantBreak: true, infiniteResources: true,
      damage: false, hunger: false,
      mayFly: true, startsFlying: false, noClip: false,
      visible: true, hud: 'hotbar-only',
    },
  },
  adventure: {
    id: 2,
    label: 'Adventure Mode',
    caps: {
      mayBuild: false, mayBreak: false, instantBreak: false, infiniteResources: false,
      damage: true, hunger: true,
      mayFly: false, startsFlying: false, noClip: false,
      visible: true, hud: 'full',
    },
  },
  spectator: {
    id: 3,
    label: 'Spectator Mode',
    caps: {
      mayBuild: false, mayBreak: false, instantBreak: false, infiniteResources: false,
      damage: false, hunger: false,
      mayFly: true, startsFlying: true, noClip: true,
      visible: false, hud: 'none',
    },
  },
}

export const GAMEMODE_NAMES = Object.keys(GAMEMODES)

export function installGamemode({ flight, perspective, held }) {
  let caps = GAMEMODES[DEFAULT_GAMEMODE].caps

  // isVisible, not setEnabled: perspective.js and heldItem.js drive setEnabled on these meshes.
  const meshesOf = (node) =>
    node ? [node, ...(node.getChildMeshes?.() ?? [])].filter(m => 'isVisible' in m) : []

  const bodyMeshes = meshesOf(perspective?.model?.root)
  const handMeshes = [...meshesOf(held?.mesh), ...meshesOf(held?.arm)]

  const el = (id) => document.getElementById(id)
  const HUD_PARTS = {
    status: el('status'),
    xp: el('xp-row'),
    hotbar: el('hotbar'),
    heldName: el('held-name'),
    crosshair: el('crosshair'),
  }

  const showHud = (which) => {
    const survivalBars = which === 'full'
    const anything = which !== 'none'
    HUD_PARTS.status.style.display = survivalBars ? '' : 'none'
    HUD_PARTS.xp.style.display = survivalBars ? '' : 'none'
    HUD_PARTS.hotbar.style.display = anything ? '' : 'none'
    HUD_PARTS.heldName.style.display = anything ? '' : 'none'
    HUD_PARTS.crosshair.style.display = anything ? '' : 'none'
  }

  const apply = (mode) => {
    caps = GAMEMODES[mode].caps
    flight.setAbilities(caps)
    for (const m of bodyMeshes) m.isVisible = caps.visible
    for (const m of handMeshes) m.isVisible = caps.visible
    showHud(caps.hud)
  }

  // Registered after perspective.js, so this re-hides a spectator after F5.
  document.addEventListener('keydown', (e) => {
    if (e.code === 'F5') for (const m of bodyMeshes) m.isVisible = caps.visible
  })

  apply(DEFAULT_GAMEMODE)

  return { apply, get caps() { return caps } }
}
