import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * The owner's imports rule: every import sits at the top of its module, as a static import. No `import()` in a function
 * body, no `import('x').T` in a type, and no import after other code.
 */
const importsAtTop = [
  {
    selector: 'ImportExpression',
    message: 'Import at the top of the module: a dynamic import() is not allowed.',
  },
  {
    selector: 'TSImportType',
    message: "Import the type at the top of the module instead of writing import('…') in a type.",
  },
  {
    selector: 'Program > :not(ImportDeclaration) ~ ImportDeclaration',
    message: 'Imports go at the top of the module, before any other statement.',
  },
];

export default defineConfig([
  globalIgnores(['dist', 'dist-e2e', 'dist-e2e-api', 'coverage', 'playwright-report', 'test-results']),
  {
    files: ['**/*.{js,ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-syntax': ['error', ...importsAtTop],
      // `const { [id]: _gone, ...rest } = map` drops a key on purpose; a leading underscore marks a name kept unused.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // Off: an `async` method that implements a Promise interface (the sample source, the prefs store) is async so that a
      // throw inside it becomes a rejected promise, as the API's would. Dropping `async` would turn it into a synchronous throw.
      '@typescript-eslint/require-await': 'off',
      // A switch over a union or an enum names every member, so a new member fails the lint until it is handled. A default
      // that is there for the `never` check is still allowed.
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: false, allowDefaultCaseForExhaustiveSwitch: true },
      ],
    },
  },
  {
    // The two classic hooks rules. The plugin's React Compiler rules (refs, set-state-in-effect, immutability and the rest)
    // check code for the compiler, which this React 18 app does not use. The Fast Refresh rule is a dev-server nicety:
    // a module that exports a component beside its context or hook reloads the page instead of hot-swapping.
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Tests assert on mocks (`expect(api.get).toHaveBeenCalled()` reads a method off its object) and build loosely typed
    // fakes, which these rules would flag on every line; the rules that catch a lost promise stay on. A mock's cast often
    // widens a literal (`'api' as 'api' | 'sample'`, often inside `vi.hoisted`), which the assertion rule takes for unneeded.
    files: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'e2e/**', 'e2e-api/**'],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
    },
  },
  {
    // The config files at the root belong to no tsconfig that type-checks them, so they get the rules that need no types.
    files: ['*.{js,ts}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': 'off',
    },
  },
]);
