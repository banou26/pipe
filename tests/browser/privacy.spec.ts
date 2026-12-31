import { expect, test } from '@playwright/test'

import { HOSTS } from '../../src/page/hosts.ts'
import { openStores } from './stores.ts'

test('the privacy page names every site that the browser reaches, also from inside a film, a game or a download', async ({ page }) => {
  await openStores(page)
  await page.goto('/privacy')
  for (const [owner, { own, inside = [] }] of Object.entries(HOSTS)) {
    await expect(page.getByRole('listitem').filter({ has: page.getByText(owner, { exact: true }) })).toContainText([...own, ...inside].join(', '))
  }
})
