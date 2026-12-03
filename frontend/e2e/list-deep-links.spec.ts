import { test, expect, type Page } from '@playwright/test'

/**
 * Suche, Filter, Seite und Sortierung der Listen stehen in der Adresse
 * (lib/useUrlParam.ts): ein geteilter Link oeffnet dieselbe Ansicht,
 * Zurueck/Vor stellt sie wieder her. Braucht `setup_test_data`.
 */

async function login(page: Page) {
  await page.goto('/login/local')
  await page.fill('input[type="email"]', 'admin@test.local')
  await page.fill('input[type="password"]', 'admin123')
  await page.click('button[type="submit"]')
  await expect(page).toHaveURL('/')
}

/** Name des ersten Vertrags (beliebiger Status) aus der API. */
async function firstContractName(page: Page): Promise<string> {
  const token = await page.evaluate(() => localStorage.getItem('auth_token'))
  const res = await page.request.post('/graphql', {
    data: { query: '{ contracts(status: "", page: 1, pageSize: 1) { items { name } } }' },
    headers: { Authorization: `Bearer ${token}` },
  })
  const name: string | undefined = (await res.json()).data?.contracts?.items?.[0]?.name
  test.skip(!name, 'keine Vertraege in den Testdaten')
  return name!
}

const contractSearch = (page: Page) => page.locator('form input[type="text"]').first()
const params = (page: Page) => new URL(page.url()).searchParams

test.describe('Listen als Link', () => {
  test.beforeEach(async ({ page }) => {
    await login(page)
  })

  test('Vertraege: ?q= und ?status= aus dem Link werden angewendet', async ({ page }) => {
    const name = await firstContractName(page)
    await page.goto(`/contracts?q=${encodeURIComponent(name)}&status=all`)
    await expect(contractSearch(page)).toHaveValue(name)
    await expect(page.locator('select').first()).toHaveValue('')
    await expect(page.getByTestId('contracts-table-body').getByRole('link', { name })).toBeVisible()
  })

  test('Vertraege: Suche und Statuswechsel landen in der Adresse, Zurueck stellt sie wieder her', async ({ page }) => {
    const name = await firstContractName(page)
    await page.goto('/contracts')
    await contractSearch(page).fill(name)
    await contractSearch(page).press('Enter')
    await expect.poll(() => params(page).get('q')).toBe(name)

    await page.locator('select').first().selectOption('draft')
    await expect.poll(() => params(page).get('status')).toBe('draft')
    expect(params(page).get('q')).toBe(name)
    expect(params(page).get('page')).toBeNull()

    await page.goBack()
    await expect.poll(() => params(page).get('status')).toBeNull()
    await expect(page.locator('select').first()).toHaveValue('active')
    await expect(contractSearch(page)).toHaveValue(name)
  })

  test('Vertraege: manipulierte Parameter fallen auf den Standard zurueck', async ({ page }) => {
    await page.goto('/contracts?status=%3Cscript%3Ealert(1)%3C%2Fscript%3E&page=-3&sort=password')
    await expect(page.locator('select').first()).toHaveValue('active')
    await expect(page.getByText('<script>')).toHaveCount(0)
  })

  test('Kunden: ?q= fuellt das Suchfeld', async ({ page }) => {
    await page.goto('/customers?q=Test')
    await expect(page.locator('form input[type="text"]').first()).toHaveValue('Test')
  })

  test('Rechnungen: Tippen schreibt die Suche entprellt in die Adresse, ohne Verlaufseintrag je Zeichen', async ({ page }) => {
    await page.goto('/contracts')
    await page.goto('/invoices')
    const input = page.getByPlaceholder(/Rechnungsnummer|invoice number/i).first()
    await input.pressSequentially('RE-2026', { delay: 30 })
    await expect.poll(() => params(page).get('q')).toBe('RE-2026')
    // Ein Schritt zurueck fuehrt zur vorigen Seite, nicht zu "RE-202"
    await page.goBack()
    await expect(page).toHaveURL(/\/contracts/)
  })
})
