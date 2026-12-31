import { MAX_NAME_LENGTH } from './identity.js'

// AI Evan's client tools, shared by src/aiEvan.js and worker/agent/. The worker uses its own copy of the wording, never the client's,
// so a browser cannot inject prompt text, and the tools block stays byte-identical for caching.

// A copy of src/poi.js's ids, names and labels: importing poi.js would pull every build into the Worker. Spec 112 checks they agree.
export const TOUR_PLACES = [
  { id: 'omaha', name: 'Omaha', label: 'Nebraska', chapter: 'ch1' },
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
