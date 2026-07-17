import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts', 'src/prompts/**/*.ts'],
      exclude: ['src/lib/store/firestore.ts', 'src/lib/llm/vertex.ts'],
      thresholds: {
        lines: 80,
        // 核心安全模块单独卡 95(见 CODING-STANDARDS §6.3)
        'src/lib/metering/**': { lines: 95 },
        'src/lib/tenancy/**': { lines: 95 },
        'src/lib/config/**': { lines: 95 },
        'src/lib/uploads/**': { lines: 95 },
      },
    },
  },
})
