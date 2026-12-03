import eslint from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['node_modules/', 'android/', 'ios/', '.expo/', '.build/', '.vitest/', 'dist/', 'web-build/'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['**/*.{ts,tsx}'] })),
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.es2024, __DEV__: 'readonly' } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Typed mocks keep their real callback signatures; an explicit underscore
      // marks an intentionally unused argument (not an unused local variable).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/sounds/soundAssets.ts'],
    rules: {
      // Metro needs literal require() calls to bundle native audio assets.
      '@typescript-eslint/no-require-imports': ['error', { allow: ['\\.mp3$'] }],
    },
  },
  {
    files: ['scripts/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest, ...globals.browser } },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['metro.config.js', 'plugins/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
);
