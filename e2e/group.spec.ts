import { test, expect } from "@playwright/test";

test("recover from a rival buyer, then release all five seats on a payment issue", async ({
  page,
  request,
}) => {
  const register = async (email: string) => {
    const reply = await request.post("/api/auth/register", {
      data: { email, password: "five-tickets" },
    });
    expect(reply.ok()).toBe(true);
    return reply.json();
  };
  const rival = await register("rival@example.test");
  await page.goto("/");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Sign in").click();
  await button("Create account").click();
  await page.getByLabel("Email").fill("group@example.test");
  await page.getByLabel("Password").fill("five-tickets");
  await button("Create account").click();
  await expect(button("Sign out")).toBeVisible();
  const previews = await (await request.get("/api/preview")).json();
  const show = previews.find((s: { code: string }) => s.code === "T20");
  await button("View Mumbai vs Bengaluru").click();
  await button("Book tickets").click();
  await button("Find 5 together").click();
  await expect(button("Seat A6")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 15000,
  });
  await page.screenshot({ path: "test-results/cricket.png" });
  const purchase = await request.post("/api/events/" + show.id + "/book", {
    headers: { Authorization: "Bearer " + rival.token },
    data: { tickets: 1, seats: [6] },
  });
  expect(purchase.status()).toBe(201);
  await button("Review & pay").click();
  await button("Find another group of 5").click();
  await expect(button("Seat B6")).toHaveAttribute("aria-pressed", "true");
  await button("Review & pay").click();
  await page.getByLabel("Simulate a payment issue").check();
  await button("Pay ₹6,495").click();
  await expect(page.getByText("Refund scheduled")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("3–4 business days");
  await button("Return to seats").click();
  await expect(button("Seat B6")).toBeEnabled();
  const after = (await (await request.get("/api/preview")).json()).find(
    (s: { code: string }) => s.code === "T20",
  );
  expect(after.taken).toEqual([6]);
});
