// Run with node --test tests/voice-search.test.mjs. No microphone or model downloads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../scripts/voice-search.js", import.meta.url), "utf8");

function page({ firefox = true, desktop = true, language = "en", visible, status = "available", installed = true, local = true } = {}) {
    const calls = [];
    const elements = {};
    let active;
    for (const id of ["micIcon", "micIconCheckbox", "searchQ", "resultBox"]) {
        elements[id] = Object.assign(new EventTarget(), { style: {}, classList: { add() {}, remove() {} } });
    }
    const { micIcon, micIconCheckbox, searchQ, resultBox } = elements;
    class Recognition {
        static available(options) {
            calls.push(["check", ...options.langs, options.processLocally]);
            return typeof status === "function" ? status() : status;
        }
        static install(options) {
            calls.push(["install", ...options.langs, options.processLocally]);
            return installed;
        }
        start() {
            calls.push(["start", this.lang, this.processLocally]);
            active = this;
            this.onstart();
        }
        stop() { this.onend(); }
        abort() { this.onend(); }
    }
    if (local) Object.defineProperty(Recognition.prototype, "processLocally", { value: false, writable: local !== "blocked" });
    const window = firefox ? { SpeechRecognition: Recognition } : { webkitSpeechRecognition: Recognition };
    runInNewContext(script, {
        window, Event, isFirefoxAll: firefox, isDesktop: desktop, isChrome: !firefox, isBrave: false, isEdge: false,
        localStorage: { getItem: () => visible ?? null, setItem() {} },
        document: { getElementById: id => elements[id], querySelector: () => ({ value: "dark" }) },
        getLanguageStatus: () => language, getTranslation: key => key, alertPrompt: key => calls.push(["message", key])
    });
    const click = async () => {
        micIcon.dispatchEvent(new Event("click"));
        await new Promise(resolve => setImmediate(resolve));
    };
    const hide = checked => {
        micIconCheckbox.checked = checked;
        micIconCheckbox.dispatchEvent(new Event("change"));
    };
    return { micIcon, click, hide, calls, searchQ, resultBox, setLanguage(value) { language = value; }, get active() { return active; } };
}

test("only desktop Firefox with local recognition enables a new profile", () => {
    assert.equal(page().micIcon.style.display, "block");
    assert.equal(page({ desktop: false }).micIcon.style.display, "none");
    assert.equal(page({ local: false }).micIcon.style.display, "none");
    assert.equal(page({ visible: "false" }).micIcon.style.display, "none");
});

test("uses the same locale and local-only mode for availability and recognition", async () => {
    for (const [language, tag] of [["en", "en-US"], ["zh_TW", "zh-TW"], ["ar_SA", "ar-SA"], ["pt", "pt-BR"], ["zh", "zh-CN"], ["idn", "id"], ["fr", "fr"]]) {
        const { click, calls } = page({ language });
        assert.deepEqual(calls, []);
        await click();
        assert.deepEqual(calls, [["check", tag, true], ["start", tag, true]]);
    }
});

test("an install is verified before announcing readiness and never starts the mic", async () => {
    const statuses = ["downloadable", "available", "available"];
    const { click, calls } = page({ status: () => statuses.shift() });
    await click();
    assert.deepEqual(calls, [
        ["check", "en-US", true], ["install", "en-US", true],
        ["check", "en-US", true], ["message", "voiceModelReady"]
    ]);
    await click();
    assert.deepEqual(calls.slice(-2), [["check", "en-US", true], ["start", "en-US", true]]);
});

test("a stale install triggers neither a second download nor Firefox's install on start", async () => {
    for (const waiting of ["downloadable", "downloading"]) {
        let status = "downloadable";
        const view = page({ status: () => status });
        await view.click();
        status = waiting;
        await view.click();
        assert.deepEqual(view.calls.slice(-3), [
            ["message", "voiceModelPending"], ["check", "en-US", true], ["message", "voiceModelPending"]
        ]);
        assert.equal(view.calls.filter(([action]) => action === "install").length, 1);
        assert.equal(view.active, undefined);
        status = "available";
        await view.click();
        assert.deepEqual(view.calls.at(-1), ["start", "en-US", true]);
    }
});

test("a download already in progress is never restarted", async () => {
    const { click, calls } = page({ status: "downloading" });
    await click();
    assert.deepEqual(calls, [["check", "en-US", true], ["message", "voiceModelPending"]]);
});

test("a pending install is specific to its language", async () => {
    const view = page({ status: "downloadable" });
    await view.click();
    view.setLanguage("zh_TW");
    await view.click();
    view.setLanguage("en");
    await view.click();
    assert.deepEqual(view.calls.filter(([action]) => action === "install"), [
        ["install", "en-US", true], ["install", "zh-TW", true]
    ]);
    assert.deepEqual(view.calls.at(-1), ["message", "voiceModelPending"]);
    assert.equal(view.active, undefined);
});

test("a pack can be installed again after Firefox confirms it and later loses it", async () => {
    for (const error of ["language-not-supported", "service-not-allowed"]) {
        let status = "downloadable";
        const view = page({ status: () => status });
        await view.click();
        status = "available";
        await view.click();
        view.active.onerror({ error });
        assert.equal(view.calls.at(-1)[0], "start");
        status = "downloadable";
        await view.click();
        assert.equal(view.calls.filter(([action]) => action === "install").length, 2);
    }
});

test("a microphone permission error does not trigger a new model download", async () => {
    const statuses = ["downloadable", "available", "available", "available"];
    const view = page({ status: () => statuses.shift() });
    await view.click();
    await view.click();
    view.active.onerror({ error: "not-allowed" });
    await view.click();
    assert.deepEqual(view.calls.at(-1), ["start", "en-US", true]);
    assert.equal(view.calls.filter(([action]) => action === "install").length, 1);
});

test("a successful install never overrides an unavailable language", async () => {
    const statuses = ["downloadable", "unavailable", "unavailable"];
    const view = page({ status: () => statuses.shift() });
    await view.click();
    assert.deepEqual(view.calls.at(-1), ["message", "voiceModelUnavailable"]);
    await view.click();
    assert.deepEqual(view.calls.at(-1), ["message", "voiceModelUnavailable"]);
    assert.equal(view.active, undefined);
});

test("hiding the button during the post-install check cancels the ready message", async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const statuses = ["downloadable", pending, "downloadable"];
    const view = page({ status: () => statuses.shift() });
    await view.click();
    view.hide(true);
    view.hide(false);
    finish("available");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(view.calls.map(([action]) => action), ["check", "install", "check"]);
    await view.click();
    assert.deepEqual(view.calls.slice(-2), [["check", "en-US", true], ["message", "voiceModelPending"]]);
});

test("a declined or cancelled install does not authorize a later start", async () => {
    const denied = page({ status: "downloadable", installed: false });
    await denied.click();
    await denied.click();
    assert.equal(denied.active, undefined);
    assert.deepEqual(denied.calls.at(-1), ["message", "voiceModelNotInstalled"]);

    let finish;
    const installed = new Promise(resolve => { finish = resolve; });
    const view = page({ status: "downloadable", installed });
    await view.click();
    view.hide(true);
    view.hide(false);
    finish(true);
    await new Promise(resolve => setImmediate(resolve));
    await view.click();
    assert.equal(view.active, undefined);
    assert.equal(view.calls.filter(([action]) => action === "install").length, 2);
});

test("unavailable languages and denied downloads never fall back to another service", async () => {
    for (const options of [{ local: "blocked" }, { status: "unavailable" }, { status: "downloadable", installed: false },
        { status: "downloadable", installed: { then: (_, reject) => reject(new Error("denied")) } }]) {
        const { click, calls } = page(options);
        await click();
        assert.ok(calls.some(([action]) => action === "message"));
        assert.ok(!calls.some(([action]) => action === "start"));
    }
});

test("hiding the button cancels a pending check even if it is shown again", async () => {
    let finish;
    const status = new Promise(resolve => { finish = resolve; });
    const { click, hide, calls } = page({ status });
    await click();
    await click();
    hide(true);
    hide(false);
    finish("available");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [["check", "en-US", true]]);
    await click();
    assert.equal(calls.filter(([action]) => action === "start").length, 1);
});

test("only the current recognizer can update search results and reset the placeholder", async () => {
    const view = page();
    await view.click();
    const previous = view.active;
    view.hide(true);
    view.hide(false);
    await view.click();
    previous.onend();
    assert.equal(view.searchQ.placeholder, "listenPlaceholder");
    const result = text => ({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    view.active.onresult(result("new"));
    previous.onresult(result("stale"));
    assert.equal(view.searchQ.value, "new");
    assert.equal(view.resultBox.style.display, "none");
    view.active.onerror({ error: "no-speech" });
    assert.equal(view.searchQ.placeholder, "searchPlaceholder");
});

test("Chromium keeps its existing prefixed API without checking Firefox models", async () => {
    const { click, calls } = page({ firefox: false });
    await click();
    assert.deepEqual(calls, [["start", "en", false]]);
});
