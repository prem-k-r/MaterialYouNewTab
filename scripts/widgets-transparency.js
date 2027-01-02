/*
 * Material You New Tab
 * Copyright (c) 2024-2027 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Wires up a settings slider (.opacityBar markup): drag, touch, keyboard, RTL and ARIA.
 * The range is read from the bar's aria-valuemin / aria-valuemax.
 *
 * @param {HTMLElement} bar - The element with role="slider".
 * @param {HTMLElement} levelLabel - Element that shows the current value.
 * @param {(value: number) => void} onChange - Called with the clamped value on every change.
 * @param {string} [unit="%"] - Unit suffix for the displayed value.
 * @param {boolean} [snap=false] - Snap slider handle to whole integer steps.
 * @returns {(value: number, notify?: boolean) => void} Pass false to sync the display without saving again.
 */
function setupSlider(bar, levelLabel, onChange, unit = "%", snap = false) {
    const min = Number(bar.getAttribute("aria-valuemin"));
    const max = Number(bar.getAttribute("aria-valuemax"));

    // Set slider position and report the new value
    function setSliderPosition(rawValue, notify = true) {
        const clamped = Math.min(max, Math.max(min, rawValue));
        const value = snap ? Math.round(clamped) : clamped;
        const rounded = Math.round(value);
        const visualPercent = ((value - min) / (max - min)) * 100;
        const unitSpace = unitSpaceLanguages.includes(currentLanguage) ? "\u00A0" : "";
        const displayText = `${localizeNumbers(rounded.toString(), currentLanguage)}${unitSpace}${unit}`;
        bar.style.setProperty("--slider-pos", `${visualPercent}%`);
        bar.setAttribute("aria-valuenow", rounded);
        bar.setAttribute("aria-valuetext", displayText);
        levelLabel.textContent = displayText;
        if (notify) onChange(value);
    }

    // Handle drag or click interaction on the bar
    function handleDrag(e) {
        const clientX = e.type.startsWith("touch") ? e.touches[0].clientX : e.clientX;
        const rect = bar.getBoundingClientRect();
        if (rect.width <= 0) return;
        let newPos = isRTL
            ? rect.right - clientX  // distance from right edge
            : clientX - rect.left;  // distance from left edge
        newPos = Math.max(0, Math.min(rect.width, newPos));
        const ratio = newPos / rect.width;
        setSliderPosition(+(min + ratio * (max - min)).toFixed(1));
    }

    // Start listening for drag events
    function startDrag() {
        bar.classList.add("dragging");
        const onMove = e => {
            // The control was disabled mid-drag (e.g. the wallpaper was cleared)
            if (bar.closest("[inert]")) {
                onEnd();
                return;
            }
            handleDrag(e);
        };
        const onEnd = () => {
            bar.classList.remove("dragging");
            ["mousemove", "touchmove"].forEach(evt => document.removeEventListener(evt, onMove));
            ["mouseup", "touchend", "touchcancel"].forEach(evt => document.removeEventListener(evt, onEnd));
        };

        ["mousemove", "touchmove"].forEach(evt => document.addEventListener(evt, onMove));
        ["mouseup", "touchend", "touchcancel"].forEach(evt => document.addEventListener(evt, onEnd));
    }

    // Click or touch on bar: move slider and enable drag
    ["mousedown", "touchstart"].forEach(evt => {
        bar.addEventListener(evt, e => {
            e.preventDefault();
            bar.focus();
            handleDrag(e);
            startDrag();
        }, { passive: false });
    });

    // Keyboard support for slider
    bar.addEventListener("keydown", e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const current = Number(bar.getAttribute("aria-valuenow"));
        const step = e.shiftKey ? 5 : 1;
        let next = current;

        switch (e.key) {
            case "ArrowRight":
                next = current + (isRTL ? -step : step);
                break;
            case "ArrowUp":
                next = current + step;
                break;
            case "ArrowLeft":
                next = current + (isRTL ? step : -step);
                break;
            case "ArrowDown":
                next = current - step;
                break;
            case "PageUp":
                next = current + 10;
                break;
            case "PageDown":
                next = current - 10;
                break;
            case "Home":
                next = min;
                break;
            case "End":
                next = max;
                break;
            default:
                return;
        }

        e.preventDefault();
        setSliderPosition(next);
    });

    return setSliderPosition;
}

// Update CSS variable for transparency and save it
const setWidgetOpacity = setupSlider(
    document.getElementById("opacityBar"),
    document.getElementById("opacityLevel"),
    value => {
        document.documentElement.style.setProperty("--transparency", `${Math.round(value)}%`);
        localStorage.setItem("bgOpacity", value);
        const opacity = document.getElementById("themeOpacity");
        const text = document.getElementById("opacityLevel").textContent;
        opacity.value = Math.round(value);
        opacity.setAttribute("aria-valuetext", text);
        document.getElementById("themeOpacityValue").value = text;
    }
);

// -------------------------- Wallpaper Blur ----------------------------
const setWallpaperBlur = setupSlider(
    document.getElementById("blurBar"),
    document.getElementById("blurLevel"),
    value => {
        const rounded = Math.round(value);
        const root = document.documentElement;
        root.style.setProperty("--wallpaper-blur", `${rounded}px`);
        if (rounded > 0) {
            root.setAttribute("data-wallpaper-blur", "true");
        } else {
            root.removeAttribute("data-wallpaper-blur");
        }
        localStorage.setItem("wallpaperBlur", rounded);
    },
    "px",
    true
);

const savedBlur = Number(localStorage.getItem("wallpaperBlur")) || 0;
setWallpaperBlur(savedBlur);

// -------------------------- Wallpaper Dim -----------------------------
// Tints the wallpaper behind the widgets via body::after.

const DIM_DEFAULT_LEVEL = 10;
const dimColorPicker = document.getElementById("dimColorPicker");
const dimColorReset = document.getElementById("dimColorReset");

function updateDimResetVisibility() {
    dimColorReset.hidden = !localStorage.getItem("wallpaperDimColor");
}

const setDimLevel = setupSlider(
    document.getElementById("dimBar"),
    document.getElementById("dimLevel"),
    value => {
        const rounded = Math.round(value);
        document.documentElement.style.setProperty("--wallpaper-dim-opacity", `${rounded}%`);
        localStorage.setItem("wallpaperDimOpacity", rounded);
    }
);

// Show the active color in the picker
dimColorPicker.addEventListener("click", () => {
    dimColorPicker.value = getComputedStyle(document.documentElement)
        .getPropertyValue("--wallpaper-dim-color").trim();
});

// Save only user-picked colors so the default follows the theme
dimColorPicker.addEventListener("input", e => {
    document.documentElement.style.setProperty("--wallpaper-dim-color", e.target.value);
    localStorage.setItem("wallpaperDimColor", e.target.value);
    updateDimResetVisibility();
});

dimColorReset.addEventListener("click", () => {
    localStorage.removeItem("wallpaperDimColor");
    document.documentElement.style.removeProperty("--wallpaper-dim-color");
    updateDimResetVisibility();
});

const resetLabel = getTranslation("dimColorReset");
dimColorReset.title = resetLabel;
dimColorReset.setAttribute("aria-label", resetLabel);

document.getElementById("dimColorSwatch").title = getTranslation("rangColor");

// Default to 10% (saved 0 keeps tint off)
const savedDimLevel = localStorage.getItem("wallpaperDimOpacity");
setDimLevel(savedDimLevel === null ? DIM_DEFAULT_LEVEL : Number(savedDimLevel) || 0);
updateDimResetVisibility();
