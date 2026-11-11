import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DBSC_RESPONSE_HEADERS,
  GOOGLE_ACCOUNT_REQUEST_HEADERS,
  GOOGLE_ACCOUNT_RESPONSE_HEADERS,
  LOCKDOWN_RULE,
  MICROSOFT_DEVICE_REQUEST_HEADERS,
  buildRules,
  buildSafeRules,
  ruleOrigins,
  ruleUsage,
  serviceWorkerHosts,
} from "../../src/background/rules.ts";
import { type Cookie, type SiteContext, cookiesForUrl, parseSetCookie, serialize } from "../../src/shared/cookie.ts";

const now = 1_700_000_000_000;
type Rule = ReturnType<typeof buildRules>[number];

/** DNR urlFilter syntax as a RegExp: |, ||, ^ and * (enough for what we generate). */
function urlFilterRegExp(filter: string): RegExp {
  let re = "";
  let body = filter;
  if (body.startsWith("||")) {
    re = "^[a-z][a-z0-9+.-]*://([^/?#]*\\.)?";
    body = body.slice(2);
  } else if (body.startsWith("|")) {
    re = "^";
    body = body.slice(1);
  }
  const end = body.endsWith("|") ? "$" : "";
  if (end) body = body.slice(0, -1);
  for (const ch of body) {
    if (ch === "*") re += ".*";
    else if (ch === "^") re += "([^A-Za-z0-9_.%-]|$)";
    else re += ch.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(re + end, "i");
}

/** Simulates DNR's choice of the Cookie header for one request. */
function cookieHeaderFor(rules: Rule[], tabId: number, url: string, ctx: SiteContext, type = "xmlhttprequest", method = "get"): string | null {
  const thirdParty = ctx !== "same-site";
  const matching = rules
    .filter((r) => {
      const c = r.condition;
      if (r.action.type !== "modifyHeaders" || !r.action.requestHeaders) return false;
      if (c.tabIds && !c.tabIds.includes(tabId)) return false;
      if (c.resourceTypes && !c.resourceTypes.includes(type as never)) return false;
      if (c.requestMethods && !c.requestMethods.includes(method as never)) return false;
      if (c.domainType === "firstParty" && thirdParty) return false;
      if (c.domainType === "thirdParty" && !thirdParty) return false;
      if (c.regexFilter && !new RegExp(c.regexFilter).test(url)) return false;
      if (c.urlFilter && !urlFilterRegExp(c.urlFilter).test(url)) return false;
      const host = new URL(url).hostname;
      if (c.requestDomains && !c.requestDomains.some((d) => host === d || host.endsWith("." + d))) return false;
      return true;
    })
    .sort((a, b) => b.priority! - a.priority!);
  const top = matching[0]?.action.requestHeaders?.find((h) => h.header === "cookie");
  if (!top) return null;
  return top.operation === "remove" ? "" : top.value!;
}

function jarFrom(lines: [string, string][]): Cookie[] {
  return lines.map(([s, url]) => parseSetCookie(s, new URL(url), { now })!);
}

test("DNR rule choice matches browser cookie semantics", () => {
  const jar = jarFrom([
    ["host=1", "https://a.example.com/"],
    ["dom=1; Domain=example.com", "https://a.example.com/"],
    ["sub=1; Domain=a.example.com", "https://a.example.com/"],
    ["deep=1; Path=/app", "https://a.example.com/"],
    ["sec=1; Secure", "https://a.example.com/"],
    ["strict=1; SameSite=Strict; Domain=example.com", "https://a.example.com/"],
    ["none=1; SameSite=None; Secure; Domain=example.com", "https://a.example.com/"],
    ["other=1", "https://other.org/"],
  ]);
  const rules = buildRules({ containers: [{ id: "c1", tabIds: [7], cookies: jar }], knownTabIds: [7], now });

  const urls = [
    "https://a.example.com/", "https://a.example.com/app", "https://a.example.com/app/x", "https://a.example.com/apple",
    "http://a.example.com/app", "https://x.a.example.com/", "https://b.example.com/", "https://example.com/",
    "https://a.example.com:8443/app", "https://other.org/", "https://unrelated.net/",
    "wss://a.example.com/socket", "ws://a.example.com/socket", "wss://x.a.example.com/",
    "https://xexample.com/", "https://a.example.com.evil.net/", "http://example.com:8080/",
  ];
  const cases: [SiteContext, string, string][] = [
    ["same-site", "xmlhttprequest", "get"],
    ["cross-site-navigation", "main_frame", "get"],
    ["cross-site", "main_frame", "post"],
    ["cross-site", "image", "get"],
  ];
  for (const url of urls) {
    for (const [ctx, type, method] of cases) {
      const expected = serialize(cookiesForUrl(jar, new URL(url), ctx, now));
      const actual = cookieHeaderFor(rules, 7, url, ctx, type, method);
      assert.equal(actual, expected, `${url} ${ctx} ${type} ${method}`);
    }
  }
  assert.equal(cookieHeaderFor(rules, 99, "https://a.example.com/", "same-site"), null, "other tabs untouched");
});

test("container tabs can't hand an identity to the browser itself", () => {
  const rules = buildRules({ containers: [{ id: "c1", tabIds: [5], cookies: [] }], knownTabIds: [5], now });
  const fallback = rules.find((r) => r.action.responseHeaders?.some((h) => h.header === "set-cookie"))!;
  const removed = (list?: { header: string; operation: string }[]) =>
    (list ?? []).filter((h) => h.operation === "remove").map((h) => h.header);
  for (const h of ["x-chrome-id-consistency-response", "sec-session-registration", "set-cookie"]) {
    assert.ok(removed(fallback.action.responseHeaders).includes(h), h);
  }
  assert.ok(removed(fallback.action.requestHeaders).includes("x-chrome-id-consistency-request"));
  assert.deepEqual(fallback.condition.tabIds, [5], "only container tabs");
});

test("a Google-sized jar fits in a small, mostly regex-free budget", () => {
  const lines: [string, string][] = [];
  const add = (n: number, attrs: string, url: string) => {
    for (let i = 0; i < n; i++) lines.push([`c${lines.length}=v; ${attrs}`, url]);
  };
  // Shaped like a real signed-in Gmail + YouTube + Discord container.
  add(10, "Domain=google.com; Path=/; Secure; SameSite=None", "https://accounts.google.com/");
  add(5, "Domain=google.com; Path=/; Secure; HttpOnly", "https://accounts.google.com/");
  add(2, "Domain=google.com; Path=/; Secure; SameSite=Strict", "https://accounts.google.com/");
  add(10, "Domain=youtube.com; Path=/; Secure; SameSite=None", "https://www.youtube.com/");
  add(7, "Domain=youtube.com; Path=/; Secure", "https://www.youtube.com/");
  add(7, "Path=/; Secure; HttpOnly", "https://accounts.google.com/");
  add(3, "Path=/; Secure", "https://mail.google.com/");
  add(3, "Path=/mail; Secure", "https://mail.google.com/");
  for (const h of ["contacts", "ogs", "play", "gds"]) add(1, "Path=/; Secure; SameSite=None", `https://${h}.google.com/`);
  add(2, "Domain=workspace.google.com; Path=/; Secure", "https://workspace.google.com/");
  add(3, "Path=/; Secure; HttpOnly", "https://discord.com/");
  add(5, "Domain=discord.com; Path=/; Secure; SameSite=Lax", "https://discord.com/");
  const jar = jarFrom(lines);
  const rules = buildRules({ containers: [{ id: "c1", tabIds: [1], cookies: jar }], knownTabIds: [1], now });
  const usage = ruleUsage(rules);
  console.log("rules for one Google-sized container:", usage);
  // The all-regex generator needed ~75 regex rules for this jar (1,000 allowed).
  assert.ok(usage.regex <= 6, `regex rules: ${usage.regex}`);
  assert.ok(usage.total <= 80, `total rules: ${usage.total}`);

  for (const url of ["https://mail.google.com/mail/u/0/", "https://www.youtube.com/", "wss://discord.com/", "http://mail.google.com/"]) {
    for (const [ctx, type] of [["same-site", "xmlhttprequest"], ["cross-site-navigation", "main_frame"], ["cross-site", "image"]] as const) {
      assert.equal(cookieHeaderFor(rules, 1, url, ctx, type), serialize(cookiesForUrl(jar, new URL(url), ctx, now)), `${url} ${ctx}`);
    }
  }
});

test("service-worker hosts come from pages opened and cookies held, nothing else", () => {
  const jars = [
    jarFrom([["sid=1; Domain=google.com", "https://mail.google.com/"], ["t=1", "https://discord.com/"]]),
    jarFrom([["old=1; Max-Age=1", "https://expired.example/"]]),
  ];
  const hosts = serviceWorkerHosts(["https://mail.google.com", "https://intune.microsoft.com", "chrome://newtab"], jars, now + 5_000);
  // mail.google.com is covered by google.com; the expired cookie's host is gone.
  assert.deepEqual(hosts, ["discord.com", "google.com", "intune.microsoft.com"]);
  assert.deepEqual(serviceWorkerHosts([], [], now), [], "nothing used, nothing listed");
});

test("an assigned host redirects to the prompt from every tab but its container's", () => {
  const rules = buildRules({
    containers: [],
    knownTabIds: [1, 2],
    assignmentRedirects: [{ hosts: ["portal.clienta.com", "x.y"], excludedTabIds: [2] }],
    promptUrl: "chrome-extension://abc/prompt.html",
    now,
  });
  const redirects = rules.filter((r) => r.action.type === "redirect");
  assert.equal(redirects.length, 2, "one rule per host");
  const matches = (url: string) => redirects.some((r) => new RegExp(r.condition.regexFilter!).test(url));
  assert.ok(matches("https://portal.clienta.com/login?next=/home"));
  assert.ok(matches("https://portal.clienta.com"));
  assert.ok(matches("http://x.y:8080/"));
  assert.ok(!matches("https://sub.portal.clienta.com/"), "exact host only");
  assert.ok(!matches("https://portal.clienta.com.evil.net/"));
  assert.ok(!matches("https://xay/"), "dots are literal");
  for (const redirect of redirects) {
    assert.deepEqual(redirect.condition.excludedTabIds, [2]);
    assert.deepEqual(redirect.condition.resourceTypes, ["main_frame"]);
    assert.equal(redirect.action.redirect?.regexSubstitution, "chrome-extension://abc/prompt.html#\\0");
    assert.ok(rules.every((r) => redirects.includes(r) || r.priority! < redirect.priority!), "beats every other rule");
  }
});

test("each assigned host gets a regex of its own, however many a container has", () => {
  // Chrome compiles a regex into at most 2 KB; five ordinary hosts in one regex were over it.
  const hosts = ["portal.contoso.com", "admin.fabrikam.co.uk", "login.microsoftonline.com", "portal.azure.com",
    "admin.microsoft.com", "intune.microsoft.com", "ww5.autotask.net"];
  const rules = buildRules({
    containers: [], knownTabIds: [], assignmentRedirects: [{ hosts, excludedTabIds: [] }], promptUrl: "chrome-extension://abc/prompt.html", now,
  });
  const redirects = rules.filter((r) => r.action.type === "redirect");
  assert.deepEqual(redirects.map((r) => ruleOrigins.get(r)), hosts.map((host) => ({ kind: "assignment", host })));
  for (const r of redirects) assert.ok(r.condition.regexFilter!.length < 70, r.condition.regexFilter);
});

test("a URL with user info never carries another host's cookies", () => {
  const jar = jarFrom([
    ["host=1", "https://bank.example.com/"],
    ["deep=1; Path=/app", "https://bank.example.com/"],
    ["dom=1; Domain=example.com", "https://bank.example.com/"],
  ]);
  const rules = buildRules({ containers: [{ id: "c1", tabIds: [7], cookies: jar }], knownTabIds: [7], now });
  for (const url of [
    "https://bank.example.com@evil.net/", "https://bank.example.com:x@evil.net/app", "https://bank.example.com@evil.net:8443/app/x",
    "https://example.com@evil.net/", "wss://bank.example.com@evil.net/socket",
  ]) {
    for (const [ctx, type] of [["same-site", "xmlhttprequest"], ["cross-site-navigation", "main_frame"], ["cross-site", "image"]] as const) {
      assert.equal(cookieHeaderFor(rules, 7, url, ctx, type), "", `${url} ${ctx}`);
    }
  }
  assert.equal(cookieHeaderFor(rules, 7, "https://bank.example.com/app", "same-site"), "deep=1; host=1; dom=1", "the real host still gets them");

  // And container tabs load such a URL without the user info in the first place.
  const strip = rules.find((r) => r.action.redirect?.transform)!;
  assert.deepEqual(strip.action.redirect!.transform, { username: "", password: "" });
  assert.deepEqual(strip.condition.tabIds, [7], "container tabs only");
  const re = new RegExp(strip.condition.regexFilter!, "i");
  assert.ok(re.test("https://bank.example.com@evil.net/") && re.test("https://user:pw@intranet.example/x") && re.test("wss://a@b/"));
  assert.ok(!re.test("https://example.com/path?email=a@b.com") && !re.test("https://example.com/@handle") && !re.test("https://example.com/#a@b"));
  const allow = rules.find((r) => r.action.type === "allow")!;
  assert.ok(strip.priority! > allow.priority!, "the allow rule must not stop it");
});

test("only rules that add cookies or a redirect may be left out when Chrome refuses one", () => {
  const rules = buildRules({
    containers: [{ id: "c1", tabIds: [1], cookies: jarFrom([["a=1", "https://x.com/"], ["b=1; Path=/app", "https://x.com/"]]) }],
    knownTabIds: [1, 2],
    noServiceWorkerHosts: ["x.com"],
    assignmentRedirects: [{ hosts: ["x.com"], excludedTabIds: [1] }],
    promptUrl: "chrome-extension://abc/prompt.html",
    now,
  });
  for (const r of rules) {
    const origin = ruleOrigins.get(r);
    const setsCookie = r.action.requestHeaders?.some((h) => h.header === "cookie" && h.operation === "set") ?? false;
    assert.equal(origin?.kind === "cookie", setsCookie, `rule ${r.id}`);
    if (r.action.type === "allow" || r.action.requestHeaders?.some((h) => h.operation === "remove")) assert.equal(origin, undefined, "the allow and fallback rules stay");
  }
  const paths = rules.flatMap((r) => {
    const origin = ruleOrigins.get(r);
    return origin?.kind === "cookie" ? [origin.path] : [];
  });
  assert.ok(paths.includes("/") && paths.includes("/app"), "a cookie rule records the path it is for");
});

test("the safe rules block container tabs and leave normal tabs alone", () => {
  const rules = buildSafeRules([1, 2, 3], [2, 3]);
  const allow = rules.find((r) => r.action.type === "allow")!;
  const block = rules.find((r) => r.action.type === "block")!;
  assert.deepEqual(allow.condition.tabIds, [-1, 1, 2, 3]);
  assert.deepEqual(block.condition.tabIds, [2, 3]);
  assert.ok(block.priority! > allow.priority!, "the block wins in container tabs");
  assert.ok(allow.priority! > LOCKDOWN_RULE.priority!);
  assert.deepEqual(buildSafeRules([1], []).map((r) => r.action.type), ["allow"], "no container tabs, nothing to block");
});

test("only known tabs and tabless requests escape the lockdown", () => {
  const rules = buildRules({ containers: [{ id: "c1", tabIds: [1], cookies: jarFrom([["a=1", "https://x.com/"]]) }], knownTabIds: [1, 2], now });
  const allow = rules.find((r) => r.action.type === "allow")!;
  assert.deepEqual(allow.condition.tabIds, [-1, 1, 2]);
  assert.ok(allow.priority! > LOCKDOWN_RULE.priority!, "allow beats the lockdown");
  for (const r of rules.filter((r) => r.action.type === "modifyHeaders")) {
    assert.ok(r.priority! > allow.priority!, `allow must not suppress modifyHeaders rule ${r.id}`);
  }
});

test("device headers are removed by default, and each setting turns its own group off", () => {
  const removed = (flags: { stripMicrosoftDeviceHeaders?: boolean; stripDbscHeaders?: boolean }) => {
    const rules = buildRules({ containers: [{ id: "c1", tabIds: [1], cookies: [] }], knownTabIds: [1], now, ...flags });
    const fallback = rules.find((r) => r.action.requestHeaders?.some((h) => h.header === "cookie"))!;
    return {
      req: fallback.action.requestHeaders!.map((h) => h.header),
      res: fallback.action.responseHeaders!.map((h) => h.header),
    };
  };
  const has = (list: string[], headers: string[]) => headers.every((h) => list.includes(h));
  const none = (list: string[], headers: string[]) => headers.every((h) => !list.includes(h));
  for (const flags of [{}, { stripMicrosoftDeviceHeaders: true, stripDbscHeaders: true }]) {
    const { req, res } = removed(flags);
    assert.ok(has(req, MICROSOFT_DEVICE_REQUEST_HEADERS) && has(res, DBSC_RESPONSE_HEADERS), "both on");
  }
  const noMs = removed({ stripMicrosoftDeviceHeaders: false });
  assert.ok(none(noMs.req, MICROSOFT_DEVICE_REQUEST_HEADERS) && has(noMs.res, DBSC_RESPONSE_HEADERS), "Microsoft off, DBSC on");
  const noDbsc = removed({ stripDbscHeaders: false });
  assert.ok(has(noDbsc.req, MICROSOFT_DEVICE_REQUEST_HEADERS) && none(noDbsc.res, DBSC_RESPONSE_HEADERS), "DBSC off, Microsoft on");
  for (const flags of [{}, { stripMicrosoftDeviceHeaders: false, stripDbscHeaders: false }]) {
    const { req, res } = removed(flags);
    assert.ok(has(req, [...GOOGLE_ACCOUNT_REQUEST_HEADERS, "cookie"]) && has(res, [...GOOGLE_ACCOUNT_RESPONSE_HEADERS, "set-cookie"]),
      "Google account headers and the real cookies are always removed");
  }
});
