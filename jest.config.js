/** Unit + acceptance tests for the core (framework-free) logic. */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tests/tsconfig.json' }] },
  testTimeout: 60000,
  // Supabase Edge Functions (Deno) import npm packages as npm:<name>@<version>.
  moduleNameMapper: { '^npm:(@?[^@]+)@.*$': '$1' },
};
