import { TOUCH_UI } from './touchUi.js'
import { MAX_NAME_LENGTH, checkNickname } from './nickname.js'
import { clearLocal } from './persistence.js'
import { forgetVisitor, localVisitorId } from './aiEvan.js'

// Profile screen inside #pause, so the menu's input lock covers it: the name and Forget Me.

export function installProfile({ roster, localId, session, persist, chat, menuButtons }) {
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
    <div class="button-row profile-bottom">
      <button id="profile-forget" class="mc-button">Forget Me</button>
      <button id="profile-done" class="mc-button">Done</button>
    </div>
    <div id="profile-confirm" class="hidden" role="alertdialog" aria-labelledby="profile-confirm-title">
      <h1 id="profile-confirm-title">Forget everything?</h1>
      <p class="profile-status">Your world, name, visit counts and what AI Evan remembers
        are deleted. This cannot be undone.</p>
      <div class="button-row profile-bottom">
        <button id="profile-forget-yes" class="mc-button">Forget Everything</button>
        <button id="profile-forget-no" class="mc-button">Cancel</button>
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
    #profile .profile-bottom { width: 400px; margin-top: 8px; }
    #profile-confirm { position: absolute; inset: 0; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 12px; background: rgba(0,0,0,0.92); }
    #profile-confirm.hidden { display: none; }
    #profile-confirm h1 { color: #ff5555; }`
  document.head.appendChild(style)

  const $ = (id) => document.getElementById(id)
  const input = $('profile-name')
  const error = $('profile-error')

  const say = (text) => chat?.addMessage({ text, kind: 'system' })

  /**
   * Rename. The roster moves on the spot so the nametag updates.
   * @returns {{ok: boolean, name?: string, error?: string}}
   */
  function rename(name) {
    const check = checkNickname(name)
    if (!check.ok) return { ok: false, error: check.message }
    if (check.name !== roster.displayNameOf(localId)) roster.setName(localId, check.name)
    return { ok: true, name: check.name }
  }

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

  // In-game confirm, not confirm(): a native dialog steals pointer lock.
  // Order: pause saving, ask the server while the session exists, wipe local, reload.
  const confirm = $('profile-confirm')
  const LOCAL_KEYS = ['world:v1:visitor-id', 'world:v1:session', 'world:v1:account',
    'world.operator', 'world:v1:player-name']

  async function forgetEverything() {
    busy(true)
    persist?.pause()
    const res = await session.forget()
    if (!res.ok) {
      busy(false)
      persist?.resume()
      confirm.classList.add('hidden')
      error.textContent = 'Could not reach the server, so nothing was deleted. Try again?'
      return
    }
    // Unsigned deploy: memory is keyed by the browser's own id.
    if (!res.server && session.enabled) {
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

  function save() {
    error.textContent = ''
    const res = rename(input.value)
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
    panel.classList.remove('hidden')
    pause.classList.add('profile-open')
    // A phone keyboard would cover the panel.
    if (TOUCH_UI) return
    input.focus()
    input.select()
  }
  const close = () => {
    confirm.classList.add('hidden')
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

  chat?.command('nick', 'Changes your name: /nick <name>', ([name]) => {
    if (!name) return chat.parseError('/nick')
    const res = rename(name)
    if (!res.ok) chat.addMessage({ text: res.error, kind: 'error' })
    else say(`You are now ${res.name}`)
  }, { args: [{ name: 'name' }] })

  // Close with the menu, so the next Escape opens the menu.
  new MutationObserver(() => {
    if (pause.classList.contains('hidden') && !panel.classList.contains('hidden')) close()
  }).observe(pause, { attributes: true, attributeFilter: ['class'] })

  return { open, close, rename, get isOpen() { return !panel.classList.contains('hidden') } }
}
