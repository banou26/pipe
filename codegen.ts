import type { CodegenConfig } from '@graphql-codegen/cli'

import { defineConfig } from '@eddeee888/gcg-typescript-resolver-files'

export default {
  // Only src: a dependency's tree can hold circular links, and a glob over them ends in ELOOP.
  schema: './src/**/*.gql',
  documents: ['src/**/*.ts', 'src/**/*.tsx'],
  ignoreNoDocuments: true,
  generates: {
    './src/generated/schema': defineConfig({ resolverGeneration: 'disabled', scalarsOverrides: { Date: { type: 'string' }, Url: { type: 'string' }, AppUrl: { type: 'string' } } }),
    './src/generated/': {
      preset: 'client',
      presetConfig: { gqlTagName: 'gql', fragmentMasking: false },
      config: { useTypeImports: true, enumsAsTypes: true, scalars: { Date: 'string', Url: 'string', AppUrl: 'string' } },
    },
  },
} satisfies CodegenConfig
