import { test } from "node:test";
import assert from "node:assert/strict";
import { together, recommend } from "../web/layout.ts";

test("recommendations respect the total budget, viewing angle, aisles and blocked seats", () => {
  const pick = (budget: number, angle: number, blocked: number[] = []) =>
    recommend(24, new Set(blocked), 2, 500, budget, angle, false);
  assert.deepEqual(pick(999, 20), []);
  assert.deepEqual(pick(1000, 1), []);
  assert.deepEqual(pick(1000, 3), [6, 7]);
  assert.deepEqual(pick(1000, 3, [6]), [18, 19]);
  assert.deepEqual(
    recommend(
      12,
      new Set([1, 2, 5, 6, 7, 8, 9, 10, 11, 12]),
      2,
      0,
      0,
      35,
      false,
    ),
    [],
  );
});

test("group suggestions stay within a bank and prefer the selected row", () => {
  assert.deepEqual(together(24, new Set([5]), 4, 5), [6, 7, 8, 9]);
  assert.deepEqual(together(24, new Set([6]), 5, 5), [16, 17, 18, 19, 20]);
  assert.deepEqual(together(12, new Set([6]), 5, 5), []);
  assert.deepEqual(together(16, new Set([4, 8]), 4, 12), []);
  assert.deepEqual(together(24, new Set([2, 5, 9]), 3, 10), [10, 11, 12]);
});
