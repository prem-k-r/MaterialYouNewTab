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
            return status;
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
    return { micIcon, click, hide, calls, searchQ, resultBox, get active() { return active; } };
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

test("a missing pack is installed only on request, with a fresh click required to listen", async () => {
    for (const status of ["downloadable", "downloading"]) {
        const { click, calls } = page({ status });
        await click();
        assert.deepEqual(calls.slice(0, 2), [["check", "en-US", true], ["install", "en-US", true]]);
        assert.deepEqual(calls[2], ["message", "voiceModelReady"]);
        assert.ok(!calls.some(([action]) => action === "start"));
    }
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
