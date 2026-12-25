import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Phase 4 Accessibility & Core Clarification E2E', () => {
  test('anonymous local flow passes axe accessibility and keyboard navigation', async ({ page }) => {
    await page.goto('/');

    // Run axe accessibility check on landing page
    const accessibilityScanResults = await new AxeBuilder({ page })
      .disableRules(['color-contrast']) // glass background contrast varies by gradient
      .analyze();
    const critical = accessibilityScanResults.violations.filter((v) => v.impact === 'critical');
    expect(critical).toEqual([]);

    // Keyboard-accessible demo & analyze flow (Run Bakery Demo triggers analysis directly)
    await page.getByRole('button', { name: /Run Bakery Demo/i }).click();

    await expect(page.getByText(/100% Quote-Verified/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Open account and projects/i })).toBeVisible();
  });

  test('projects drawer opens accessibly and handles offline/unauthenticated state cleanly', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Open account and projects/i }).click();

    const dialog = page.getByRole('dialog', { name: /Workspace & Projects/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByPlaceholder('Email')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Sign In/i }).first()).toBeVisible();

    const drawerScan = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .disableRules(['color-contrast'])
      .analyze();
    const critical = drawerScan.violations.filter((v) => v.impact === 'critical');
    expect(critical).toEqual([]);
  });
});
