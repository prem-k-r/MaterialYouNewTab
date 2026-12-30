/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 *
 * Node-only checks for Simple Icons parsing. Not loaded by the extension.
 */
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const source = fs.readFileSync(__dirname + "/shortcuts.js", "utf8");
const end = source.indexOf("document.addEventListener");
assert.ok(end > 0, "icon helpers should precede the DOM listener");

const context = { encodeURIComponent, encodeURI };
vm.createContext(context);
vm.runInContext(source.slice(0, end) + "\nthis.iconCore = iconCore;\nthis.iconUtils = iconUtils;", context);

const { iconCore, iconUtils } = context;

function sameIcon(actual, expected) {
    assert.ok(actual);
    assert.strictEqual(actual.slug, expected.slug);
    assert.strictEqual(actual.color, expected.color);
}
sameIcon(iconCore.parseSimpleIcon("si:github"), { slug: "github", color: "" });
sameIcon(iconCore.parseSimpleIcon("  si:discord/5865F2 "), { slug: "discord", color: "5865f2" });
sameIcon(iconCore.parseSimpleIcon("si:abc/abc"), { slug: "abc", color: "abc" });
assert.strictEqual(iconCore.parseSimpleIcon("si:GitHub"), null);
assert.strictEqual(iconCore.parseSimpleIcon("si:not a slug"), null);
assert.strictEqual(iconCore.parseSimpleIcon("https://example.com/icon.svg"), null);
assert.strictEqual(iconCore.simpleIconCdnUrl({ slug: "github", color: "" }), "https://cdn.simpleicons.org/github");
assert.strictEqual(iconCore.simpleIconCdnUrl({ slug: "discord", color: "5865f2" }), "https://cdn.simpleicons.org/discord/5865f2");

const safe = iconCore.sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><path fill="currentColor"/></svg>');
assert.ok(safe.startsWith("data:image/svg+xml;charset=utf-8,"));
assert.ok(decodeURIComponent(safe.split(",")[1]).includes("<svg"));
assert.strictEqual(iconCore.sanitizeSvg('<svg><script>alert(1)</script></svg>'), null);
assert.strictEqual(iconCore.sanitizeSvg("not svg"), null);

global.fetch = async () => { throw new Error("offline"); };
iconUtils.fetchSimpleIcon("si:github").then((value) => {
    assert.strictEqual(value, null);
    console.log("simple icon checks passed");
}).catch((error) => {
    console.error(error);
    process.exit(1);
});
