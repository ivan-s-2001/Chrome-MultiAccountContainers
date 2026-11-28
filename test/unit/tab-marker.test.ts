import assert from "node:assert/strict";
import { test } from "node:test";
import { TAB_COLORS, safeIconSource } from "../../src/shared/tab-marker.ts";

test("nine distinct colours", () => {
  assert.equal(new Set(Object.values(TAB_COLORS)).size, 9);
});
test("icon sources stay in the site or are embedded image data", () => {
  const page = "https://example.org/test";
  assert.equal(safeIconSource("/favicon.ico", page), "https://example.org/favicon.ico");
  assert.equal(safeIconSource("https://other.org/icon.png", page), null);
  assert.equal(safeIconSource("https://u:p@example.org/icon.png", page), null);
  assert.equal(safeIconSource("javascript:alert(1)", page), null);
  assert.equal(safeIconSource("data:image/png;base64,abc", page), "data:image/png;base64,abc");
});
