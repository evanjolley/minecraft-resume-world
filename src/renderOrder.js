// What draws over what. Babylon renders groups in ascending order and clears depth between them by
// default (RenderingManager.render, 6.49). Stack: 0 world, 1 nametag (keeps the world's depth for its
// two-pass draw), 2 first-person hand (fresh depth), 3 underwater tint. The sky is clearColor.

// MAX_RENDERINGGROUPS is 4: a mesh on group 4 is never drawn. Renumber this table rather than append.

export const GROUP = {
  world: 0,
  nametag: 1,
  hand: 2,
  screen: 3,
}

const KEEP_DEPTH = new Set([GROUP.nametag])

/**
 * Write the depth policy for every group from the table. Total and idempotent, so install order does not
 * matter. Nothing outside this file may call setRenderingAutoClearDepthStencil, a global table;
 * test/80-nametag-order.spec.js greps for a second caller.
 */
export function applyDepthPolicy(scene) {
  for (const group of Object.values(GROUP)) {
    scene.setRenderingAutoClearDepthStencil(group, !KEEP_DEPTH.has(group), true, true)
  }
}
