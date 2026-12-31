import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import { defineConfig, lazyPlugins } from 'vite-plus'

const commit = () => {
  if (process.env.CF_PAGES_COMMIT_SHA) return process.env.CF_PAGES_COMMIT_SHA.slice(0, 7)
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'dev'
  }
}

export const alias = {
  react: 'preact/compat',
  'react-dom': 'preact/compat',
  'react/jsx-runtime': 'preact/jsx-runtime',
}

export default defineConfig({
  fmt: { semi: false, singleQuote: true },
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
    },
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ['src/generated/**'],
    overrides: [{ files: ['tests/**'], rules: { 'no-floating-promises': 'off' } }],
  },
  resolve: { alias, dedupe: ['react', 'react-dom', '@emotion/react'] },
  worker: { format: 'es' },
  build: { target: 'esnext', outDir: 'build' },
  // The scan for dependencies stops at a worker, and one found late reloads the page.
  optimizeDeps: { entries: ['index.html', 'src/worker/index.ts'], include: ['react', 'react-dom'] },
  plugins: lazyPlugins(() => [
    nodePolyfills({ include: ['buffer', 'stream', 'events', 'process'] }),
    preact(),
    {
      // `vp build --mode fake`: the app the browser tests drive, with a stand-in for FKN alone.
      name: 'pipe-fake-fkn',
      config: (_config, { mode }) => mode === 'fake' ? {
        resolve: { alias: [{ find: /^.*\/page\/fkn\.ts$/, replacement: fileURLToPath(new URL('./tests/fakes/fkn.ts', import.meta.url)) }] },
        build: { outDir: 'build-fake' },
      } : undefined,
    },
    {
      name: 'pipe-commit',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'pipe-commit', content: commit() }, injectTo: 'head' as const }],
    },
  ]),
})
