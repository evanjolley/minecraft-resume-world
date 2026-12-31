// Everything the title screen says. Evan: this is the file to edit.
// - `button` is the label; `title` and `body` the screen it opens. Each body string is a paragraph, '' a blank line.
// - { text, href } is a link opening in a new tab.
// - Keep the keys (about, projects, contact, credits): the title screen places them by key.
// - The repo is PUBLIC. Splash lines live in src/splashes.js.

import { creditLines } from './credits.js'

export const TITLE = {
  wordmark: 'EVAN JOLLEY',
  edition: 'Resume Edition',
  version: 'Resume Edition 1.0',
  corner: 'Copyright Evan Jolley. Do distribute!',
}

export const SCREENS = {
  about: {
    button: 'About',
    title: 'About',
    body: [
      'TODO: a few lines about who Evan is.',
      '',
      'Edit src/titleContent.js to fill this in.',
    ],
  },
  projects: {
    button: 'Projects',
    title: 'Projects',
    body: [
      'TODO: list projects here, one paragraph each.',
      '',
      { text: 'Source code for this world', href: 'https://github.com/evanjolley/minecraft-resume-world' },
    ],
  },
  contact: {
    button: 'Contact',
    icon: 'mail',
    title: 'Contact',
    body: [
      'Email contact@evanjolley.com.',
    ],
  },
  credits: {
    button: 'Credits',
    icon: 'info',
    title: 'Credits',
    // Textures and sounds come from src/credits.js.
    body: [
      ...creditLines(),
      '',
      'Font: Monocraft by Idrees Hassan, SIL OFL 1.1.',
      'Not an official game product. Not approved by or associated with Mojang or Microsoft.',
    ],
  },
}
