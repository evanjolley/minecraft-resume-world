import { TOUCH_UI } from './touchUi.js'
import { MAX_NAME_LENGTH } from './nickname.js'
import { clearLocal, writeLocal } from './persistence.js'
import { forgetVisitor, localVisitorId } from './aiEvan.js'

// Profile screen inside #pause, so the menu's input lock covers it. Passkey buttons show only when login works.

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

  // Guarded so the echo of our own rename does not loop.
  let syncing = false
  roster.onChange((entry) => {
    if (!entry.local || entry.removed || syncing) return
    if (!account.state.account || account.state.nickname === entry.name) return
    syncing = true
    account.saveNickname(entry.name).finally(() => { syncing = false })
  })

  // An account's stored name wins over this browser's.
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

  // Sign up keeps the visitor id (worker/account/passkey.js), so nothing moves.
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

  // Sign in may land on another visitor id. Pause saving BEFORE the passkey prompt so no sync merges worlds.
  let pendingLocal = null
  let pendingRev = 0

  async function signIn() {
    busy(true); error.textContent = ''
    // Started before the pause and awaited after, so login() runs inside the user gesture.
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
    // Both have something: the visitor decides.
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
    await account.adoptGuestMemory?.().catch(() => {})
    const name = roster.displayNameOf(localId)
    if (!account.state.nickname && name && name !== 'Guest') await account.saveNickname(name)
    location.reload()
  }

  // Cancelled choice: undo the sign-in and resume saving the guest world.
  async function cancelChoice() {
    if (!pendingLocal) return
    pendingLocal = null
    $('profile-choice').classList.add('hidden')
    const res = await account.cancelSignIn?.()
    busy(false)
    if (!res?.ok) {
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

  // Push first and stop on failure: the local copy is wiped next.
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

  // In-game confirm, not confirm(): a native dialog steals pointer lock.
  // Order: pause saving, ask the server while the session exists, wipe local, reload.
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
    // Unsigned deploy: memory is keyed by the browser's own id.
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
    // A phone keyboard would cover the panel.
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

  const label = () => `Profile: ${roster.displayNameOf(localId)}`
  const menuButton = button(label(), open)
  menuButton.id = 'profile-open'
  const row = document.createElement('div')
  row.className = 'button-row'
  row.appendChild(menuButton)
  menuButtons.insertBefore(row, menuButtons.lastElementChild)
  roster.onChange((entry) => { if (entry.local) menuButton.textContent = label() })

  chat?.command('nick', 'Changes your name: /nick <name>', async ([name]) => {
    if (!name) return chat.parseError('/nick')
    const res = await rename(name)
    if (!res.ok) chat.addMessage({ text: res.error, kind: 'error' })
    else say(`You are now ${res.name}`)
  }, { args: [{ name: 'name' }] })

  // Close with the menu, so the next Escape opens the menu.
  new MutationObserver(() => {
    if (pause.classList.contains('hidden') && !panel.classList.contains('hidden')) close()
  }).observe(pause, { attributes: true, attributeFilter: ['class'] })

  render()
  return { open, close, rename, get isOpen() { return !panel.classList.contains('hidden') } }
}
