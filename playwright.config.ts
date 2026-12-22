import { defineConfig } from '@playwright/test';

const CI_LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader'];

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: process.env.CI ? 3 : 4,
  retries: 0,
  timeout: 60_000,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    launchOptions: {
      chromiumSandbox: true,
      ...(process.env.CI ? { args: CI_LAUNCH_ARGS } : {}),
    },
  },
});
