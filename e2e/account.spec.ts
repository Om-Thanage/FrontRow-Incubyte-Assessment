import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { TOTP } from "otpauth";
test("account security, verified email, revocation, authenticator, recovery and password reset", async ({
  page,
  request,
}) => {
  test.setTimeout(80000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const input = (label: string) => page.getByLabel(label, { exact: true });
  const submit = (name: string) =>
    page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
  const inbox = () =>
    readFileSync("test-results/inbox.txt", "utf8").match(/\b\d{8}\b/)![0];
  const user = {
    email: "account@example.test",
    password: "initial-secure-test",
  };
  await page.goto("/#account");
  await submit("Create account");
  await input("Email").fill(user.email);
  await input("Password").fill(user.password);
  await submit("Create account");
  await expect(page.getByText("This session")).toBeVisible();
  const other = await request.post("/api/auth/login", { data: user });
  const token = (await other.json()).token;
  await page.reload();
  await button("Sign out all others").click();
  await expect(page.getByText("Other sessions signed out.")).toBeVisible();
  expect(
    (
      await request.get("/api/account", {
        headers: { Authorization: "Bearer " + token },
      })
    ).status(),
  ).toBe(401);
  await page.getByRole("button", { name: /Change email/ }).click();
  const email = "updated@example.test";
  await input("New email").fill(email);
  await input("Current password").fill(user.password);
  await submit("Send verification code");
  await expect(input("Email verification code")).toBeVisible();
  await input("Email verification code").fill(inbox());
  await submit("Verify email");
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Change password/ }).click();
  const password = "changed-test-password";
  await input("Current password").fill(user.password);
  await input("New password").fill(password);
  await input("Confirm new password").fill(password);
  await submit("Save new password");
  await expect(page.getByText(/Password updated/)).toBeVisible();
  await page.getByRole("button", { name: /Set up/ }).click();
  await input("Current password").fill(password);
  await submit("Get setup key");
  const secret = await page.locator(".setupKey").innerText();
  await input("Authenticator code").fill(new TOTP({ secret }).generate());
  await submit("Enable two-factor");
  const codes = page.locator(".backupCodes code");
  await expect(codes).toHaveCount(8);
  const backup = await codes.first().innerText();
  await submit("I’ve saved my codes");
  await expect(page.getByText(/8 recovery codes left/)).toBeVisible();
  await page.screenshot({ path: "test-results/account.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "test-results/account-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await button("Sign out").click();
  await button("Sign in").click();
  await submit("Forgot password?");
  await input("Email").fill(email);
  await submit("Send reset code");
  await expect(input("Email verification code")).toBeVisible();
  await input("Email verification code").fill(inbox());
  await input("New password").fill("reset-4567");
  await input("Confirm new password").fill("reset-4567");
  await submit("Reset password");
  await input("Password").fill("reset-4567");
  await submit("Sign in");
  await input("Authenticator or recovery code").fill(backup);
  await submit("Verify and sign in");
  await button("Account settings").click();
  await expect(page.getByText(/7 recovery codes left/)).toBeVisible();
});
