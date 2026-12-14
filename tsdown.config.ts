import { defineConfig } from 'tsdown'

export default defineConfig([
  {
    entry: ['src/index.ts'],
    fixedExtension: false,
    dts: { tsc: { build: true } },
  },
])
