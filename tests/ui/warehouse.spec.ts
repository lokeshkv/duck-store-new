import { test as base, expect } from '@playwright/test'
import { listen } from '../helpers/listen.ts'

const test = base.extend<{ warehouseURL: string }>({
  warehouseURL: async ({}, use) => {
    const server = await listen()
    try {
      await use(server.origin)
    } finally {
      await server.close()
    }
  },
})

for (const width of [1280, 390]) {
  test(`restock, search, edit and confirm deletion at ${width}px`, async ({ page, warehouseURL }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.goto(warehouseURL)
    await expect(page.getByText('Your warehouse is empty')).toBeVisible()
    const dialog = page.getByRole('dialog')
    const rows = page.locator('tbody tr')
    const add = async (units: number) => {
      await page.getByRole('button', { name: 'Add duck', exact: true }).click()
      await dialog.getByRole('radio', { name: 'Green' }).check()
      await dialog.getByRole('radio', { name: 'Large', exact: true }).check()
      await dialog.getByLabel('Price (USD)').fill('10.50')
      await dialog.getByLabel('Quantity').fill(String(units))
      if (units === 7) await expect(dialog.getByText(/existing 3/)).toBeVisible()
      await dialog.getByRole('button', { name: 'Add duck' }).click()
      await expect(dialog).toHaveCount(0)
    }
    await add(3)
    await expect(page.getByText('1 variant · 3 units in stock')).toBeVisible()
    await add(7)
    await expect(rows).toHaveCount(1)
    await expect(page.getByText('1 variant · 10 units in stock')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.getByLabel('All colors').selectOption('Red')
    await expect(page.getByText('No matching ducks')).toBeVisible()
    await page.getByLabel('All colors').selectOption('Green')
    await page.getByRole('searchbox').fill('large')
    await expect(rows).toHaveCount(1)
    await page.getByRole('button', { name: /Edit #/ }).click()
    await expect(dialog.getByRole('radio')).toHaveCount(0)
    await dialog.getByLabel('Price (USD)').fill('12.95')
    await dialog.getByLabel('Quantity').fill('13')
    await dialog.getByRole('button', { name: 'Save changes' }).click()
    await expect(rows.first()).toContainText('$12.95')
    await page.reload()
    await expect(page.getByText('1 variant · 13 units in stock')).toBeVisible()
    await page.getByRole('button', { name: /Delete #/ }).click()
    await dialog.getByText('Cancel').click()
    await expect(rows).toHaveCount(1)
    await page.getByRole('button', { name: /Delete #/ }).click()
    await dialog.getByRole('button', { name: 'Delete duck' }).click()
    await expect(page.getByText('Your warehouse is empty')).toBeVisible()
  })
}

test('a stale warehouse form warns the editor and preserves the new delivery', async ({
  page,
  request,
  warehouseURL,
}) => {
  const url = warehouseURL + '/api/ducks'
  const data = { color: 'Red', size: 'Medium', price: 12, quantity: 5 }
  expect((await request.post(url, { data })).status()).toBe(201)
  await page.goto(warehouseURL)
  await page.getByRole('button', { name: /Edit #/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Quantity').fill('1')
  expect((await request.post(url, { data })).status()).toBe(200)
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog.getByText(/Stock changed since/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText('1 variant · 10 units in stock')).toBeVisible()
})
