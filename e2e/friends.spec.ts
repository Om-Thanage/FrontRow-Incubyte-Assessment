import { test, expect, type Page } from "@playwright/test";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function join(page: Page, email: string) {
  await button(page, "Create account").click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("join-the-gig");
  await button(page, "Create account").click();
  await expect(button(page, "Sign out")).toBeVisible();
}
test("two browsers split a group, release unpaid tickets and transfer a paid share", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  const friend = await browser.newPage();
  try {
    await page.goto("/");
    await button(page, "Sign in").click();
    await join(page, "host@example.test");
    await button(page, "View Blue Note Sessions").click();
    await expect(page.getByText("Sample review")).toHaveCount(2);
    await button(page, "Book tickets").click();
    await page.getByText("Find seats by budget", { exact: false }).click();
    await button(page, "Recommend").click();
    await expect(
      page.locator(".seatRow button[aria-pressed=true]"),
    ).toHaveCount(2);
    await button(page, "Find 3 together").click();
    await button(page, "Review & pay").click();
    await button(page, "Split with friends").click();
    await expect(page.getByText("0 of 3 paid")).toBeVisible();
    await friend.goto(page.url());
    await button(friend, "Join group").click();
    await join(friend, "friend@example.test");
    await button(friend, "Pay ₹799").first().click();
    await expect(page.getByText("1 of 3 paid")).toBeVisible();
    await button(page, "Pay ₹799").first().click();
    await expect(page.getByText("2 of 3 paid")).toBeVisible();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      const release = button(page, "Release unpaid tickets");
      const confirm = page.getByRole("status");
      await expect(confirm).toContainText("Ticket confirmed");
      const rect = await release.boundingBox();
      expect(
        (await confirm.boundingBox())!.y - rect!.y - rect!.height,
      ).toBeCloseTo(16, 0);
      await expect(release).toHaveCSS("font-size", "14px");
      await expect(confirm).toHaveCSS("font-size", "14px");
      expect(await page.evaluate(() => document.body.scrollWidth)).toEqual(
        width,
      );
      await page.screenshot({
        path:
          width === 390
            ? "test-results/group-mobile.png"
            : "test-results/group.png",
        fullPage: true,
      });
    }
    await button(page, "Release unpaid tickets").click();
    await expect(friend.getByText("Released", { exact: true })).toBeVisible();
    await button(friend, "My bookings").click();
    await button(friend, "Transfer").click();
    await friend.getByLabel("Recipient email").fill("host@example.test");
    await button(friend, "Confirm transfer").click();
    await expect(
      friend.getByText("Transferred", { exact: true }),
    ).toBeVisible();
    await button(page, "My bookings").click();
    await expect(page.locator(".entry.pass")).toHaveCount(2);
  } finally {
    await friend.close();
  }
});

test("organizer admits a waiting customer, sees occupancy and refunds accessible tickets", async ({
  page,
  request,
}) => {
  test.setTimeout(90000);
  const session = await (
    await request.post("/api/auth/login", {
      data: { email: "admin@example.test", password: "test-staff-only" },
    })
  ).json();
  const headers = { Authorization: "Bearer " + session.token };
  const event = await (
    await request.post("/api/events", {
      headers,
      data: {
        name: "Studio Nights",
        code: "WHEEL",
        venue: "The Studio",
        category: "Music",
        date: "2099-01-01T18:30:00+05:30",
        seats: 12,
        price: 500,
        accessRows: 1,
        waitingRoom: true,
        batchSize: 5,
      },
    })
  ).json();
  await page.goto("/");
  await button(page, "Sign in").click();
  await page.getByLabel("Email").fill("admin@example.test");
  await page.getByLabel("Password").fill("test-staff-only");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in" })
    .click();
  await button(page, "View Studio Nights").click();
  await button(page, "Join waiting room").click();
  await expect(page.getByText(/1 waiting/)).toBeVisible();
  await request.post("/api/events/" + event.id + "/draw", {
    headers,
    data: {},
  });
  await button(page, "Book tickets").click();
  await expect(button(page, "Wheelchair space A1")).toBeDisabled();
  await page.getByLabel("Accessible seating").check();
  await button(page, "Wheelchair space A1").click();
  await button(page, "Companion seat A2").click();
  await button(page, "Review & pay").click();
  await button(page, "Pay ₹1,000").click();
  await button(page, "View my bookings").click();
  await button(page, "Manage").click();
  const row = page.getByRole("article").filter({ hasText: "Studio Nights" });
  await row.getByRole("button", { name: "Sales & access" }).click();
  await expect(page.getByText("2 sold · 17% occupancy")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("₹1,000");
  await page.screenshot({ path: "test-results/report.png" });
  await button(page, "Cancel show & refund").click();
  await button(page, "Confirm show cancellation").click();
  await expect(row).toHaveCount(0);
  await button(page, "My bookings").click();
  await expect(page.getByText("Event cancelled")).toBeVisible();
});
