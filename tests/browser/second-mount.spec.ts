import { expect, test } from '@playwright/test'

import { openStores } from './stores.ts'

test('a part of the page that asks what another part asks already has the answer, though no new one comes', async ({ page }) => {
  await openStores(page, { library: [1, 100] })
  await page.route(/\/account\?.*getFilteredProducts/, async route => {
    await new Promise(resolve => { setTimeout(resolve, 1_500) })
    await route.fulfill({ status: 500, json: {} })
  })
  await page.goto('/library')
  const other = page.getByRole('button', { name: 'Connect itch.io' })
  await page.getByRole('button', { name: 'Connect GOG' }).click()
  // While the library is read the buttons are away, and the line of GOG asks for the accounts alone.
  await expect(other).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: 'GOG' }).getByRole('button', { name: 'Retry' })).toBeVisible()
  // Now they are back, and ask for them too.
  await expect(other).toBeVisible()
  // Nobody knows whether the library is empty.
  await expect(page.getByText('No games')).toHaveCount(0)
})
