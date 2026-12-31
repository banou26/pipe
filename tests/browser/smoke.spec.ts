import { expect, test } from '@playwright/test'

test('the page asks the worker and shows its answer', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('itch.io')).toBeVisible()
})
