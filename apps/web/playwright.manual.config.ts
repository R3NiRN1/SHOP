import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Explicitly run against a separate standalone process. No external payment provider.
export default defineConfig({
  ...base,
  testMatch: '**/*.manual.ts',
  webServer: {
    command: 'node .next/standalone/apps/web/server.js',
    url: 'http://127.0.0.1:3001/api/health',
    env: {
      PORT: '3001', HOSTNAME: '127.0.0.1', SHOP_MODE: 'manual',
      SHOP_AUTH: '', SHOP_PAYMENTS: '', SHOP_TITLE: 'Disposable order test',
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
