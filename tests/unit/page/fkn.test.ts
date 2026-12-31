import { beforeEach, expect, test, vi } from 'vite-plus/test'

const { card, extension } = vi.hoisted(() => ({ card: vi.fn<() => void>(), extension: { isHere: false, isComing: false } }))
vi.mock('@fkn/lib/cloud/fetch', () => ({ fetch: undefined }))
vi.mock('@fkn/lib/extension', () => {
  let onMissing: (() => void) | null = card
  return {
    fetch: async () => new Response('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }),
    isExtensionExposed: () => extension.isHere,
    promptInstall: undefined,
    setMissingExtensionHandler: (handler: null) => { onMissing = handler },
    waitForExtensionExposure: async () => {
      await new Promise(resolve => { setTimeout(resolve, 20) })
      extension.isHere = extension.isComing
      if (extension.isHere) return
      onMissing?.()
      throw Error('The FKN WebExtension is not installed')
    },
  }
})

/** It looks for the extension as soon as it is loaded. */
const load = (isComing: boolean) => {
  Object.assign(extension, { isHere: false, isComing })
  return import('../../../src/page/fkn.ts')
}
beforeEach(() => { vi.resetModules() })

test('looking for the extension shows nobody a card, and finds none where there is none', async () => {
  const { hasExtension } = await load(false)
  expect(await hasExtension()).toBe(false)
  expect(card).not.toHaveBeenCalled()
})

test('an extension that comes after Pipe is waited for, and a site that wants to look at somebody is a refusal', async () => {
  const { ownFetch } = await load(true)
  await expect(ownFetch('https://store.test/')).rejects.toMatchObject({ name: 'NeedsVisit' })
})
