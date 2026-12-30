/*
 * EVERYTHING THE TITLE SCREEN SAYS, IN ONE FILE. Evan: this is the file to edit.
 *
 * How to edit
 *   - Change a button's label with `button`, the screen it opens with `title`
 *     and `body`. Each string in `body` is one paragraph; an empty string ''
 *     is a blank line. The text area scrolls, so length is fine.
 *   - A paragraph that is an object { text, href } is a link that opens in a
 *     new tab, e.g. { text: 'My resume', href: '/EvanJolley_Resume.pdf' }.
 *   - Do not rename the keys (about, projects, contact, credits): the title
 *     screen places them by key in Java's button slots.
 *   - This repo is PUBLIC. Write only what you are happy for anyone to read.
 *   - The yellow splash lines are not here: see src/splashes.js.
 *
 * Play, Options and Privacy are not placeholders: Play enters the world,
 * Options is the in-game options screen, Privacy is the /privacy text
 * (src/privacy.js).
 */

import { creditLines } from './credits.js'

export const TITLE = {
  /* The wordmark, drawn in stone blocks. Letters A-Z and spaces only. */
  wordmark: 'EVAN JOLLEY',
  /* The ribbon under it, where Java says "Java Edition". */
  edition: 'Resume Edition',
  /* Bottom-left and bottom-right corner lines. */
  version: 'Resume Edition 1.0',
  corner: 'Copyright Evan Jolley. Do distribute!',
}

export const SCREENS = {
  /* Multiplayer's slot, second full-width button. */
  about: {
    button: 'About',
    title: 'About',
    body: [
      'TODO: a few lines about who Evan is.',
      '',
      'Edit src/titleContent.js to fill this in.',
    ],
  },
  /* Realms' slot, third full-width button. */
  projects: {
    button: 'Projects',
    title: 'Projects',
    body: [
      'TODO: list projects here, one paragraph each.',
      '',
      { text: 'Source code for this world', href: 'https://github.com/evanjolley/minecraft-resume-world' },
    ],
  },
  /* The small square button left of Options (Java's Language globe). */
  contact: {
    button: 'Contact',
    icon: 'mail',
    title: 'Contact',
    body: [
      'Email contact@evanjolley.com.',
    ],
  },
  /* The small square button right of Privacy (Java's Accessibility). */
  credits: {
    button: 'Credits',
    icon: 'info',
    title: 'Credits',
    /* Textures and sounds come from src/credits.js, which reads the credits
     * data the asset builds ship with. Edit those files, not these lines. */
    body: [
      ...creditLines(),
      '',
      'Font: Monocraft by Idrees Hassan, SIL OFL 1.1.',
      'Not an official game product. Not approved by or associated with Mojang or Microsoft.',
    ],
  },
}
