// A roster of named characters, so no consumer assumes one player. Names are local; account.js syncs them.

import { checkNickname, MAX_NAME_LENGTH } from './nickname.js'

export const GUEST_NAME = 'Guest'

// Versioned key, so a changed filter can reject what it once let through.
const STORAGE_KEY = 'world:v1:player-name'

// The rule is in nickname.js, shared with the Worker.
export { MAX_NAME_LENGTH }

export function isLegalName(name) {
  return typeof name === 'string' && name === name.trim() && checkNickname(name).ok
}

/**
 * The roster.
 *
 * @param {{ storage?: Storage }} opts  storage defaults to localStorage, and
 *   is injectable so a test can drive a roster with no browser attached.
 */
export function createRoster({ storage = globalThis.localStorage } = {}) {
  const entries = new Map()
  const listeners = new Set()

  const emit = (entry) => { for (const fn of listeners) fn(entry, api) }

  // The name only. [Admin] is a chat-format prefix applied by chat.js, never above the head.
  const displayName = (entry) => (entry ? entry.name : '')

  const api = {
    /**
     * @param {object} spec
     * @param {string} spec.id     stable handle; a server would use a uuid
     * @param {string} spec.name
     * @param {'player'|'npc'} [spec.kind]
     * @param {{ text: string, color: number }} [spec.prefix]  team prefix
     * @param {boolean} [spec.local]  true for the one you are controlling
     * @param {boolean} [spec.persist]  remember the name across reloads
     */
    add({ id, name, kind = 'player', prefix = null, local = false, persist = false }) {
      const stored = persist ? api.stored() : null
      const entry = {
        id, kind, prefix, local, persist,
        name: stored && isLegalName(stored) ? stored : name,
      }
      entries.set(id, entry)
      emit(entry)
      return entry
    },

    remove(id) {
      const entry = entries.get(id)
      if (!entry) return
      entries.delete(id)
      emit({ ...entry, removed: true })
    },

    get(id) { return entries.get(id) ?? null },
    list() { return [...entries.values()] },
    get local() { return [...entries.values()].find((e) => e.local) ?? null },

    setName(id, name) {
      const entry = entries.get(id)
      // The impersonation filter would refuse the NPC named Evan; NPCs get the shape check only.
      const legal = entry?.kind === 'npc'
        ? typeof name === 'string' && /^[A-Za-z0-9_]{1,16}$/.test(name)
        : isLegalName(name)
      if (!entry || !legal || entry.name === name) return false
      entry.name = name
      if (entry.persist) {
        // localStorage throws in Safari private mode.
        try { storage?.setItem(STORAGE_KEY, name) } catch { /* not fatal */ }
      }
      emit(entry)
      return true
    },

    stored() {
      try { return storage?.getItem(STORAGE_KEY) ?? null } catch { return null }
    },

    forget() {
      try { storage?.removeItem(STORAGE_KEY) } catch { /* not fatal */ }
    },

    displayName,
    displayNameOf(id) { return displayName(entries.get(id)) },

    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  }

  return api
}
