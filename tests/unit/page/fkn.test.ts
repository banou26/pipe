import { expect, test, vi } from 'vite-plus/test'

const { card } = vi.hoisted(() => ({ card: vi.fn<() => void>() }))
vi.mock('@fkn/lib/cloud/fetch', () => ({ fetch: undefined }))
vi.mock('@fkn/lib/extension', () => {
  let onMissing: (() => void) | null = card
  return {
    fetch: undefined,
    isExtensionExposed: () => false,
    promptInstall: undefined,
    setMissingExtensionHandler: (handler: null) => { onMissing = handler },
    waitForExtensionExposure: async () => {
      onMissing?.()
      throw Error('The FKN WebExtension is not installed')
    },
  }
})

test('looking for the extension shows nobody a card, and finds none where there is none', async () => {
  // It looks as soon as it is loaded.
  const { hasExtension } = await import('../../../src/page/fkn.ts')
  expect(await hasExtension()).toBe(false)
  expect(card).not.toHaveBeenCalled()
})
