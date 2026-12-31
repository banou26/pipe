import { defineConfig } from 'vite-plus'

import { alias } from './vite.config.ts'

process.env.LC_ALL = 'en_US.UTF-8'

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: '@emotion/react' } },
  resolve: {
    alias: {
      ...alias,
      // urql names no exports map: Node takes its CommonJS build, whose require('react') no alias reaches.
      urql: 'urql/dist/urql.es.js',
      'use-sync-external-store/shim/index.js': 'preact/compat',
    },
  },
  ssr: { resolve: { conditions: ['module', 'browser', 'development', 'import', 'default'] } },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Loaded by Node, Yoga brings a second graphql, and a schema of one is refused by the other.
    server: { deps: { inline: ['@fkn/lib', /graphql-yoga/, /@envelop\//, /@graphql-tools\//, /@whatwg-node\//, /@emotion\//, /wouter/, /use-sync-external-store/] } },
  },
})
