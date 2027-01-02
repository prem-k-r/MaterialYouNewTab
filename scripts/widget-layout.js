/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 */

const widgetLayoutStorageKey = "widgetLayout";

function readWidgetLayout() {
    try {
        const saved = JSON.parse(localStorage.getItem(widgetLayoutStorageKey));
        return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    } catch {
        return {};
    }
}

// Move old layout visibility overrides into the feature settings before they load.
function migrateWidgetVisibility() {
    const settings = {
        clock: { hideClockVisible: "true" },
        greeting: { userTextVisible: "false" },
        weather: { hideWeatherVisible: "true" },
        engines: { showShortcutSwitch: "true" },
        quotes: { motivationalQuotesVisible: "false" },
        shortcuts: { shortcutsCheckboxState: "unchecked", mostVisitedCheckboxState: "unchecked" }
    };
    const layout = readWidgetLayout();
    let changed = false;
    for (const [id, preferences] of Object.entries(settings)) {
        const state = layout[id];
        if (!state || !Object.hasOwn(state, "hidden")) continue;

        if (state.hidden === true) {
            for (const [key, value] of Object.entries(preferences)) {
                localStorage.setItem(key, value);
            }
        }
        delete state.hidden;
        if (!Object.keys(state).length) delete layout[id];
        changed = true;
    }
    if (changed) localStorage.setItem(widgetLayoutStorageKey, JSON.stringify(layout));
}

migrateWidgetVisibility();

document.addEventListener("DOMContentLoaded", () => {
    const editor = document.getElementById("widgetLayoutEditor");
    const instructions = document.getElementById("widgetLayoutInstructions");
    const handles = document.getElementById("widgetLayoutHandles");
    const visibilityButton = document.getElementById("widgetLayoutVisibility");
    const visibilityList = document.getElementById("widgetLayoutVisibilityList");
    const done = document.getElementById("widgetLayoutDone");
    const widgets = [
        { id: "clock", label: "clockSectionTitle", targets: ["#analogClock", "#digitalClock"] },
        { id: "greeting", label: "widgetLayoutGreeting", targets: ["#userText"] },
        { id: "date", label: "widgetLayoutDate", targets: ["#date"], visibilityLabel: "widgetLayoutHideDate" },
        { id: "weather", label: "weatherSectionTitle", targets: ["#hideWeather"] },
        { id: "search", label: "searchSectionTitle", targets: ["#widgetSearch"], measure: "#searchbar", visibilityLabel: "widgetLayoutHideSearch" },
        { id: "engines", label: "widgetLayoutEngines", targets: ["#search-with-container"] },
        { id: "quotes", label: "motivationalQuotesText", targets: ["#motivationalQuotesCont"] },
        { id: "shortcuts", label: "shortcutsText", targets: ["#shortcuts-section"], measure: "#shortcuts-section .wrapper" }
    ].map(widget => {
        const targets = widget.targets.map(selector => document.querySelector(selector));
        const measured = widget.measure ? [document.querySelector(widget.measure)] : targets;
        return { ...widget, targets, measured };
    });

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const bounds = { x: 100, y: 100, minScale: 0.5, maxScale: 1.6 };
    let layout = readWidgetLayout();
    let mode;
    let gesture;
    let frame;

    function getWidgetState(widget, source = layout) {
        const state = source[widget.id] || {};
        return {
            x: Number.isFinite(state.x) ? clamp(state.x, -bounds.x, bounds.x) : 0,
            y: Number.isFinite(state.y) ? clamp(state.y, -bounds.y, bounds.y) : 0,
            scale: Number.isFinite(state.scale) ? clamp(state.scale, bounds.minScale, bounds.maxScale) : 1,
            hidden: Boolean(widget.visibilityLabel) && state.hidden === true
        };
    }

    // The digital clock embeds its date in the SVG and uses #date for the greeting.
    const digitalDate = document.getElementById("digidate");
    const digitalClock = document.getElementById("digitalClock");

    function isDigitalDate(widget) {
        return widget.id === "date" && !digitalClock.hidden;
    }

    function applyWidget(widget, state) {
        if (widget.visibility) widget.visibility.checked = state.hidden;
        if (widget.id === "date") {
            digitalDate.classList.toggle("widgetLayoutHidden", state.hidden);
            if (isDigitalDate(widget)) state = { x: 0, y: 0, scale: 1, hidden: false };
        }
        const adjusted = state.x !== 0 || state.y !== 0 || state.scale !== 1;
        widget.targets.forEach(element => {
            element.classList.toggle("widgetLayoutHidden", state.hidden);
            element.classList.toggle("widgetLayoutAdjusted", adjusted);
            const scale = adjusted ? parentScale(element) : 1;
            element.style.setProperty("--widget-layout-x", `${state.x / scale}vw`);
            element.style.setProperty("--widget-layout-y", `${state.y / scale}vh`);
            element.style.setProperty("--widget-layout-scale", state.scale);
        });
    }

    function applyLayout() {
        widgets.forEach(widget => applyWidget(widget, getWidgetState(widget)));
        scheduleHandles();
    }

    function saveWidget(widget, changes) {
        const saved = readWidgetLayout();
        // Another tab can move or resize the widget while a drag is in progress.
        const latest = getWidgetState(widget, saved);
        const current = getWidgetState(widget);
        const resizedElsewhere = mode === "move" && latest.scale !== current.scale;
        const movedElsewhere = mode === "resize" && (latest.x !== current.x || latest.y !== current.y);
        if (resizedElsewhere || movedElsewhere) {
            // Recheck the visible grip after combining this edit with the other tab's change.
            if (movedElsewhere) changes = { scale: changes.scale };
            const combined = { ...latest, ...changes };
            applyWidget(widget, combined);
            const rect = getWidgetRect(widget);
            if (rect) changes = getWidgetChanges(combined, rect, 0, 0);
        }
        saved[widget.id] = { ...saved[widget.id], ...changes };
        try {
            localStorage.setItem(widgetLayoutStorageKey, JSON.stringify(saved));
        } catch (error) {
            console.error("Unable to save widget layout:", error);
            alertPrompt(getTranslation("widgetLayoutSaveError"));
        }
        layout = readWidgetLayout();
        applyLayout();
    }

    function getWidgetRect(widget) {
        if (isDigitalDate(widget) || getWidgetState(widget).hidden) return null;
        for (const element of widget.measured) {
            const rect = element.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility === "visible") {
                return rect;
            }
        }
        return null;
    }

    function scheduleHandles() {
        if (!mode || frame) return;
        frame = requestAnimationFrame(() => {
            frame = null;
            const rectangles = widgets.map(getWidgetRect);
            widgets.forEach((widget, index) => {
                const rect = rectangles[index];
                const visible = rect && rect.right > 0 && rect.bottom > 0 &&
                    rect.left < innerWidth && rect.top < innerHeight;
                widget.marker.hidden = !visible && gesture?.widget !== widget;
                if (!rect) return;

                const left = clamp(rect.left, 0, innerWidth);
                const top = clamp(rect.top, 0, innerHeight);
                const right = clamp(rect.right, 0, innerWidth);
                const bottom = clamp(rect.bottom, 0, innerHeight);
                const marker = widget.marker.style;
                marker.left = `${left}px`;
                marker.top = `${top}px`;
                marker.width = `${right - left}px`;
                marker.height = `${bottom - top}px`;
            });
        });
    }

    // Responsive layouts scale entire widget columns. Store viewport units so
    // a drag covers the same distance at every breakpoint.
    function parentScale(element) {
        let scale = 1;
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            scale *= parseFloat(getComputedStyle(parent).scale) || 1;
        }
        return scale;
    }

    function getWidgetChanges(state, rect, dx, dy, keyboard = false) {
        let scale = state.scale;
        if (mode === "resize") {
            const delta = keyboard
                ? (dx + dy) * 0.05
                : scale * 2 * (dx * rect.width + dy * rect.height) / (rect.width ** 2 + rect.height ** 2);
            scale = clamp(scale + delta, bounds.minScale, bounds.maxScale);
            dx = 0;
            dy = 0;
        }

        // Scaling around the center can pull an edge completely out of view.
        const ratio = scale / state.scale;
        const width = rect.width * ratio;
        const height = rect.height * ratio;
        const left = rect.left + (rect.width - width) / 2;
        const top = rect.top + (rect.height - height) / 2;
        const gripX = Math.min(24, width);
        const gripY = Math.min(24, height);
        const horizontal = clamp(dx, gripX - left - width, innerWidth - gripX - left);
        const vertical = clamp(dy, gripY - top - height, innerHeight - gripY - top);
        const changes = {
            x: clamp(state.x + horizontal / innerWidth * 100, -bounds.x, bounds.x),
            y: clamp(state.y + vertical / innerHeight * 100, -bounds.y, bounds.y)
        };
        // A move must preserve any resize saved by another tab during the drag.
        if (mode === "resize") changes.scale = scale;
        return changes;
    }

    function finishGesture(commit) {
        if (!gesture) return;
        const { widget, changes, pointerId } = gesture;
        gesture = null;
        if (widget.handle.hasPointerCapture(pointerId)) widget.handle.releasePointerCapture(pointerId);
        if (commit && changes) saveWidget(widget, changes);
        else {
            // A storage event from another tab may have arrived during the drag.
            layout = readWidgetLayout();
            applyLayout();
        }
    }

    function setMode(nextMode) {
        finishGesture(false);
        mode = nextMode;
        editor.hidden = !mode;
        if (!mode) return;

        editor.dataset.mode = mode;
        instructions.textContent = getTranslation(mode === "move" ? "widgetLayoutMoveHelp" : "widgetLayoutResizeHelp");
        widgets.forEach(widget => {
            const label = getTranslation(widget.label);
            const action = getTranslation(mode === "move" ? "widgetLayoutMoveHandle" : "widgetLayoutResizeHandle");
            widget.handle.setAttribute("aria-label", action.replace("{widget}", () => label));
        });
        closeMenuBar(true);
        done.focus();
        scheduleHandles();
    }

    widgets.forEach(widget => {
        if (widget.visibilityLabel) {
            const label = document.createElement("label");
            const control = document.createElement("span");
            control.className = "switch";
            widget.visibility = document.createElement("input");
            widget.visibility.type = "checkbox";
            widget.visibility.setAttribute("role", "switch");
            widget.visibility.addEventListener("change", () => saveWidget(widget, { hidden: widget.visibility.checked }));
            const slider = document.createElement("span");
            slider.className = "toggle";
            slider.setAttribute("aria-hidden", "true");
            widget.visibilityText = document.createElement("span");
            control.append(widget.visibility, slider);
            label.append(widget.visibilityText, control);
            visibilityList.append(label);
        }

        widget.marker = document.createElement("div");
        widget.marker.className = "widgetLayoutMarker";
        widget.handle = document.createElement("button");
        widget.handle.type = "button";
        widget.handle.className = "widgetLayoutHandle";
        widget.marker.append(widget.handle);
        handles.append(widget.marker);

        widget.handle.addEventListener("pointerdown", event => {
            if (!mode || gesture || event.button !== 0) return;
            const rect = getWidgetRect(widget);
            if (!rect) return;
            event.preventDefault();
            widget.handle.focus({ preventScroll: true });
            widget.handle.setPointerCapture(event.pointerId);
            gesture = {
                widget, rect, state: getWidgetState(widget),
                pointerId: event.pointerId, x: event.clientX, y: event.clientY
            };
        });
        widget.handle.addEventListener("pointermove", event => {
            if (gesture?.pointerId !== event.pointerId || gesture.widget !== widget) return;
            const dx = event.clientX - gesture.x;
            const dy = event.clientY - gesture.y;
            if (!gesture.changes && Math.hypot(dx, dy) < 3) return;
            gesture.changes = getWidgetChanges(gesture.state, gesture.rect, dx, dy);
            applyWidget(widget, { ...gesture.state, ...gesture.changes });
            scheduleHandles();
        });
        widget.handle.addEventListener("pointerup", event => {
            if (gesture?.pointerId === event.pointerId) finishGesture(true);
        });
        for (const event of ["pointercancel", "lostpointercapture"]) {
            widget.handle.addEventListener(event, pointer => {
                if (gesture?.pointerId === pointer.pointerId) finishGesture(false);
            });
        }
        widget.handle.addEventListener("keydown", event => {
            const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
            if (!mode || !Array.isArray(direction)) return;
            const rect = getWidgetRect(widget);
            if (!rect) return;
            event.preventDefault();
            event.stopPropagation();
            const state = getWidgetState(widget);
            const [x, y] = direction;
            const step = mode === "resize" ? 1 : 10;
            const changes = getWidgetChanges(state, rect, x * step, y * step, true);
            saveWidget(widget, changes);
        });
    });

    function updateWidgetLabels() {
        widgets.forEach(widget => {
            const label = getTranslation(widget.label);
            if (widget.visibilityText) widget.visibilityText.textContent = getTranslation(widget.visibilityLabel);
            widget.handle.textContent = label;
        });
    }

    document.getElementById("widgetLayoutMove").addEventListener("click", () => setMode("move"));
    document.getElementById("widgetLayoutResize").addEventListener("click", () => setMode("resize"));
    document.getElementById("widgetLayoutReset").addEventListener("click", async () => {
        if (!(await confirmPrompt(getTranslation("widgetLayoutResetConfirm")))) return;
        localStorage.removeItem(widgetLayoutStorageKey);
        layout = {};
        applyLayout();
    });
    visibilityButton.addEventListener("click", () => {
        visibilityList.hidden = !visibilityList.hidden;
        visibilityButton.setAttribute("aria-expanded", String(!visibilityList.hidden));
    });
    done.addEventListener("click", () => {
        setMode(null);
        openMenuBar();
    });
    menuBar.addEventListener("settingsopen", () => {
        if (mode) setMode(null);
    });
    document.addEventListener("keydown", event => {
        if (mode && event.key === "Escape") {
            event.preventDefault();
            event.stopImmediatePropagation();
            done.click();
        }
    }, true);
    window.addEventListener("storage", event => {
        if ((event.key === widgetLayoutStorageKey || event.key === null) && !gesture) {
            layout = readWidgetLayout();
            applyLayout();
        }
    });
    document.addEventListener("clocktypechange", applyLayout);
    window.addEventListener("resize", applyLayout);
    window.addEventListener("scroll", scheduleHandles, { passive: true });
    document.getElementById("languageSelector").addEventListener("change", updateWidgetLabels);
    const observer = new ResizeObserver(scheduleHandles);
    widgets.flatMap(widget => widget.measured).forEach(element => observer.observe(element));

    updateWidgetLabels();
    applyLayout();
});
