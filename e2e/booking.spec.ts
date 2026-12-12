import { test, expect } from "@playwright/test";

test("browse, preview a pair, register, confirm, reload and cancel", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(
    page.getByRole("heading", { name: "Echo Valley" }).first(),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/discover.png" });
  await button("Book tickets").first().click();
  await button("Seat B4").click();
  const preview = page.getByTestId("sightline");
  const first = await preview.textContent();
  await button("Seat B5").click();
  await expect(preview).not.toHaveText(first!);
  await page.screenshot({ path: "test-results/seats.png" });
  await button("Sign in to book").click();
  await button("Create account").click();
  await page.getByLabel("Email").fill("fan@example.test");
  await page.getByLabel("Password").fill("ticket-test");
  await button("Create account").click();
  await button("Confirm booking").click();
  await expect(page.getByText("Booking confirmed")).toBeVisible();
  await button("View my bookings").click();
  await page.reload();
  await expect(page.getByText(/B4.*B5/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/bookings.png" });
  await button("Cancel booking").click();
  await button("Yes, cancel").click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("mobile category selection and empty state", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Comedy", exact: true }).click();
  await expect(page.getByText("After Hours")).toBeVisible();
  await page.getByPlaceholder(/Search/).fill("no such show");
  await expect(page.getByText("No events found")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Book tickets" }).first().click();
  await page.getByRole("button", { name: "Seat C5" }).click();
  await expect(page.getByTestId("sightline")).toContainText("C5");
  await page.screenshot({ path: "test-results/mobile.png" });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
});
