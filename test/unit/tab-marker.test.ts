import assert from "node:assert/strict";
import { test } from "node:test";
import { markerTitle, TAB_MARKERS } from "../../src/shared/tab-marker.ts";

test("every group colour adds a distinct visual mark", () => {
  assert.equal(new Set(Object.values(TAB_MARKERS)).size, 9);
  assert.equal(markerTitle("GitHub", "blue"), "🟦 GitHub");
  assert.equal(markerTitle("GitHub", "red"), "🟥 GitHub");
});
test("normal and untitled tabs are unchanged", () => {
  assert.equal(markerTitle("GitHub", null), "GitHub");
  assert.equal(markerTitle("", "blue"), "");
});
