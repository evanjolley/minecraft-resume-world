// Lint guardrails for the simplification pass (docs/REFACTOR.md).
// Existing violations are frozen in eslint-suppressions.json; new code must be clean.
// After fixing old code, run `npm run lint:prune` so the suppression file shrinks.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import sonarjs from 'eslint-plugin-sonarjs'
import unicorn from 'eslint-plugin-unicorn'
import playwright from 'eslint-plugin-playwright'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'public/**',
      'node_modules/**',
      'corpus/**',
      '.wrangler/**',
      '.mcgen/**',
      'test-results/**',
      '**/*.generated.js',
      '*-src/**',
      'docs/**',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  sonarjs.configs.recommended,
  unicorn.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, ...globals.worker },
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { requireDefaultForNonUnion: true, considerDefaultExhaustiveForUnions: false },
      ],
      'sonarjs/cognitive-complexity': ['error', 10],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      complexity: ['error', 12],
      'no-new-func': 'error',
      'no-eval': 'error',

      // Unicorn rules that only fight the house style, with no simplicity payoff.
      'unicorn/prevent-abbreviations': 'off', // x, y, z, dx, ctx, def are the domain vocabulary
      'unicorn/filename-case': 'off', // camelCase files throughout; renaming is churn
      'unicorn/no-null': 'off', // noa and Babylon APIs use null
      'unicorn/no-array-reduce': 'off',
      'unicorn/numeric-separators-style': 'off', // block ids and colours read better unseparated
      'unicorn/number-literal-case': 'off',
      'unicorn/prefer-math-trunc': 'off', // `| 0` is deliberate in hot voxel loops
      'unicorn/name-replacements': 'off', // same as prevent-abbreviations
      'unicorn/consistent-boolean-name': 'off', // renames only, no structural payoff
      'unicorn/prefer-global-this': 'off', // browser code says window; ~3k pointless edits
      'unicorn/single-line-block-comment-style': 'off', // comment formatting
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off', // comment formatting
    },
  },
  {
    // Plain JS for now: no type info is enforced (checkJs is off), so the
    // type-aware rules would only restate "this is any". They come back per
    // file as each one moves to .ts.
    files: ['**/*.{js,mjs,cjs}'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
      '@typescript-eslint/restrict-plus-operands': 'off',
    },
  },
  {
    // Playwright's recommended set, raised from warn to error so the
    // existing hits land in the suppression file and new ones fail.
    files: ['test/**/*.{js,mjs}'],
    plugins: playwright.configs['flat/recommended'].plugins,
    rules: Object.fromEntries(
      Object.keys(playwright.configs['flat/recommended'].rules).map((rule) => [rule, 'error']),
    ),
  },
)
