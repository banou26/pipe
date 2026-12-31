import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { brokerFrameScript } from '@fkn/lib/broker-frame'
import { defineConfig, lazyPlugins } from 'vite-plus'

const commit = () => {
  if (process.env.CF_PAGES_COMMIT_SHA) return process.env.CF_PAGES_COMMIT_SHA.slice(0, 7)
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  check: { fmt: false },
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
  test: { include: ['tests/unit/**/*.test.ts'] },
  worker: { format: 'es' },
  build: {
    target: 'esnext',
    outDir: 'build',
    modulePreload: { polyfill: false },
    rolldownOptions: {
      // The website, and beside it the script that package.json names as `main`.
      input: ['index.html', 'src/package.ts'],
      output: { entryFileNames: ({ name }) => name === 'package' ? 'package.js' : 'assets/[name]-[hash].js' },
    },
  },
  experimental: {
    // In a package the build is a folder among others, so its files name each other from where they stand. The html answers
    // every address of the website, and names them from the top.
    renderBuiltUrl: (_file, { hostType }) => ({ relative: hostType !== 'html' }),
  },
  // The scan for dependencies stops at a worker, and one found late reloads the page.
  optimizeDeps: { entries: ['index.html', 'src/worker/index.ts'] },
  plugins: lazyPlugins(() => [
    {
      // `vp build --mode fake`: the app the browser tests drive, with a stand-in for FKN alone.
      name: 'pipe-fake-fkn',
      config: (_config, { mode }) => mode === 'fake' ? {
        resolve: { alias: [{ find: /^.*\/(fkn|sessions)\.ts$/, replacement: fileURLToPath(new URL('./tests/fakes/$1.ts', import.meta.url)) }] },
        build: { outDir: 'build-fake' },
      } : undefined,
    },
    {
      name: 'pipe-commit',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'pipe-commit', content: commit() }, injectTo: 'head' as const }],
    },
    {
      // FKN's hidden page loads beside the app and not after it. A test build has none.
      name: 'pipe-broker-frame',
      apply: (_config, { mode }) => mode !== 'fake',
      transformIndexHtml: () => [{ tag: 'script', children: brokerFrameScript, injectTo: 'body-prepend' as const }],
    },
    {
      // Each hashed file by its name: the website answers a missing path with its start page, and under a pattern a browser
      // would keep that page as the script for a year.
      name: 'pipe-headers',
      apply: 'build' as const,
      generateBundle(_options, bundle) {
        const source = Object.keys(bundle).filter(file => /-[\w-]{8}\.\w+$/.test(file))
          .map(file => `/${file}\n  Cache-Control: public, max-age=31536000, immutable\n`).join('')
        this.emitFile({ type: 'asset', fileName: '_headers', source })
      },
    },
  ]),
})
