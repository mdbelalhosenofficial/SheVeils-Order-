import { expect, test } from '@playwright/test';

test.describe('Public smoke & auth guard flows', () => {
  test('renders login screen cleanly with zero uncaught errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('switches language (BN / EN) and theme cleanly on login screen', async ({ page }) => {
    await page.goto('/');

    const langBtn = page.locator(
      'button[aria-label="Switch language to Bangla"], button[aria-label="Switch language to English"]',
    );
    await expect(langBtn).toBeVisible();
    const beforeLabel = (await langBtn.textContent())?.trim();
    await langBtn.click();
    const afterLabel = (await langBtn.textContent())?.trim();
    expect(afterLabel).not.toBe(beforeLabel);

    const themeBtn = page.locator('button[aria-label="Toggle Theme"]');
    await expect(themeBtn).toBeVisible();
    const beforeDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    await themeBtn.click();
    const afterDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    expect(afterDark).not.toBe(beforeDark);
  });

  test('redirects unauthenticated visitors away from protected routes', async ({ page }) => {
    for (const route of ['/orders', '/new', '/customers', '/settings']) {
      await page.goto(route);
      await expect(page.locator('input[type="email"]')).toBeVisible();
    }
  });
});

test.describe('Authenticated end-to-end journey', () => {
  const email = process.env.E2E_EMAIL || '';
  const password = process.env.E2E_PASSWORD || '';

  test('login → orders search → new order form → Customer CRM → settings', async ({
    page,
  }) => {
    test.skip(!email || !password, 'Set E2E_EMAIL and E2E_PASSWORD to run authenticated E2E.');

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Login
    await page.goto('/');
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toBeHidden({ timeout: 20_000 });

    // 2. Orders page & search bar (Bengali digit query)
    await page.goto('/orders');
    const orderSearch = page.locator('input[type="search"]').first();
    await expect(orderSearch).toBeVisible({ timeout: 15_000 });
    await orderSearch.fill('০১৭');
    await page.waitForTimeout(300);
    await orderSearch.fill('');

    // 3. New Order page form renders cleanly
    await page.goto('/new');
    await expect(page.locator('form').first()).toBeVisible({ timeout: 15_000 });

    // 4. Customer CRM cards & segment filters
    await page.goto('/customers');
    await expect(page.locator('input[type="search"]').first()).toBeVisible({ timeout: 15_000 });
    const vipFilter = page.getByRole('button', { name: /VIP/i }).first();
    await expect(vipFilter).toBeVisible();
    await vipFilter.click();

    // 5. Settings & Crash Monitor section
    await page.goto('/settings');
    await expect(page.locator('body')).toContainText(/Settings|সেটিংস/i, { timeout: 15_000 });

    expect(pageErrors).toEqual([]);
  });
});
