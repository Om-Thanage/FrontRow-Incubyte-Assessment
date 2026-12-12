import { test } from "node:test";
import assert from "node:assert/strict";
import { together } from "../web/layout.ts";

test("group suggestions stay within a bank and prefer the selected row", () => {
  assert.deepEqual(together(24, new Set([5]), 4, 5), [6, 7, 8, 9]);
  assert.deepEqual(together(24, new Set([6]), 5, 5), [16, 17, 18, 19, 20]);
  assert.deepEqual(together(12, new Set([6]), 5, 5), []);
  assert.deepEqual(together(16, new Set([4, 8]), 4, 12), []);
  assert.deepEqual(together(24, new Set([2, 5, 9]), 3, 10), [10, 11, 12]);
});
