import { defineConfig, devices } from '@playwright/test';

const externalPreview = process.env.AVRENIQ_TEST_BASE_URL;
const baseURL = externalPreview ?? 'http://127.0.0.1:4173';

export default defineConfig({
  testDir:'./tests/e2e',
  fullyParallel:true,
  workers:2,
  use:{...devices['Desktop Chrome'],baseURL,trace:'retain-on-failure'},
  webServer:externalPreview ? undefined : {command:'node scripts/serve.mjs',url:baseURL,reuseExistingServer:false}
});

