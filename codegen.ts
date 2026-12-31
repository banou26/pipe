import type { CodegenConfig } from '@graphql-codegen/cli'

import { defineConfig } from '@eddeee888/gcg-typescript-resolver-files'

export default {
  // Only src: a dependency's tree can hold circular links, and a glob over them ends in ELOOP.
  schema: './src/**/*.gql',
  documents: ['src/**/*.ts', 'src/**/*.tsx'],
  generates: {
    './src/generated/schema': defineConfig({ resolverGeneration: 'disabled', typesPluginsConfig: { defaultScalarType: 'string' } }),
    './src/generated/': {
      preset: 'client',
      presetConfig: { gqlTagName: 'gql', fragmentMasking: false },
      config: { useTypeImports: true, enumsAsTypes: true, defaultScalarType: 'string' },
    },
  },
} satisfies CodegenConfig
