import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
export default tseslint.config({ ignores: ['dist', 'node_modules', 'test-results', 'playwright-report', 'public/vendor', 'frontend/gaze/webeyetrack/vendor'] }, js.configs.recommended, ...tseslint.configs.recommended, { files: ['scripts/*.mjs', '*.config.js'], languageOptions: { globals: globals.node } }, {
 files: ['**/*.{ts,tsx}'], languageOptions: { globals: { ...globals.browser, ...globals.node } },
 plugins: { 'react-hooks': hooks }, rules: { ...hooks.configs['recommended-latest'].rules }
});
