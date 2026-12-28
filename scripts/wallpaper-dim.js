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

const DIM_DEFAULT_LEVEL = 10;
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

// Show the active color in the picker; without a saved color it follows the theme (see style.css)
dimColorPicker.addEventListener("click", () => {
    dimColorPicker.value = getComputedStyle(document.documentElement)
        .getPropertyValue("--wallpaper-dim-color").trim();
});

// Only a color the user picks is saved, so the default keeps following the theme
dimColorPicker.addEventListener("input", e => {
    document.documentElement.style.setProperty("--wallpaper-dim-color", e.target.value);
    saveDimSetting("wallpaperDimColor", e.target.value);
});

// Hover text for the color swatch (reuses the existing "Pick color" string)
document.getElementById("dimColorSwatch").title =
    translations[currentLanguage]?.rangColor || translations["en"].rangColor;

// Initialize with saved dim level or default to 10% (a saved 0 means the dim is off)
const savedDimLevel = localStorage.getItem("wallpaperDimOpacity");
setDimLevel(savedDimLevel === null ? DIM_DEFAULT_LEVEL : Number(savedDimLevel) || 0);
