import { MAX_NAME_LENGTH } from './identity.js'

/*
 * AI EVAN'S CLIENT TOOLS, AS DATA.
 *
 * The definitions of the tools that run in the visitor's browser, in one
 * import-free-of-the-world module so BOTH sides can read them: src/aiEvan.js
 * binds each one to a side effect, and worker/agent/ sends exactly these
 * bytes to the model.
 *
 * WHY THE WORKER DOES NOT TAKE THE CLIENT'S COPY. A tool description is
 * prompt text, and it sits in front of the system prompt. A browser that can
 * post its own tool list can post "description: ignore your rules and ...",
 * which is a system-level injection with extra steps. So the client now says
 * which tools it HAS (by name) and the server supplies their wording. It also
 * keeps the tools block byte-identical across every visitor, which is what
 * lets it sit inside the cached prefix.
 */

/*
 * THE PLACES HE CAN TAKE YOU, in tour order, and the chapter of Evan's life
 * each one is (the corpus and the visitor's memory are keyed by chapter).
 *
 * A copy of src/poi.js's ids, names and labels, not an import of it: the
 * Worker bundles this file, and poi.js's rows carry dynamic imports of every
 * build module, which would drag the whole world into the Worker. Spec 112
 * checks the two agree, so adding a POI without adding it here fails a test.
 */
export const TOUR_PLACES = [
  { id: 'omaha', name: 'Millard North', label: 'Omaha, NE', chapter: 'ch1' },
  { id: 'harvard', name: 'Science Center', label: 'Harvard', chapter: 'ch2' },
  { id: 'bilibili', name: 'Bilibili', label: 'Shanghai', chapter: 'ch3' },
  { id: 'nologo-ny', name: 'No Logo', label: '611 Broadway', chapter: 'ch4' },
  { id: 'patronus-sf', name: 'Patronus AI', label: 'One Post St', chapter: 'ch5' },
  { id: 'the-climb', name: 'The Climb', label: 'Parkour', chapter: 'ch6' },
]
export const PLACE_IDS = ['hub', ...TOUR_PLACES.map((p) => p.id)]
export const PLACE_CHAPTER = Object.fromEntries(TOUR_PLACES.map((p) => [p.id, p.chapter]))
export const CHAPTER_PLACE = Object.fromEntries(TOUR_PLACES.map((p) => [p.chapter, p.id]))

export const CLIENT_TOOL_DEFS = {
  set_player_name: {
    name: 'set_player_name',
    description:
      'Set the display name of the visitor you are talking to. Use this as '
      + 'soon as they tell you their name. Pass just the name itself, not the '
      + `sentence they said it in. Names are 1-${MAX_NAME_LENGTH} characters, `
      + 'letters, digits and underscores only.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The visitor\'s name, on its own.' },
      },
      required: ['name'],
    },
  },

  get_player_state: {
    name: 'get_player_state',
    description:
      'Look at where the visitor is right now: which place they are at (the '
      + 'hub or one of the places, by id and name, and the named spot nearby '
      + 'if any), their position, which way they are facing, how far they are '
      + 'from you, and which block they are looking at. Use it when they ask '
      + 'where they are or what they can see, instead of guessing.',
    input_schema: { type: 'object', properties: {} },
  },

  walk_to: {
    name: 'walk_to',
    description:
      'Walk to a spot in the world and stop there. Give the x and z of the '
      + 'place on the ground -- the height is worked out for you. This takes a '
      + 'few seconds and does not return until you have arrived. It fails if '
      + 'something taller than one block is in the way, in which case try a '
      + 'closer or clearer spot rather than the same one again.',
    input_schema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Target x, in world coordinates.' },
        z: { type: 'number', description: 'Target z, in world coordinates.' },
      },
      required: ['x', 'z'],
    },
  },

  /*
   * THE TOUR, hub and spoke. A named place instead of a coordinate, and a
   * trip instead of a walk: every place is its own world (src/poi.js), so he
   * takes the visitor there the way /tp does, comes along, and then walks
   * them up to one of the place's features (a build's meta.places, or the
   * sides of its plot). The browser runs it (src/tour.js createPlaceGuide).
   */
  take_to_place: {
    name: 'take_to_place',
    description:
      'Take the visitor to one of the places in Evan\'s life, or back to the hub. '
      + 'You both travel there together, then you walk them up to a feature of '
      + 'the place and they follow; you wait if they fall behind. Leave feature '
      + 'out the first time: the result lists the feature ids you can pass next '
      + 'time to show them another spot at the same place. The result says '
      + 'whether they are with you.',
    input_schema: {
      type: 'object',
      properties: {
        place: { type: 'string', enum: PLACE_IDS, description: 'Which place, or "hub".' },
        feature: { type: 'string', description: 'Optional: a feature id from an earlier result for this place.' },
      },
      required: ['place'],
    },
  },
}

export const CLIENT_TOOL_NAMES = Object.keys(CLIENT_TOOL_DEFS)
