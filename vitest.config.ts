import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '') } },
  // Testes gravam no banco: só usam Postgres se ele for indicado de propósito, nunca o DATABASE_URL do app.
  test: { env: { DATABASE_URL: process.env.TESTE_DATABASE_URL ?? '' }, include: ['testes/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000 },
})
