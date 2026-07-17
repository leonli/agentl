import { defineConfig } from '@playwright/test'

/**
 * e2e：production build + memory store + mock LLM（不联网不烧钱）。
 * 串行执行 —— 全部用例共享同一进程内存态（预算/限流是全局的）。
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run start',
    url: 'http://127.0.0.1:3100',
    timeout: 90_000,
    reuseExistingServer: !process.env.CI,
    env: {
      AGENTL_STORE: 'memory',
      AGENTL_LLM: 'mock',
      AGENTL_ADMIN_MODE: 'open',
      AGENTL_UPLOAD_BUCKET: '',
    },
  },
})
