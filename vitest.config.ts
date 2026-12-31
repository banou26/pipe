import { defineConfig } from 'vite-plus'

process.env.LC_ALL = 'en_US.UTF-8'

export default defineConfig({
  ssr: { resolve: { conditions: ['module', 'browser', 'development', 'import', 'default'] } },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Loaded by Node, Yoga brings a second graphql, and a schema of one is refused by the other.
    server: { deps: { inline: [/graphql-yoga/, /@envelop\//, /@graphql-tools\//, /@whatwg-node\//] } },
  },
})
