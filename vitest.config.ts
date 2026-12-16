import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: [
            'tests/unit/**/*.{test,spec}.ts',
            'tests/integration/**/*.{test,spec}.ts',
            'tests/acceptance/**/*.{test,spec}.ts',
          ],
          exclude: ['tests/unit/hud/**', 'tests/unit/platform/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'hud',
          environment: 'happy-dom',
          include: ['tests/unit/hud/**/*.{test,spec}.ts', 'tests/unit/platform/**/*.{test,spec}.ts'],
        },
      },
    ],
  },
});
