const js = require('@eslint/js');
const globals = require('globals');
const prettier = require('eslint-config-prettier');

module.exports = [
    {
        ignores: ['jci/**', 'node_modules/**', 'server/data/*.json']
    },
    js.configs.recommended,
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: globals.node
        },
        rules: {
            'no-console': 'off',
            'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }]
        }
    },
    {
        // Runs in the browser next to the firmware GUI (see client/ui-polyfills.html).
        files: ['client/**/*.js'],
        languageOptions: {
            sourceType: 'script',
            globals: {
                ...globals.browser,
                // Guarded CommonJS export of the pure helpers, so node tests can load them.
                module: 'readonly',
                VideoDecoder: 'readonly',
                EncodedVideoChunk: 'readonly'
            }
        }
    },
    {
        // Node tests of the client code.
        files: ['client/**/*.test.js'],
        languageOptions: {
            sourceType: 'commonjs',
            globals: globals.node
        }
    },
    prettier
];
