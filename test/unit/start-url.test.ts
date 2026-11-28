import assert from "node:assert/strict";
import { test } from "node:test";
import { startUrl } from "../../src/shared/start-url.ts";

test("typed addresses and search", () => {
  assert.equal(startUrl("github.com"), "https://github.com/");
  assert.equal(startUrl("https://example.org/path"), "https://example.org/path");
  assert.equal(startUrl("localhost:8080"), "https://localhost:8080/");
  assert.equal(startUrl("hello world"), "https://yandex.ru/search/?text=hello%20world");
});
test("unsafe URLs and blank input rejected", () => {
  for (const value of ["", "javascript:alert(1)", "file:///etc/passwd", "https://a:b@example.org"]) assert.equal(startUrl(value), null);
});
