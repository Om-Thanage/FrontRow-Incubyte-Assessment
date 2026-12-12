import { test, expect } from "@playwright/test";

test("create standing-only admission, reserve a group and cancel by zone", async ({
  page,
}) => {
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  await button("Sign in").click();
  await page.getByLabel("Email").fill("admin@example.test");
  await page.getByLabel("Password").fill("test-staff-only");
  await dialog.getByRole("button", { name: "Sign in" }).click();
  await button("Manage").click();
  await button("New event").click();
  await dialog
    .getByRole("combobox", { name: "Admission" })
    .selectOption("standing");
  for (const [label, value] of Object.entries({
    "Event name": "Open Air",
    "Event code": "OPENAIR",
    Category: "Music",
    Venue: "Open Grounds, Pune",
    "Date and time": "2099-10-12T20:00",
    "Zone name": "Festival floor",
    Passes: "25",
    "Pass price": "500",
  }))
    await dialog.getByLabel(label).fill(value);
  await button("Add standing zone").click();
  await dialog.getByLabel("Zone name").last().fill("Rear lawn");
  await dialog.getByLabel("Passes").last().fill("150");
  await dialog.getByLabel("Pass price").last().fill("350");
  await button("Save").click();
  const entry = page.getByRole("article").filter({ hasText: "Open Air" });
  await expect(entry).toContainText("175/175");
  await button("Discover").click();
  await button("View Open Air").click();
  await button("Book tickets").click();
  await expect(button("Seat A1")).toHaveCount(0);
  await button("Choose Rear lawn").click();
  await button("Add pass").click();
  await button("Add pass").click();
  await button("Review & pay").click();
  await expect(dialog).toContainText("3 × Rear lawn · Standing");
  await button("Pay ₹1,050").click();
  await button("View my bookings").click();
  await expect(entry).toContainText("3 × Rear lawn · Standing");
  await entry.getByRole("button", { name: "Cancel booking" }).click();
  await button("Yes, cancel").click();
  await expect(entry).toContainText("Cancelled");
});

test("mixed shows offer a separate floor plan and seated map on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("View Nora Live").click();
  await button("Book tickets").click();
  await expect(button("Seat A1")).toBeVisible();
  await button("Standing zones").click();
  await button("Choose Gold circle").click();
  await button("Add pass").click();
  await expect(page.getByRole("dialog")).toContainText("₹3,198");
  expect(
    await page
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page.screenshot({ path: "test-results/standing.png" });
  await button("Numbered seats").click();
  await expect(button("Seat A1")).toBeVisible();
});
