// What goes through FKN's relay, by way of the real library: from the worker over the page to FKN, and back.
import { expect, test } from '@playwright/test'

import { openFkn } from './fkn.ts'
import { REAL } from './ports.ts'

test.use({ baseURL: REAL })

test('a store that says "not now" is asked again under an address of its own, and its games come', async ({ page, context }) => {
  await openFkn(context)
  // The relay repeats an error for a minute to whoever asks the same.
  await context.route('https://fkn.app/relay', route =>
    new URL(route.request().postDataJSON().url).searchParams.has('_') ? route.fallback() : route.fulfill({ status: 503, body: '' }))
  await page.goto('/browse?store=gog')
  await expect(page.locator('.grid').getByRole('link', { name: 'Harbor' })).toBeVisible()
})
