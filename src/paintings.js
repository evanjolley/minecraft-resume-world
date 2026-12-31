// Painting registry: names, sizes in blocks, art sources. Shared by paintingArt.js and
// scripts/build-paintings.mjs so a size lives in one place. Vanilla sizes come from the 1.21.8 jar's
// textures/painting/*.png divided by 16. Paintings are blocks here, not entities (see paintingArt.js).

/** Vanilla's resolution: one painting pixel per 1/16 of a block. */
export const VANILLA_PX_PER_BLOCK = 16

// Custom paintings are photographs, so they use 128 px per block (a 3x2 is 393 KB of GPU texture)
// instead of vanilla's illegible 16.
export const CUSTOM_PX_PER_BLOCK = 128

// Keyed by size: vanilla PaintingItem picks from what fits the clicked space.
const VANILLA_BY_SIZE = {
  '1x1': ['alban', 'aztec', 'aztec2', 'bomb', 'kebab', 'meditative', 'plant', 'wasteland'],
  '1x2': ['graham', 'prairie_ride', 'wanderer'],
  '2x1': ['courbet', 'creebet', 'pool', 'sea', 'sunset'],
  '2x2': ['baroque', 'bust', 'earth', 'fire', 'humble', 'match', 'skull_and_roses',
    'stage', 'void', 'water', 'wind', 'wither'],
  '3x3': ['bouquet', 'cavebird', 'cotan', 'dennis', 'endboss', 'fern', 'owlemons',
    'sunflowers', 'tides'],
  '3x4': ['backyard', 'pond'],
  '4x2': ['changing', 'fighters', 'finding', 'lowmist', 'passage'],
  '4x3': ['donkey_kong', 'skeleton'],
  '4x4': ['burning_skull', 'orb', 'pigscene', 'pointer', 'unpacked'],
}

// Outside 1.21's #minecraft:placeable tag, so never rolled on placement.
const NOT_PLACEABLE = new Set(['earth', 'wind', 'fire', 'water'])

const VANILLA_VARIANTS = new Map(
  Object.entries(VANILLA_BY_SIZE).flatMap(([size, names]) => {
    const [w, h] = size.split('x').map(Number)
    return names.map(name => [name, {
      name, w, h, custom: false, placeable: !NOT_PLACEABLE.has(name),
    }])
  }))

// Custom paintings. Add a row and run `npm run paintings`. source is relative to paintings-src/
// (committed; licensing in docs/paintings.md). The source is cropped to w:h, never squashed.
export const ROOM_PORTRAITS = Array.from({ length: 8 }, (_, i) => `portrait_${i + 1}`)
export const MILLARD_POSTERS = ['world', 'elements', 'read', 'pennant', 'chalk', 'solar'].map(k => `poster_${k}`)
export const DORM_POSTERS = ['landscape', 'abstract', 'seascape', 'solar'].map(k => `poster_${k}`)

export const CUSTOM_PAINTINGS = [
  {
    // Public domain, Dmartin969. The Millard water tower, Evan's hometown,
    // in place of an unlicensed photo of the school. The name stays
    // millard_north because the slot is the Millard North POI's.
    name: 'millard_north',
    title: 'Millard, Omaha',
    source: 'millard_water_tower.jpg',
    w: 3,
    h: 2,
  },
  {
    // From one of Evan's Bilibili videos. 16:9 into 5x3 is 6% off.
    name: 'bilibili_video',
    title: 'Hey everybody, it\'s Evan again',
    source: 'bilibili_video.png',
    w: 5,
    h: 3,
  },
  // Third-party photos from Wikimedia Commons, credited in paintings-src/credits.json. Each source is
  // pre-cropped to the frame's aspect.
  {
    // CC BY 4.0, Ajay Suresh. The plaza side, terraces stepping up.
    name: 'harvard_science_center',
    title: 'Harvard Science Center',
    source: 'harvard_science_center.jpg',
    w: 5,
    h: 3,
  },
  {
    // CC BY-SA 4.0, Dead.rabbit. A portrait shot of the tower, cropped to
    // its base: the "One Post" lettering and the Montgomery / Post sign.
    name: 'patronus_sf',
    title: 'One Post Street, San Francisco',
    source: 'patronus_sf.jpg',
    w: 3,
    h: 2,
  },
  {
    // CC BY-SA 4.0, Kidfly182. Swappable: Evan has not picked this slot's
    // picture; the building the office was in is the placeholder choice.
    name: 'nologo_ny',
    title: 'The Cable Building, 611 Broadway',
    source: 'nologo_ny.jpg',
    w: 3,
    h: 2,
  },
  // Hub gate previews rendered by scripts/hub-previews.mjs. 48 px per block is plenty at 20 to 50 blocks.
  ...['omaha', 'harvard', 'bilibili', 'nologo_ny', 'patronus_sf', 'the_climb'].map(id => ({
    name: `hub_${id}`, title: '', source: `hub_${id}.png`, w: 5, h: 3, px: 48,
  })),
  // Room art from scripts/room-art.mjs, already at 96 px a block so the resize is a no-op.
  ...ROOM_PORTRAITS.map(name => ({ name, title: '', source: `${name}.png`, w: 1, h: 2, px: 96 })),
  ...[...new Set([...MILLARD_POSTERS, ...DORM_POSTERS])].map(name => ({ name, title: '', source: `${name}.png`, w: 1, h: 1, px: 96 })),
]

const CUSTOM_VARIANTS = new Map(
  CUSTOM_PAINTINGS.map(p => [p.name, { ...p, custom: true, placeable: false }]))

export const PAINTINGS = new Map([...VANILLA_VARIANTS, ...CUSTOM_VARIANTS])


// Two directories, a licence boundary: custom art is committed, vanilla art is extracted locally and
// gitignored, so deployed builds lack it (see paintingArt.js).
export const artUrl = (name) =>
  CUSTOM_VARIANTS.has(name)
    ? `paintings/${name}.png`
    : `paintings/vanilla/${name}.png`
