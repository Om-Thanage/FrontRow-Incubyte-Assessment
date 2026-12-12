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
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.screenshot({
    path: "test-results/discover.png",
    animations: "disabled",
  });
  await button("Book tickets").first().click();
  await button("Seat B4").click();
  const preview = page.getByTestId("sightline");
  const first = await preview.textContent();
  await button("Seat B5").click();
  await expect(preview).not.toHaveText(first!);
  await expect(page.locator("canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 20000,
  });
  await page.screenshot({
    path: "test-results/seats.png",
    animations: "disabled",
  });
  await button("Open fullscreen").click();
  await button("See yourself").click();
  await expect(button("Seat view")).toBeVisible();
  await expect(page.locator("canvas")).toHaveAttribute("data-view", "avatar");
  await page.screenshot({
    path: "test-results/immersive.png",
    animations: "disabled",
  });
  await button("Exit fullscreen").click();
  await button("Sign in to book").click();
  await button("Create account").click();
  await page.getByLabel("Email").fill("fan@example.test");
  await page.getByLabel("Password").fill("ticket-test");
  await button("Create account").click();
  await button("Review & pay").click();
  await expect(page.getByText(/No money will be charged/)).toBeVisible();
  await page.screenshot({ path: "test-results/checkout.png" });
  await button("Pay ₹2,998").click();
  await expect(page.getByText("Booking confirmed")).toBeVisible();
  await button("View my bookings").click();
  await page.reload();
  await expect(page.getByText(/B4.*B5/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/bookings.png" });
  await button("Cancel booking").click();
  await button("Yes, cancel").click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByText(/Simulated refund of/)).toBeVisible();
  await button("Discover").click();
  await button("Show details").click();
  await expect(page.getByText("The Low Tides", { exact: true })).toBeVisible();
  await button("Write a review").click();
  await button("4 stars").click();
  await page
    .getByLabel("Review", { exact: true })
    .fill("Loved the acoustic opener on their last tour.");
  await button("Save review").click();
  await expect(button("Edit review")).toBeVisible();
  await page.screenshot({ path: "test-results/details.png", fullPage: true });
});

test("mobile category selection and empty state", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Comedy", exact: true }).click();
  await expect(page.getByText("After Hours")).toBeVisible();
  await page.getByPlaceholder(/Search/).fill("no such show");
  await expect(page.getByText("No events found")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Max price").fill("500");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Book tickets" }).first().click();
  await page.getByRole("button", { name: "Seat C5" }).click();
  await expect(page.getByTestId("sightline")).toContainText("C5");
  await page.getByRole("button", { name: "Find 5 together" }).click();
  await expect(page.locator(".seatRow button[aria-pressed=true]")).toHaveCount(
    5,
  );
  await expect(page.locator("canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 15000,
  });
  await page.screenshot({
    path: "test-results/mobile.png",
    animations: "disabled",
  });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
});

test("staff can create, resize, rename and remove an event", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("Sign in").click();
  await page.getByLabel("Email").fill("admin@example.test");
  await page.getByLabel("Password").fill("test-staff-only");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in" })
    .click();
  await button("Manage").click();
  await button("New event").click();
  for (const [field, value] of Object.entries({
    "Event name": "Matinee",
    "Event code": "DAY",
    Category: "Theatre",
    Venue: "Main Hall",
    "Performers or teams": "The Players",
    "About the show": "A new stage production",
    "Date and time": "2099-04-01T14:00",
    Price: "200",
    Capacity: "0",
  })) {
    await page.getByLabel(field).fill(value);
  }
  await button("Save").click();
  const item = page.getByRole("article").filter({ hasText: "Matinee" });
  await item.getByRole("button", { name: "Add seats" }).click();
  await page.getByLabel("Additional seats").fill("30");
  await button("Save").click();
  await expect(item).toContainText("30/30");
  await item.getByRole("button", { name: "Edit event" }).click();
  await page.getByLabel("Event name").fill("Afternoon show");
  await button("Save").click();
  const renamed = page
    .getByRole("article")
    .filter({ hasText: "Afternoon show" });
  await renamed.getByRole("button", { name: "Delete event" }).click();
  await button("Confirm delete").click();
  await expect(renamed).toHaveCount(0);
});
