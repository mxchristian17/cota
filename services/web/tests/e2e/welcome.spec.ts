import { expect, test, type Page } from '@playwright/test'

const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

test.describe('Welcome screen (PRD105)', () => {
  test('stays out of the way in automated sessions unless ?welcome=1 asks for it', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
    await page.waitForTimeout(600)
    await expect(page.getByTestId('welcome')).toHaveCount(0)
  })

  test('"Go to the command line" closes it and focuses the command line; WELCOME opens it again', async ({ page }) => {
    await page.goto('/?welcome=1')
    const welcome = page.getByTestId('welcome')
    await expect(welcome).toBeVisible()
    await expect(page.getByRole('dialog', { name: /Welcome to/ })).toBeVisible()
    await page.getByTestId('welcome-start').click()
    await expect(welcome).toHaveCount(0)
    const input = page.getByTestId('command-input')
    await expect(input).toBeFocused()
    expect(await page.evaluate(() => localStorage.getItem('welcome.seen.v1'))).toBe('1')
    await input.fill('WELCOME')
    await input.press('Enter')
    await expect(welcome).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(welcome).toHaveCount(0)
  })

  test('"Choose a file…" opens the file picker', async ({ page }) => {
    await page.goto('/?welcome=1')
    const chooser = page.waitForEvent('filechooser')
    await page.getByTestId('welcome-open-file').click()
    await chooser
    await expect(page.getByTestId('welcome')).toHaveCount(0)
  })

  test('an example card opens the example drawing (when the build has examples)', async ({ page }) => {
    await page.goto('/?welcome=1')
    await expect(page.getByTestId('welcome')).toBeVisible()
    const card = page.locator('[data-testid^="welcome-example-"]').filter({ hasText: 'Disc brake' })
    test.skip((await card.count()) === 0, 'this build has no examples/ folder')
    await card.click()
    await expect(page.getByTestId('welcome')).toHaveCount(0)
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length'), { timeout: 20_000 }).toBeGreaterThan(0)
    expect(await st<string>(page, 'return s.docName')).toBe('freno-disco')
  })
})
