import { test, expect } from "@playwright/test";

test("a sold-out show offers a cancellation through My bookings, then permits face-value resale", async ({
  request,
  page,
}) => {
  test.setTimeout(90000);
  const admin = await (
    await request.post("/api/auth/login", {
      data: { email: "admin@example.test", password: "test-staff-only" },
    })
  ).json();
  const headers = { Authorization: "Bearer " + admin.token };
  const show = await (
    await request.post("/api/events", {
      headers,
      data: {
        name: "One More Song",
        code: "LAST",
        date: "2099-01-01T19:00:00+05:30",
        price: 870,
        category: "Music",
        venue: "Club",
        seats: 1,
      },
    })
  ).json();
  const base = "/api/events/" + show.id;
  const order = await (
    await request.post(base + "/book", { headers, data: { tickets: 1 } })
  ).json();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("Sign in").click();
  await button("Create account").click();
  await page.getByLabel("Email").fill("returns@example.test");
  await page.getByLabel("Password").fill("test-returns");
  await button("Create account").click();
  await button("View One More Song").click();
  await page.getByRole("button", { name: /Join waitlist/ }).click();
  await expect(page.getByRole("status")).toContainText("My bookings");
  await button("My bookings").click();
  await expect(button("Leave waitlist")).toBeVisible();
  const cancel = await request.post("/api/bookings/" + order.id + "/cancel", {
    headers,
    data: {},
  });
  expect(cancel.status()).toBe(200);
  await page
    .getByRole("button", { name: /Claim offer/ })
    .click({ timeout: 5000 });
  await button("Pay ₹870").click();
  await button("Resell at face value").click();
  await button("List tickets").click();
  await expect(button("Remove listing")).toBeVisible();
  const offers = await (
    await request.get(base + "/resale", { headers })
  ).json();
  expect(offers[0].total).toBe(870);
  const buy = await request.post("/api/bookings/" + offers[0].id + "/buy", {
    headers,
    data: { total: 870 },
  });
  expect(buy.status()).toBe(201);
  await expect(page.getByText("Resold at face value")).toBeVisible();
});
