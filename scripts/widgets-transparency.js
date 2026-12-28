/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// Select DOM elements
const opacityBar = document.querySelector(".opacityBar");
const opacityLevel = document.getElementById("opacityLevel");

const MIN_OPACITY = 20;
const MAX_OPACITY = 100;

// Set slider position and update CSS variable for transparency
function setSliderPosition(percentage) {
    const value = Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, percentage));
    const rounded = Math.round(value);
    const visualPercent = ((value - MIN_OPACITY) / (MAX_OPACITY - MIN_OPACITY)) * 100;
    const displayText = `${localizeNumbers(rounded.toString(), currentLanguage)}%`;
    opacityBar.style.setProperty("--slider-pos", `${visualPercent}%`);
    opacityBar.setAttribute("aria-valuenow", rounded);
    opacityBar.setAttribute("aria-valuetext", displayText);
    opacityLevel.textContent = displayText;
    document.documentElement.style.setProperty("--transparency", `${rounded}%`);
    localStorage.setItem("bgOpacity", value);
}

// Handle drag or click interaction on opacity bar
function handleDrag(e) {
    const clientX = e.type.startsWith("touch") ? e.touches[0].clientX : e.clientX;
    const rect = opacityBar.getBoundingClientRect();
    if (rect.width <= 0) return;
    let newPos = isRTL
        ? rect.right - clientX  // distance from right edge
        : clientX - rect.left;  // distance from left edge
    newPos = Math.max(0, Math.min(rect.width, newPos));
    const ratio = newPos / rect.width;
    const percentage = +(MIN_OPACITY + ratio * (MAX_OPACITY - MIN_OPACITY)).toFixed(1);
    setSliderPosition(percentage);
}

// Start listening for drag events
function startDrag() {
    opacityBar.classList.add("dragging");
    const onMove = e => handleDrag(e);
    const onEnd = () => {
        opacityBar.classList.remove("dragging");
        ["mousemove", "touchmove"].forEach(evt => document.removeEventListener(evt, onMove));
        ["mouseup", "touchend", "touchcancel"].forEach(evt => document.removeEventListener(evt, onEnd));
    };

    ["mousemove", "touchmove"].forEach(evt => document.addEventListener(evt, onMove));
    ["mouseup", "touchend", "touchcancel"].forEach(evt => document.addEventListener(evt, onEnd));
}

// Click or touch on bar: move slider and enable drag
["mousedown", "touchstart"].forEach(evt => {
    opacityBar.addEventListener(evt, e => {
        e.preventDefault();
        opacityBar.focus();
        handleDrag(e);
        startDrag();
    }, { passive: false });
});

// Keyboard support for slider
opacityBar.addEventListener("keydown", e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const current = Number(opacityBar.getAttribute("aria-valuenow")) || 90;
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
            next = MIN_OPACITY;
            break;
        case "End":
            next = MAX_OPACITY;
            break;
        default:
            return;
    }

    e.preventDefault();
    setSliderPosition(next);
});

// Initialize with saved opacity value or default to 90%
const savedOpacity = localStorage.getItem("bgOpacity") || 90;
setSliderPosition(Number(savedOpacity));
