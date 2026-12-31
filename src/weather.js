import { GAMERULES } from './authority.js'
import { MC } from './physics.js'
import { createRainVolume } from './particles.js'
import { createRainAmbience } from './rainAudio.js'

/*
 * Weather state. Rendering lives in particles.js, sky.js and rainAudio.js. The state decorates
 * authority.js with requestWeather so it has one owner. Numbers are vanilla's: levels ramp 0.01/tick,
 * raining above 0.2, thundering above 0.9, thunder multiplied by rain. No snow: there are no biomes.
 */

// Vanilla UniformInt timers. /weather with no duration samples these too.
const RAIN_DELAY = [12000, 180000]
const RAIN_DURATION = [12000, 24000]
const THUNDER_DELAY = [12000, 180000]
const THUNDER_DURATION = [3600, 15600]

// Vanilla rolls 1/100000 per chunk per tick over ~200 chunks near the player; 1/500 matches that rate here.
const BOLT_ODDS_PER_TICK = 1 / 500

const FLASH_TICKS = 2

export const WEATHER_KINDS = ['clear', 'rain', 'thunder']

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v)
const sample = ([lo, hi]) => lo + Math.floor(Math.random() * (hi - lo + 1))

// authority.js's refusal string, which is not exported.
const NOT_ALLOWED = { ok: false, error: 'Unknown or incomplete command, see below for error' }

/**
 * @param {object} noa
 * @param {object} deps
 * @param {object} deps.sky        installSky's handle; weather pushes levels into it.
 * @param {object} deps.authority  decorated with requestWeather.
 * @param {object} [deps.sounds]   installSounds' handle, for its AudioContext only.
 */
export function installWeather(noa, { sky, authority, sounds = null } = {}) {
  const rain = createRainVolume(noa)
  const ambience = createRainAmbience(sounds)

  // Registered into authority.js's GAMERULES table at runtime.
  if (!GAMERULES.doWeatherCycle) {
    GAMERULES.doWeatherCycle = { type: 'boolean', value: true }
  }

  // Vanilla LevelData: two countdowns plus a clear-weather override.
  let raining = false
  let thundering = false
  let clearTime = 0
  let rainTime = sample(RAIN_DELAY)
  let thunderTime = sample(THUNDER_DELAY)

  let rainLevel = 0
  let thunderLevel = 0
  let flashTicks = 0
  let bolts = 0

  const isRaining = () => rainLevel > 0.2
  const isThundering = () => thunderLevel * rainLevel > 0.9

  const kind = () => (thundering ? 'thunder' : raining ? 'rain' : 'clear')

  function setParameters(clear, weather, isRain, isThunder) {
    clearTime = clear
    rainTime = weather
    thunderTime = weather
    raining = isRain
    thundering = isThunder
  }

  // Vanilla advanceWeatherCycle. Parking both timers at 1 during clear weather makes them flip together after.
  function advanceCycle(ticks) {
    if (clearTime > 0) {
      clearTime -= ticks
      thunderTime = thundering ? 0 : 1
      rainTime = raining ? 0 : 1
      thundering = false
      raining = false
      return
    }
    if (thunderTime > 0) {
      thunderTime -= ticks
      if (thunderTime <= 0) thundering = !thundering
    } else {
      thunderTime = thundering ? sample(THUNDER_DURATION) : sample(THUNDER_DELAY)
    }
    if (rainTime > 0) {
      rainTime -= ticks
      if (rainTime <= 0) raining = !raining
    } else {
      rainTime = raining ? sample(RAIN_DURATION) : sample(RAIN_DELAY)
    }
  }

  function strike() {
    bolts++
    flashTicks = FLASH_TICKS
    // Pushed here too because sky.js's tick runs before this one.
    sky.setWeatherLevels({ rain: rainLevel, thunder: thunderLevel * rainLevel, flash: 1 })
    ambience.thunder(Math.random())
  }

  noa.on('tick', (dtMs) => {
    const ticks = (dtMs / 1000) * MC.TICKS_PER_SECOND

    // doWeatherCycle gates only the countdown, as in vanilla.
    if (GAMERULES.doWeatherCycle.value) advanceCycle(ticks)

    const step = 0.01 * ticks
    rainLevel = clamp01(rainLevel + (raining ? step : -step))
    thunderLevel = clamp01(thunderLevel + (thundering ? step : -step))

    if (flashTicks > 0) flashTicks -= ticks

    const storm = thunderLevel * rainLevel
    const flash = flashTicks > 0 ? Math.min(1, flashTicks / FLASH_TICKS) : 0

    sky.setWeatherLevels({ rain: rainLevel, thunder: storm, flash })
    rain.setLevel(rainLevel)
    // weather.rain.above when the column overhead is closed.
    ambience.setLevel(rainLevel, rain.sheltered)

    // Vanilla only strikes where it is raining (isRainingAt).
    if (isThundering() && rain.openColumns > 0 && Math.random() < BOLT_ODDS_PER_TICK * ticks) {
      strike()
    }
  })

  authority.requestWeather = async (what, duration = null) => {
    if (!authority.isOperator()) return NOT_ALLOWED
    if (!WEATHER_KINDS.includes(what)) return { ok: false, error: `Unknown weather type: ${what}` }
    if (what === 'clear') setParameters(duration ?? sample(RAIN_DELAY), 0, false, false)
    else if (what === 'rain') setParameters(0, duration ?? sample(RAIN_DURATION), true, false)
    else setParameters(0, duration ?? sample(THUNDER_DURATION), true, true)
    return { ok: true, message: `Set the weather to ${what === 'thunder' ? 'rain & thunder' : what}` }
  }

  return {
    get kind() { return kind() },
    get rainLevel() { return rainLevel },
    get thunderLevel() { return thunderLevel * rainLevel },
    isRaining,
    isThundering,
    get bolts() { return bolts },
    strike,
    get timeLeft() { return clearTime > 0 ? clearTime : rainTime },
    rain,
    ambience,
    dispose() { rain.dispose(); ambience.dispose() },
  }
}
