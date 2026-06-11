// Hard rule: the signer makes no outbound network calls (ADR-002).
// Any outbound HTTP client or the global fetch is a lint error.
const noOutbound = [
  'axios', 'node-fetch', 'undici', 'got', 'superagent', 'request',
  'http', 'https', 'node:http', 'node:https',
].map((name) => ({ name, message: 'signer must not make outbound network calls (ADR-002)' }));

export default [
  {
    files: ['src/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
    rules: {
      'no-restricted-imports': ['error', { paths: noOutbound }],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'signer must not make outbound network calls (ADR-002)' },
      ],
    },
  },
];
