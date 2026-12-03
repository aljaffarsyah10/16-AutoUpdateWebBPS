import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@bpssitaro.go.id";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "BpsSitaro2026!";

test.describe("BPS Sitaro Content Sync E2E", () => {
  test("validates login form and rejects invalid credentials", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("Masuk ke sistem")).toBeVisible();

    await page.getByRole("button", { name: /masuk/i }).click();
    await expect(page.locator("p.text-status-danger").first()).toBeVisible();

    await page.getByLabel("Email").fill("salah@bpssitaro.go.id");
    await page.getByLabel("Kata sandi").fill("wrong-password-123");
    await page.getByRole("button", { name: /masuk/i }).click();

    await expect(page.getByRole("alert")).toBeVisible();
  });

  test("logs in with seeded admin and navigates across all main pages", async ({ page }) => {
    await page.goto("/login");

    await page.getByLabel("Email").fill(ADMIN_EMAIL);
    await page.getByLabel("Kata sandi").fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: /masuk/i }).click();

    await page.waitForURL("**/dashboard");
    await expect(page).toHaveURL(/\/dashboard/);

    const routes: Array<{ href: string; pattern: RegExp }> = [
      { href: "/instagram", pattern: /\/instagram/ },
      { href: "/upload-queue", pattern: /\/upload-queue/ },
      { href: "/logs", pattern: /\/logs/ },
      { href: "/settings", pattern: /\/settings/ },
      { href: "/dashboard", pattern: /\/dashboard/ },
    ];

    for (const route of routes) {
      await page.locator(`nav[aria-label="Navigasi utama"] a[href="${route.href}"]`).click();
      await page.waitForURL(route.pattern);
      await expect(page).toHaveURL(route.pattern);
      await expect(page.locator("main")).toBeVisible();
    }
  });
});
