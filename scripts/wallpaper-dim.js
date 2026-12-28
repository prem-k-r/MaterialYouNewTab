/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// -------------------------- Wallpaper Dim -----------------------------
// Tints the wallpaper behind the widgets. The layer is drawn in CSS (body::after in
// style.css); the slider behavior comes from setupSlider() in widgets-transparency.js.

const DIM_DEFAULT_COLOR = "#000000";
const dimColorPicker = document.getElementById("dimColorPicker");

// Save a dim setting; if storage is full, it still applies to this page
function saveDimSetting(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (error) {
        console.warn(`Unable to save ${key}:`, error);
    }
}

const setDimLevel = setupSlider(
    document.getElementById("dimBar"),
    document.getElementById("dimLevel"),
    value => {
        const rounded = Math.round(value);
        document.documentElement.style.setProperty("--wallpaper-dim-opacity", `${rounded}%`);
        saveDimSetting("wallpaperDimOpacity", rounded);
    }
);

function setDimColor(color) {
    const value = /^#[0-9a-f]{6}$/i.test(color) ? color : DIM_DEFAULT_COLOR;
    dimColorPicker.value = value;
    document.documentElement.style.setProperty("--wallpaper-dim-color", value);
    saveDimSetting("wallpaperDimColor", value);
}

dimColorPicker.addEventListener("input", e => setDimColor(e.target.value));

// Hover text for the color swatch (reuses the existing "Pick color" string)
document.getElementById("dimColorSwatch").title =
    translations[currentLanguage]?.rangColor || translations["en"].rangColor;

// Initialize from saved values (default: off, black)
setDimLevel(Number(localStorage.getItem("wallpaperDimOpacity")) || 0);
setDimColor(localStorage.getItem("wallpaperDimColor"));
