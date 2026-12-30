import { test, expect } from '@playwright/test'
import { BOOT_URL, bootWorld, reloadWorld, waitForWorld, chatCommand, waitTicks } from './helpers/world.js'
import { HUB } from '../src/poi.js'

/*
 * A WORLD THAT STAYS CHANGED, and the names a visitor may give themselves.
 *
 * NOT the shared booted world from fixtures.js. Persistence is opt-in under
 * automation (see the header of src/persistence.js: the shared world is reset
 * between ~900 tests and must not remember them), so each test here gets a
 * FRESH browser context, opts in before the page loads, and reloads for real.
 * A fresh context is also the only honest model of "a visitor comes back":
 * IndexedDB and localStorage are all that cross the reload.
 *
 * NO COORDINATE'S CONTENTS ARE ASSUMED. The landscape is being rebuilt by
 * other work, so every test asks the generator (`game.voxelAt`) what is at a
 * coordinate and picks a block that differs from it.
 */

const optIn = (page) => page.addInitScript(() => localStorage.setItem('world:persist', '1'))

async function boot(page) {
  await optIn(page)
  await bootWorld(page)
}

/** A block key that differs from what the generator put at x,y,z. */
const otherThan = (page, x, y, z) => page.evaluate(([x, y, z]) => {
  const g = window.game
  return g.blockKey(g.voxelAt(x, y, z)) === 'stone' ? 'dirt' : 'stone'
}, [x, y, z])

const blockKeyAt = (page, x, y, z) => page.evaluate(([x, y, z]) =>
  window.game.blockKey(window.noa.getBlock(x, y, z)), [x, y, z])

/** Write a save straight into IndexedDB, the way a previous visit would have. */
const plantSave = (page, record) => page.evaluate(async (record) => {
  // The page's own autosave would otherwise overwrite this before the reload.
  window.game?.persist?.pause()
  return new Promise((resolve, reject) => {
  const open = indexedDB.open('world', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('saves')
  open.onsuccess = () => {
    const tx = open.result.transaction('saves', 'readwrite')
    tx.objectStore('saves').put(record, 'local')
    tx.oncomplete = () => { open.result.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  }
  open.onerror = () => reject(open.error)
  })
}, record)

test.describe('persistence', () => {
  test('under automation it is off unless the page opts in', async ({ page }) => {
    await bootWorld(page)
    expect(await page.evaluate(() => window.game.persist.enabled)).toBe(false)
  })

  test('reload keeps block edits, inventory, time and position', async ({ page }) => {
    await boot(page)
    expect(await page.evaluate(() => window.game.persist.enabled)).toBe(true)

    const placeKey = await otherThan(page, 3, 137, 3)
    const breakAt = [4, 135, 4]
    await page.evaluate(([placeKey, [bx, by, bz]]) => {
      const { ids, inventory, sky } = window.game
      window.noa.setBlock(ids[placeKey], 3, 137, 3)
      window.noa.setBlock(0, bx, by, bz)
      inventory.slots.fill(null)
      inventory.add(ids.glass, 7)
      sky.setTime(18000)
      window.noa.ents.setPosition(window.noa.playerEntity, [6.5, 137, 6.5])
    }, [placeKey, breakAt])
    await waitTicks(page, 2)
    expect(await page.evaluate(() => window.game.persist.editCount())).toBe(2)
    await page.evaluate(() => window.game.persist.saveLocal())

    await reloadWorld(page)

    expect(await blockKeyAt(page, 3, 137, 3)).toBe(placeKey)
    expect(await blockKeyAt(page, ...breakAt)).toBe('air')
    const after = await page.evaluate(() => {
      const g = window.game
      const [x, , z] = window.noa.ents.getPosition(window.noa.playerEntity)
      return {
        slot0: g.inventory.slots[0] && { key: g.blockKey(g.inventory.slots[0].id), count: g.inventory.slots[0].count },
        // The starter kit is for first visits only.
        planks: g.inventory.slots.filter((s) => s?.id === g.ids.planks).length,
        time: g.sky.getTime(), x, z,
      }
    })
    expect(after.slot0).toEqual({ key: 'glass', count: 7 })
    expect(after.planks).toBe(0)
    expect(Math.abs(after.time - 18000)).toBeLessThan(400)
    expect(after.x).toBeCloseTo(6.5, 0)
    expect(after.z).toBeCloseTo(6.5, 0)
  })

  test('putting a block back the way it was removes the edit from the save', async ({ page }) => {
    await boot(page)
    const original = await page.evaluate(() => window.game.voxelAt(5, 137, 5))
    const key = await otherThan(page, 5, 137, 5)
    await page.evaluate(([key, original]) => {
      window.noa.setBlock(window.game.ids[key], 5, 137, 5)
      window.noa.setBlock(original, 5, 137, 5)
    }, [key, original])
    expect(await page.evaluate(() => window.game.persist.editCount())).toBe(0)
  })

  test('an edit whose ground changed under it is dropped; the rest survive', async ({ page }) => {
    await optIn(page)
    await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!window.game, null, { timeout: 30_000 })

    const plan = await page.evaluate(() => {
      const g = window.game
      const key = (x, y, z) => g.blockKey(g.voxelAt(x, y, z))
      const differ = (k) => (k === 'stone' ? 'dirt' : 'stone')
      const here = key(2, 136, 7)
      const there = key(7, 136, 2)
      return {
        // Recorded against the ground the generator still produces.
        valid: [2, 136, 7, differ(here), here],
        // Recorded against ground that is no longer there: a landscape change.
        stale: [7, 136, 2, differ(there), there === 'bedrock' ? 'gravel' : 'bedrock'],
        there,
        gen: g.persist.generationId(),
      }
    })

    await plantSave(page, { syncedRev: 0, dirty: false, owner: null, save: {
      v: 1, updatedAt: Date.now(), state: null,
      worlds: { overworld: { gen: plan.gen, edits: [plan.valid, plan.stale] } },
    } })
    await reloadWorld(page)

    expect(await blockKeyAt(page, 2, 136, 7)).toBe(plan.valid[3])
    expect(await blockKeyAt(page, 7, 136, 2)).toBe(plan.there)
    expect(await page.evaluate(() => window.game.persist.dropped)).toBeGreaterThanOrEqual(1)
    expect(await page.evaluate(() => window.game.persist.editCount())).toBe(1)
  })

  test('a changed generation id sends you to spawn instead of your old position', async ({ page }) => {
    await optIn(page)
    await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!window.game, null, { timeout: 30_000 })
    const gen = await page.evaluate(() => window.game.persist.generationId())

    const state = { dimension: 'overworld', position: [9.5, 137, 9.5], time: 6000 }
    await plantSave(page, { syncedRev: 0, dirty: false, owner: null,
      save: { v: 1, updatedAt: Date.now(), state, worlds: { overworld: { gen, edits: [] } } } })
    await reloadWorld(page)
    let [x, , z] = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity))
    expect([x, z].map(Math.round)).toEqual([10, 10])

    await plantSave(page, { syncedRev: 0, dirty: false, owner: null,
      save: { v: 1, updatedAt: Date.now(), state, worlds: { overworld: { gen: 'g1-another-world', edits: [] } } } })
    await reloadWorld(page)
    ;[x, , z] = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity))
    expect([x, z]).toEqual([HUB.spawnX + 0.5, HUB.spawnZ + 0.5])
  })
})

test.describe('nicknames', () => {
  test('/nick renames you, refuses Evan and staff names, and the name survives a reload', async ({ page }) => {
    await boot(page)
    const refused = await chatCommand(page, '/nick Evan')
    expect(refused.at(-1)).toMatchObject({ kind: 'error', text: 'That name belongs to Evan. Pick another?' })
    expect((await chatCommand(page, '/nick Admin')).at(-1).kind).toBe('error')
    expect(await page.evaluate(() => window.game.roster.displayNameOf(window.game.LOCAL_ID))).toBe('Guest')

    const ok = await chatCommand(page, '/nick Robin')
    expect(ok.at(-1)).toMatchObject({ kind: 'system', text: 'You are now Robin' })

    await reloadWorld(page)
    expect(await page.evaluate(() => window.game.roster.displayNameOf(window.game.LOCAL_ID))).toBe('Robin')
  })

  test('the profile screen in the pause menu sets a name and explains a refusal', async ({ page }) => {
    await boot(page)
    await page.evaluate(() => window.game.menu.open())
    await expect(page.locator('#profile-open')).toHaveText('Profile: Guest')
    await page.click('#profile-open')
    await expect(page.locator('#profile')).toBeVisible()
    // Offline (no Worker under vite), so no sign-in buttons are offered.
    await expect(page.locator('#profile-auth button')).toHaveCount(0)
    await expect(page.locator('#profile-status')).toHaveText('Guest')

    await page.fill('#profile-name', 'EvanJolley')
    await page.click('#profile-save')
    await expect(page.locator('#profile-error')).toHaveText('That name belongs to Evan. Pick another?')

    await page.fill('#profile-name', 'Casey')
    await page.press('#profile-name', 'Enter')
    await expect(page.locator('#profile-error')).toHaveText('')
    expect(await page.evaluate(() => window.game.roster.displayNameOf(window.game.LOCAL_ID))).toBe('Casey')

    await page.click('#profile-done')
    await expect(page.locator('#profile')).toBeHidden()
    await expect(page.locator('#profile-open')).toHaveText('Profile: Casey')
  })
})

test.describe('what blocks hold', () => {
  test('sign text, a hung painting and a furnace\'s contents survive a reload', async ({ page }) => {
    await boot(page)
    const plan = await page.evaluate(() => {
      const g = window.game
      const { ids } = g
      const facing = ['north', 'south', 'east', 'west'].find((f) => ids[`painting_wall_${f}`] !== undefined)
      // A sign, a painting and a furnace, each where the generator put air.
      window.noa.setBlock(ids.oak_sign, 2, 137, 9)
      g.signs.setSignText(2, 137, 9, ['Casey', 'was', 'here', ''])
      window.noa.setBlock(ids[`painting_wall_${facing}`], 4, 138, 9)
      g.paintings.registerPainting(4, 138, 9, facing, 'kebab')
      window.noa.setBlock(ids.furnace, 6, 137, 9)
      const f = g.inventory.furnaces.at([6, 137, 9], 'furnace')
      // Fuel and output but no input, so it cannot burn while the test waits.
      f.slots[2] = { id: g.itemId('stone'), count: 3 }
      f.slots[1] = { id: g.itemId('coal'), count: 2 }
      return { facing, tiles: g.persist.tiles() }
    })
    expect(plan.tiles.signs).toHaveLength(1)
    expect(plan.tiles.paintings).toEqual([[4, 138, 9, plan.facing, 'kebab']])
    expect(plan.tiles.furnaces).toHaveLength(1)
    await page.evaluate(() => window.game.persist.saveLocal())

    await reloadWorld(page)

    const after = await page.evaluate(() => {
      const g = window.game
      const f = g.inventory.furnaces.peek([6, 137, 9])
      return {
        sign: g.signs.signTextAt?.(2, 137, 9)?.lines ?? null,
        painting: g.paintings.paintingAt(4, 138, 9)?.name ?? null,
        furnace: f && f.slots.map((s) => s && { key: g.blockKey(s.id) === 'air' ? s.id : g.blockKey(s.id), count: s.count }),
      }
    })
    expect(after.sign).toEqual(['Casey', 'was', 'here', ''])
    expect(after.painting).toBe('kebab')
    expect(after.furnace?.[2]).toEqual({ key: 'stone', count: 3 })
    expect(after.furnace?.[1]?.count).toBe(2)
  })
})

test.describe('forget me', () => {
  test('confirms in-game, then wipes the world, the name and the visitor id', async ({ page }) => {
    await boot(page)
    let dialogs = 0
    page.on('dialog', (d) => { dialogs++; d.dismiss() })
    await chatCommand(page, '/nick Robin')
    const key = await otherThan(page, 3, 137, 3)
    await page.evaluate((key) => {
      window.noa.setBlock(window.game.ids[key], 3, 137, 3)
      return window.game.persist.saveLocal()
    }, key)
    // AI Evan's local visitor id, as aiEvan.js would have minted it.
    const idBefore = 'AAAAAAAAAAAAAAAAAAAAAAAA'
    await page.evaluate((id) => localStorage.setItem('world:v1:visitor-id', id), idBefore)

    await page.evaluate(() => window.game.menu.open())
    await page.click('#profile-open')
    await page.click('#profile-forget')
    await expect(page.locator('#profile-confirm')).toBeVisible()
    // Cancel really cancels.
    await page.click('#profile-forget-no')
    await expect(page.locator('#profile-confirm')).toBeHidden()
    expect(await page.evaluate(() => window.game.roster.displayNameOf(window.game.LOCAL_ID))).toBe('Robin')

    await page.click('#profile-forget')
    await Promise.all([
      page.waitForEvent('load', { timeout: 30_000 }),
      page.click('#profile-forget-yes'),
    ])
    await waitForWorld(page)

    expect(dialogs).toBe(0)
    expect(await page.evaluate(() => window.game.roster.displayNameOf(window.game.LOCAL_ID))).toBe('Guest')
    expect(await blockKeyAt(page, 3, 137, 3)).not.toBe(key)
    expect(await page.evaluate(() => window.game.persist.editCount())).toBe(0)
    const idAfter = await page.evaluate(() => localStorage.getItem('world:v1:visitor-id'))
    expect(idAfter).not.toBe(idBefore)
  })
})

/* ================================================================== *
 * GUEST AND SIGN-IN, THE BROWSER HALF.
 *
 * The Worker is replaced by a small fake answering /api/* through
 * page.route, and navigator.credentials by a stub, so these run under
 * `vite dev` in any engine. What they prove is the CLIENT's behaviour:
 * no prompt on arrival, what moves on sign-up, the choice when two worlds
 * meet, and that sign-out never drops unsynced work. The real ceremony
 * against the real Worker is test/63 (and the verifier itself, test/60).
 * ================================================================== */

function fakeServer() {
  const s = { n: 0, worlds: new Map(), names: new Map(), accounts: new Set(), loginAs: null,
    failWorldPut: false, calls: [] }
  const session = (visitor, account, extra = {}) => ({ visitor, account, login: true,
    token: `t.${visitor}.${account ? 1 : 0}`, nickname: s.names.get(visitor) ?? null, ...extra })
  const who = (req) => {
    const m = /^Bearer t\.(v_[^.]+)\.([01])$/.exec(req.headers().authorization ?? '')
    return m ? { id: m[1], account: m[2] === '1' } : null
  }
  const guest = () => session(`v_guest${String(++s.n).padStart(17, '0')}`, false)
  s.handle = async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const body = req.postData() ? JSON.parse(req.postData()) : null
    const me = who(req)
    s.calls.push([req.method(), path])
    const reply = (json, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) })
    switch (path) {
      case '/api/session': return reply(me ? session(me.id, me.account) : guest())
      case '/api/session/logout': return reply(guest())
      case '/api/account/forget': return reply(guest())
      case '/api/profile':
        if (me?.account && body?.nickname) s.names.set(me.id, body.nickname)
        return reply({ ok: true, nickname: body?.nickname })
      case '/api/auth/passkey/register/options':
        return reply({ challengeToken: 'c', publicKey: { challenge: 'AAAA', rp: { id: 'localhost', name: 'w' },
          user: { id: 'dg', name: 'x', displayName: 'x' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }] } })
      case '/api/auth/passkey/register/verify':
        s.accounts.add(me.id)
        if (body?.nickname && body.nickname !== 'Guest') s.names.set(me.id, body.nickname)
        return reply(session(me.id, true))
      case '/api/auth/passkey/login/options':
        return reply({ challengeToken: 'c', publicKey: { challenge: 'AAAA', rpId: 'localhost', allowCredentials: [] } })
      case '/api/auth/passkey/login/verify':
        return reply(session(s.loginAs, true))
      case '/api/world': {
        if (!me?.account) return reply({ error: 'sign in' }, 403)
        const w = s.worlds.get(me.id) ?? { rev: 0, save: null }
        if (req.method() === 'GET') return reply(w)
        if (s.failWorldPut) return reply({ error: 'down' }, 503)
        if (body.baseRev !== w.rev) return reply({ ok: false, conflict: true, ...w }, 409)
        s.worlds.set(me.id, { rev: w.rev + 1, save: body.save })
        return reply({ ok: true, rev: w.rev + 1 })
      }
      default: return route.fallback()
    }
  }
  return s
}

async function device(browser, server) {
  const context = await browser.newContext()
  await context.addInitScript(() => {
    localStorage.setItem('world:persist', '1')
    localStorage.setItem('world:api', '1')
    const buf = (str) => new TextEncoder().encode(str).buffer
    const cred = (response) => ({ id: 'Y3JlZA', rawId: buf('cred'), type: 'public-key', response })
    if (typeof window.PublicKeyCredential !== 'function') window.PublicKeyCredential = function () {}
    /* On the prototype, not the instance: WebKit drops an expando set on
     * navigator.credentials this early, and the real create() then waits on
     * an authenticator headless WebKit does not have. */
    const proto = Object.getPrototypeOf(navigator.credentials)
    proto.create = async () => cred({ clientDataJSON: buf('{}'), attestationObject: buf('a') })
    proto.get = async () => cred({ clientDataJSON: buf('{}'), authenticatorData: buf('a'),
      signature: buf('s'), userHandle: buf('h') })
  })
  await context.route('**/api/**', server.handle)
  const page = await context.newPage()
  await bootWorld(page)
  await page.waitForFunction(() => window.game.account.state.online, null, { timeout: 10_000 })
  return { context, page }
}

const acct = (page) => page.evaluate(() => ({ ...window.game.account.state,
  name: window.game.roster.displayNameOf(window.game.LOCAL_ID) }))

async function edit(page, x = 3, y = 137, z = 3) {
  const key = await otherThan(page, x, y, z)
  await page.evaluate(([key, x, y, z]) => {
    window.noa.setBlock(window.game.ids[key], x, y, z)
    return window.game.persist.saveLocal()
  }, [key, x, y, z])
  return key
}

async function openProfile(page) {
  await page.evaluate(() => window.game.menu.open())
  await page.click('#profile-open')
}

test.describe('guest and sign-in', () => {
  test.setTimeout(240_000)

  test('a guest plays at once: no prompt, a session in the background, the world kept locally', async ({ browser }) => {
    const server = fakeServer()
    const a = await device(browser, server)
    expect(await a.page.locator('#profile').isHidden()).toBe(true)
    expect(await a.page.locator('#pause').isHidden()).toBe(true)
    expect(await acct(a.page)).toMatchObject({ account: false, online: true, name: 'Guest' })
    // A guest never touches the saved-world route.
    const key = await edit(a.page)
    expect(server.calls.filter(([, p]) => p === '/api/world')).toEqual([])
    await reloadWorld(a.page)
    expect(await blockKeyAt(a.page, 3, 137, 3)).toBe(key)
    await a.context.close()
  })

  test('signing up keeps the id, the name and the world, and pushes the world to the account', async ({ browser }) => {
    const server = fakeServer()
    const a = await device(browser, server)
    const guest = await acct(a.page)
    await chatCommand(a.page, '/nick Casey')
    const key = await edit(a.page)
    await openProfile(a.page)
    await expect(a.page.locator('#profile-status')).toHaveText('Guest')
    await a.page.getByRole('button', { name: 'Create Passkey' }).click()
    await expect(a.page.locator('#profile-status')).toHaveText('Signed in')
    expect(await acct(a.page)).toMatchObject({ account: true, visitor: guest.visitor, name: 'Casey' })
    const saved = server.worlds.get(guest.visitor)?.save
    expect(saved.worlds.overworld.edits.some((e) => e[0] === 3 && e[1] === 137 && e[2] === 3 && e[3] === key)).toBe(true)
    await a.context.close()
  })

  test('a second device with nothing to lose just loads the account world', async ({ browser }) => {
    const server = fakeServer()
    const a = await device(browser, server)
    await chatCommand(a.page, '/nick Casey')
    const key = await edit(a.page)
    await openProfile(a.page)
    await a.page.getByRole('button', { name: 'Create Passkey' }).click()
    await expect(a.page.locator('#profile-status')).toHaveText('Signed in')
    server.loginAs = (await acct(a.page)).visitor
    // One booted world at a time: two under software GL time out.
    await a.context.close()

    const b = await device(browser, server)
    await openProfile(b.page)
    await Promise.all([
      b.page.waitForEvent('load', { timeout: 30_000 }),
      b.page.getByRole('button', { name: 'Sign In' }).click(),
    ])
    await waitForWorld(b.page)
    await b.page.waitForFunction(() => window.game.account.state.online, null, { timeout: 10_000 })
    expect(await acct(b.page)).toMatchObject({ account: true, visitor: server.loginAs, name: 'Casey' })
    expect(await blockKeyAt(b.page, 3, 137, 3)).toBe(key)
    await b.context.close()
  })

  test('two worlds meet: the visitor chooses, and either choice is honoured', async ({ browser }) => {
    const server = fakeServer()
    const a = await device(browser, server)
    const accountKey = await edit(a.page, 3, 137, 3)
    await openProfile(a.page)
    await a.page.getByRole('button', { name: 'Create Passkey' }).click()
    await expect(a.page.locator('#profile-status')).toHaveText('Signed in')
    server.loginAs = (await acct(a.page)).visitor
    await a.context.close()

    // Device B has its own guest progress somewhere else.
    for (const [choice, x] of [['#profile-choice-local', 5], ['#profile-choice-account', 7]]) {
      const b = await device(browser, server)
      const localKey = await edit(b.page, x, 137, x)
      await openProfile(b.page)
      await b.page.getByRole('button', { name: 'Sign In' }).click()
      await expect(b.page.locator('#profile-choice')).toBeVisible()
      // Nothing has been written to the account while the choice is open.
      const revBefore = server.worlds.get(server.loginAs).rev
      await b.page.waitForTimeout(500)
      expect(server.worlds.get(server.loginAs).rev).toBe(revBefore)

      await Promise.all([b.page.waitForEvent('load', { timeout: 30_000 }), b.page.click(choice)])
      await waitForWorld(b.page)
      expect((await acct(b.page)).account).toBe(true)
      if (choice === '#profile-choice-local') {
        expect(await blockKeyAt(b.page, 5, 137, 5)).toBe(localKey)
        expect(server.worlds.get(server.loginAs).rev).toBe(revBefore + 1)
        const edits = server.worlds.get(server.loginAs).save.worlds.overworld.edits
        expect(edits.some((e) => e[0] === 5 && e[2] === 5)).toBe(true)
        expect(edits.some((e) => e[0] === 3 && e[2] === 3)).toBe(false)
      } else {
        // The account's world (round one's choice) is loaded; this guest's
        // edit at 7,7 is gone, and the account was not written to.
        expect(await blockKeyAt(b.page, 7, 137, 7)).not.toBe(localKey)
        expect(await b.page.evaluate(() => window.game.persist.editCount())).toBeGreaterThan(0)
        expect(server.worlds.get(server.loginAs).rev).toBe(revBefore)
      }
      await b.context.close()
    }
    expect(accountKey).toBeTruthy()
  })

  test('sign out refuses to wipe the world when the account cannot be reached', async ({ browser }) => {
    const server = fakeServer()
    const a = await device(browser, server)
    await openProfile(a.page)
    await a.page.getByRole('button', { name: 'Create Passkey' }).click()
    await expect(a.page.locator('#profile-status')).toHaveText('Signed in')
    await a.page.click('#profile-done')
    const key = await edit(a.page)
    server.failWorldPut = true
    await openProfile(a.page)
    await a.page.getByRole('button', { name: 'Sign Out' }).click()
    await expect(a.page.locator('#profile-error')).toContainText('Could not save')
    expect((await acct(a.page)).account).toBe(true)
    expect(await blockKeyAt(a.page, 3, 137, 3)).toBe(key)

    server.failWorldPut = false
    const id = (await acct(a.page)).visitor
    await Promise.all([
      a.page.waitForEvent('load', { timeout: 30_000 }),
      a.page.getByRole('button', { name: 'Sign Out' }).click(),
    ])
    await waitForWorld(a.page)
    await a.page.waitForFunction(() => window.game.account.state.online, null, { timeout: 10_000 })
    expect(await acct(a.page)).toMatchObject({ account: false, name: 'Guest' })
    expect((await acct(a.page)).visitor).not.toBe(id)
    expect(server.worlds.get(id).save.worlds.overworld.edits.length).toBeGreaterThan(0)
    await a.context.close()
  })
})
