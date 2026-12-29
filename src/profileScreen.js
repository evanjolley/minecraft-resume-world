import { TOUCH_UI } from './touchUi.js'
import { MAX_NAME_LENGTH } from './nickname.js'
import { clearLocal, writeLocal } from './persistence.js'
import { forgetVisitor, localVisitorId } from './aiEvan.js'

/*
 * THE PROFILE SCREEN: your name, and signing in.
 *
 * Reached from the pause menu, never put in front of the world. A visitor
 * plays the instant the page loads, as Guest; picking a name and signing in
 * are both things you can do later, or never. Three ways to get a name, all
 * ending in the same roster.setName:
 *
 *   - tell AI Evan (his set_player_name tool)
 *   - /nick <name>
 *   - this screen
 *
 * Signing in is a passkey (docs/decisions.md says why not email or Google).
 * The buttons only appear when the Worker says login is enabled and the
 * browser can make a passkey, so a deploy without secrets shows no dead
 * button.
 *
 * Drawn INSIDE #pause, the way the Controls sheet sits over the menu: when
 * the menu closes this goes with it, and the menu's input lock already
 * covers it, so there is no second lock to keep straight.
 */

export function installProfile({ roster, localId, account, persist, chat, menuButtons }) {
  const pause = document.getElementById('pause')

  const panel = document.createElement('div')
  panel.id = 'profile'
  panel.className = 'hidden'
  panel.innerHTML = `
    <h1>Profile</h1>
    <label class="profile-label" for="profile-name">Name</label>
    <div class="profile-row">
      <input id="profile-name" maxlength="${MAX_NAME_LENGTH}" autocomplete="nickname" spellcheck="false">
      <button id="profile-save" class="mc-button">Save</button>
    </div>
    <p id="profile-error" class="profile-error" role="alert"></p>
    <p id="profile-status" class="profile-status"></p>
    <div class="button-row" id="profile-auth"></div>
    <div class="button-row profile-bottom">
      <button id="profile-forget" class="mc-button">Forget Me</button>
      <button id="profile-done" class="mc-button">Done</button>
    </div>
    <div id="profile-confirm" class="hidden" role="alertdialog" aria-labelledby="profile-confirm-title">
      <h1 id="profile-confirm-title">Forget everything?</h1>
      <p class="profile-status">Your world, name, passkey and what AI Evan remembers
        are deleted here and on the server. This cannot be undone.</p>
      <div class="button-row profile-bottom">
        <button id="profile-forget-yes" class="mc-button">Forget Everything</button>
        <button id="profile-forget-no" class="mc-button">Cancel</button>
      </div>
    </div>
    <div id="profile-choice" class="hidden" role="alertdialog" aria-labelledby="profile-choice-title">
      <h1 id="profile-choice-title">Which world?</h1>
      <p class="profile-status">Your account already has a world. The other one is deleted.</p>
      <div class="button-row profile-bottom">
        <button id="profile-choice-account" class="mc-button">Account World</button>
        <button id="profile-choice-local" class="mc-button">This World</button>
      </div>
    </div>`
  pause.appendChild(panel)

  const style = document.createElement('style')
  style.textContent = `
    #profile { position: absolute; inset: 0; z-index: 25; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 10px; background: rgba(0,0,0,0.82); }
    #profile.hidden { display: none; }
    #pause.profile-open > h1, #pause.profile-open > #pause-buttons { visibility: hidden; }
    #profile h1 { margin: 0 0 8px; font-size: 20px; font-weight: 400; color: #fff;
      text-shadow: 2px 2px 0 #3f3f3f; }
    #profile .profile-label { width: 400px; color: #a0a0a0; font-size: 13px; }
    #profile .profile-row { display: flex; gap: 8px; width: 400px; }
    #profile input { flex: 1; font: inherit; font-size: 15px; color: #e0e0e0; background: #000;
      border: 2px solid #a0a0a0; padding: 8px; outline: none; }
    #profile input:focus { border-color: #fff; }
    #profile .profile-row .mc-button { width: 110px; }
    #profile .profile-error { min-height: 16px; margin: 0; color: #ff5555; font-size: 13px;
      text-shadow: 1px 1px 0 #3f1515; width: 400px; }
    #profile .profile-status { margin: 0; color: #d8d8d8; font-size: 13px; width: 400px;
      text-shadow: 2px 2px 0 #3f3f3f; line-height: 1.4; }
    #profile #profile-auth { width: 400px; }
    #profile #profile-auth:empty { display: none; }
    #profile .profile-bottom { width: 400px; margin-top: 8px; }
    #profile-confirm { position: absolute; inset: 0; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 12px; background: rgba(0,0,0,0.92); }
    #profile-confirm.hidden { display: none; }
    #profile-choice { position: absolute; inset: 0; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 12px; background: rgba(0,0,0,0.92); }
    #profile-choice.hidden { display: none; }
    #profile-confirm h1 { color: #ff5555; }`
  document.head.appendChild(style)

  const $ = (id) => document.getElementById(id)
  const input = $('profile-name')
  const error = $('profile-error')
  const status = $('profile-status')
  const auth = $('profile-auth')

  const say = (text) => chat?.addMessage({ text, kind: 'system' })

  /**
   * Rename, with the server's say for an account. The local roster moves
   * first so the nametag updates on the spot; a server refusal moves it back.
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async function rename(name) {
    const before = roster.displayNameOf(localId)
    const res = await account.saveNickname(name)
    if (!res.ok) return res
    if (res.name !== before) roster.setName(localId, res.name)
    return { ok: true, name: res.name }
  }

  /*
   * A name set anywhere else (AI Evan's tool) also reaches an account's
   * stored profile. Guarded so the echo of our own rename does not loop.
   */
  let syncing = false
  roster.onChange((entry) => {
    if (!entry.local || entry.removed || syncing) return
    if (!account.state.account || account.state.nickname === entry.name) return
    syncing = true
    account.saveNickname(entry.name).finally(() => { syncing = false })
  })

  /* An account's stored name wins over whatever this browser remembered. */
  account.onChange((st) => {
    if (st.account && st.nickname && st.nickname !== roster.displayNameOf(localId)) {
      roster.setName(localId, st.nickname)
    }
    render()
  })

  function busy(on) {
    for (const b of panel.querySelectorAll('button')) b.disabled = on
  }

  function button(label, fn) {
    const b = document.createElement('button')
    b.className = 'mc-button'
    b.textContent = label
    b.addEventListener('click', fn)
    return b
  }

  function render() {
    const st = account.state
    status.textContent = st.account ? 'Signed in' : 'Guest'
    auth.replaceChildren()
    if (!st.login || !account.passkeysSupported()) return
    if (st.account) {
      auth.append(button('Sign Out', signOut))
    } else {
      auth.append(button('Create Passkey', register), button('Sign In', signIn))
    }
  }

  /*
   * SIGN UP keeps the visitor id (worker/account/passkey.js), so nothing
   * moves: the world, the name, visited chapters and AI Evan's memory are
   * all already keyed by it. The local save is pushed straight after.
   */
  async function register() {
    busy(true); error.textContent = ''
    const res = await account.register(roster.displayNameOf(localId))
    busy(false)
    if (!res.ok) { error.textContent = res.error; return }
    await persist?.sync()
    say('Signed in.')
    render()
  }

  const hasProgress = (save) => Object.values(save?.worlds ?? {})
    .some((w) => (w?.edits?.length ?? 0) > 0)

  /*
   * SIGN IN can land on a DIFFERENT visitor id (a passkey made on another
   * device), and then two worlds exist: the guest's, on screen, and the
   * account's, on the server. Saving is paused BEFORE the passkey prompt,
   * not after: the 30-second sync and the pagehide flush both stamp the save
   * with whoever is signed in at that moment, so a sync that fired between
   * the login and the reload would merge the guest's world into the account
   * without anyone choosing that.
   */
  let pendingLocal = null
  let pendingRev = 0

  async function signIn() {
    busy(true); error.textContent = ''
    /* The save is STARTED before the pause and awaited after the passkey
     * call, not before it: saveLocal snapshots synchronously, so the order
     * of what gets saved is unchanged, and account.login() reaches
     * navigator.credentials still inside the tap (see account.prepare). */
    const saved = persist?.saveLocal()
    const local = persist?.buildSave?.() ?? null
    persist?.pause()
    const loggingIn = account.login()
    await saved
    const res = await loggingIn
    if (!res.ok) { busy(false); persist?.resume(); error.textContent = res.error; return }
    if (!res.switched) {
      busy(false); persist?.resume()
      await persist?.sync()
      say('Signed in.')
      render()
      return
    }
    const remote = await account.call('/api/world', { method: 'GET' }).catch(() => null)
    if (!remote?.ok) {
      busy(false)
      error.textContent = 'Could not load your world. Reload to try again.'
      return
    }
    const remoteSave = remote.data?.save ?? null
    if (!hasProgress(local)) return loadAccountWorld()
    if (!hasProgress(remoteSave)) return keepThisWorld(local, remote.data?.rev ?? 0)
    // Both have something. The visitor decides; nothing is merged silently.
    pendingLocal = local
    pendingRev = remote.data?.rev ?? 0
    busy(false)
    $('profile-choice').classList.remove('hidden')
    $('profile-choice-account').focus()
  }

  async function loadAccountWorld() {
    pendingLocal = null
    busy(true)
    await clearLocal()
    location.reload()
  }

  async function keepThisWorld(local, rev) {
    busy(true)
    const save = { ...local, updatedAt: Date.now() }
    const res = await account.call('/api/world', { method: 'PUT', body: { baseRev: rev, save } })
      .catch(() => null)
    if (!res?.ok) {
      busy(false)
      error.textContent = 'Could not save this world to your account. Try again?'
      return
    }
    await writeLocal({ save, syncedRev: res.data.rev, dirty: false, owner: account.state.visitor })
    pendingLocal = null
    // What AI Evan knows about the guest goes with the world. Best effort:
    // a failure leaves it under the guest id, where it expires on its own.
    await account.adoptGuestMemory?.().catch(() => {})
    // The guest's name, if the account never had one.
    const name = roster.displayNameOf(localId)
    if (!account.state.nickname && name && name !== 'Guest') await account.saveNickname(name)
    location.reload()
  }

  /*
   * NEITHER: Escape, or the menu closing, while the choice is up. The sign-in
   * is undone (back to the guest session from before it) and saving resumes,
   * so the guest world on screen is still the one that gets saved. Without
   * this the visitor stayed signed in with saving paused, and the next
   * reload loaded the account world over the guest's.
   */
  async function cancelChoice() {
    if (!pendingLocal) return
    pendingLocal = null
    $('profile-choice').classList.add('hidden')
    const res = await account.cancelSignIn?.()
    busy(false)
    if (!res?.ok) {
      // Could not get the guest session back: stay paused rather than save
      // the guest world under the account, and say so.
      error.textContent = 'Sign-in was cancelled. Reload to keep playing this world.'
      return
    }
    persist?.resume()
    say('Sign-in cancelled.')
    render()
  }

  $('profile-choice').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelChoice() }
  })

  $('profile-choice-account').addEventListener('click', () => loadAccountWorld())
  $('profile-choice-local').addEventListener('click', () => keepThisWorld(pendingLocal, pendingRev))

  /*
   * SIGN OUT pushes the world to the account first and refuses to go on if
   * that fails: the local copy is wiped next, so a failed push would lose
   * whatever was played since the last sync.
   */
  async function signOut() {
    busy(true); error.textContent = ''
    await persist?.saveLocal()
    const synced = await persist?.sync()
    if (synced && !synced.ok && !synced.skipped) {
      busy(false)
      error.textContent = 'Could not save to your account. Try again?'
      return
    }
    persist?.pause()
    await clearLocal()
    roster.forget()
    await account.logout()
    location.reload()
  }

  /*
   * FORGET ME. Drawn in-game as a second panel over this one, never a
   * browser confirm(): a native dialog would steal pointer lock, look like
   * the page broke, and is suppressed outright in some embedded browsers.
   *
   * Order matters. The save is paused FIRST so the 4-second autosave and the
   * pagehide flush cannot write the world straight back after it is wiped.
   * The server is asked next, while the session that names this visitor
   * still exists; then the local copies go, then the page reloads as a
   * stranger.
   */
  const confirm = $('profile-confirm')
  const LOCAL_KEYS = ['world:v1:visitor-id', 'world:v1:session', 'world:v1:account',
    'world.operator', 'world:v1:player-name']

  async function forgetEverything() {
    busy(true)
    persist?.pause()
    const res = await account.forget()
    if (!res.ok) {
      busy(false)
      persist?.resume()
      confirm.classList.add('hidden')
      error.textContent = 'Could not reach the server, so nothing was deleted. Try again?'
      return
    }
    // No session server (an unsigned deploy): AI Evan's memory is keyed by
    // the browser's own id, so ask /api/evan to drop it directly.
    if (!res.server && account.enabled) {
      await forgetVisitor({ visitorId: () => localVisitorId() }).catch(() => {})
    }
    await clearLocal()
    roster.forget()
    for (const k of LOCAL_KEYS) { try { localStorage.removeItem(k) } catch { /* private mode */ } }
    location.reload()
  }

  $('profile-forget').addEventListener('click', () => {
    error.textContent = ''
    confirm.classList.remove('hidden')
    $('profile-forget-no').focus()
  })
  $('profile-forget-no').addEventListener('click', () => confirm.classList.add('hidden'))
  $('profile-forget-yes').addEventListener('click', forgetEverything)

  async function save() {
    error.textContent = ''
    const res = await rename(input.value)
    if (!res.ok) { error.textContent = res.error; return }
    input.value = res.name
    error.textContent = ''
    menuButton.textContent = label()
  }

  $('profile-save').addEventListener('click', save)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); save() }
    e.stopPropagation()
  })
  $('profile-done').addEventListener('click', () => close())

  const open = () => {
    input.value = roster.displayNameOf(localId)
    error.textContent = ''
    render()
    panel.classList.remove('hidden')
    pause.classList.add('profile-open')
    // A phone would throw its keyboard over the panel on open; there the
    // name field focuses when tapped, and the passkey options load now.
    if (TOUCH_UI) { account.prepare?.(); return }
    input.focus()
    input.select()
  }
  const close = () => {
    if (pendingLocal) cancelChoice()
    confirm.classList.add('hidden')
    $('profile-choice').classList.add('hidden')
    panel.classList.add('hidden')
    pause.classList.remove('profile-open')
    menuButton.textContent = label()
  }

  /* The pause-menu entry, a full-width row above Save and Quit. */
  const label = () => `Profile: ${roster.displayNameOf(localId)}`
  const menuButton = button(label(), open)
  menuButton.id = 'profile-open'
  const row = document.createElement('div')
  row.className = 'button-row'
  row.appendChild(menuButton)
  menuButtons.insertBefore(row, menuButtons.lastElementChild)
  roster.onChange((entry) => { if (entry.local) menuButton.textContent = label() })

  /* /nick, open to everyone: it only ever renames you. */
  chat?.command('nick', 'Changes your name: /nick <name>', async ([name]) => {
    if (!name) return chat.parseError('/nick')
    const res = await rename(name)
    if (!res.ok) chat.addMessage({ text: res.error, kind: 'error' })
    else say(`You are now ${res.name}`)
  }, { args: [{ name: 'name' }] })

  /* The menu closing (Back to Game, Escape) closes this too, so the next
   * Escape opens the menu and not a profile panel left up from last time. */
  new MutationObserver(() => {
    if (pause.classList.contains('hidden') && !panel.classList.contains('hidden')) close()
  }).observe(pause, { attributes: true, attributeFilter: ['class'] })

  render()
  return { open, close, rename, get isOpen() { return !panel.classList.contains('hidden') } }
}
