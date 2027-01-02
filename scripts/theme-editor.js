/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 */

const autoAccent = document.getElementById("themeAutoAccent");
const wallpaperColors = document.getElementById("themeWallpaperColors");
const accentSwatches = document.getElementById("themeAccentSwatches");
const wallpaperAccentHint = document.getElementById("themeWallpaperHint");
let wallpaperPalette = [];
let sampledWallpaperUrl;

async function extractWallpaperColors(url) {
    const image = new Image();
    image.src = url;
    await image.decode();

    // Quantize a small sample so a large wallpaper does not require a large canvas.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const bins = new Map();
    for (let offset = 0; offset < data.length; offset += 4) {
        if (data[offset + 3] < 128) continue;
        const red = data[offset];
        const green = data[offset + 1];
        const blue = data[offset + 2];
        const bucket = ((red >> 5) << 6) | ((green >> 5) << 3) | (blue >> 5);
        const bin = bins.get(bucket) || { count: 0, red: 0, green: 0, blue: 0 };
        bin.count++;
        bin.red += red;
        bin.green += green;
        bin.blue += blue;
        bins.set(bucket, bin);
    }

    const candidates = Array.from(bins.values(), bin => {
        const rgb = [bin.red, bin.green, bin.blue].map(channel => Math.round(channel / bin.count));
        const high = Math.max(...rgb);
        const low = Math.min(...rgb);
        const saturation = (high - low) / 255;
        const lightness = (high + low) / 510;
        // Prefer colors that are both common and distinct from shadows and highlights.
        const score = bin.count * (0.3 + saturation) * (0.45 + Math.min(lightness, 1 - lightness));
        return { rgb, score };
    }).sort((left, right) => right.score - left.score);

    const selected = [];
    for (const { rgb } of candidates) {
        if (selected.some(color => color.every((channel, index) => Math.abs(channel - rgb[index]) < 40))) continue;
        selected.push(rgb);
        if (selected.length === 6) break;
    }
    return selected.map(rgb => "#" + rgb.map(channel => channel.toString(16).padStart(2, "0")).join(""));
}

function syncAccentAppearance(apply = true) {
    autoAccent.checked = localStorage.getItem(wallpaperAccentKey) === "true";
    const accent = autoAccent.checked ? wallpaperPalette[0] : localStorage.getItem(customThemeStorageKey);
    if (apply) {
        if (autoAccent.checked && accent) {
            colorPicker.value = accent;
            applyCustomTheme(accent);
        } else {
            applySavedAccent();
        }
    }

    accentSwatches.querySelectorAll("button").forEach(button => {
        button.setAttribute("aria-pressed", String(button.value === accent?.toLowerCase()));
    });
}

function renderWallpaperSwatches() {
    const label = getTranslation("themeChooseSwatch");
    accentSwatches.replaceChildren(...wallpaperPalette.map(color => {
        const button = document.createElement("button");
        button.type = "button";
        button.value = color;
        button.style.backgroundColor = color;
        button.title = color.toUpperCase();
        button.setAttribute("aria-label", label.replace("{color}", color.toUpperCase()));
        button.addEventListener("click", () => setManualAccent(color));
        return button;
    }));
    wallpaperColors.hidden = wallpaperPalette.length === 0;
    wallpaperAccentHint.hidden = wallpaperPalette.length > 0;
}

async function updateWallpaperPalette(url) {
    if (url === sampledWallpaperUrl) return;
    sampledWallpaperUrl = url;
    let colors = [];
    if (url) {
        try {
            colors = await extractWallpaperColors(url);
        } catch (error) {
            if (currentWallpaperImageUrl === url) console.warn("Unable to sample wallpaper colors:", error);
        }
    }
    if (currentWallpaperImageUrl !== url) return;
    wallpaperPalette = colors;
    renderWallpaperSwatches();
    syncAccentAppearance();
}

autoAccent.addEventListener("change", () => {
    if (autoAccent.checked) localStorage.setItem(wallpaperAccentKey, "true");
    else localStorage.removeItem(wallpaperAccentKey);
    syncAccentAppearance();
});
document.addEventListener("accentpreferencechange", () => syncAccentAppearance(false));
document.addEventListener("wallpaperimagechange", event => updateWallpaperPalette(event.detail));

const widgetThemeFont = document.getElementById("themeFont");
const compactThemeSpacing = window.matchMedia("(max-width: 720px)");
const widgetThemeControls = [
    { id: "themeRadius", key: "themeRadius", defaultValue: () => 30, unit: "px" },
    { id: "themeSpacing", key: "themeSpacing", defaultValue: () => compactThemeSpacing.matches ? 16 : 30, unit: "px" },
    { id: "themeOpacity", key: "bgOpacity", defaultValue: () => 90, unit: "%" },
    { id: "themeBlur", key: "themeBlur", defaultValue: () => 0, unit: "px" }
].map(control => ({
    ...control,
    input: document.getElementById(control.id),
    output: document.getElementById(`${control.id}Value`)
}));

function updateWidgetThemeControl(control) {
    const value = window.ThemeHelpers.readWidgetThemeRange(control.key) ?? control.defaultValue();
    control.input.value = value;
    control.output.value = `${localizeNumbers(String(value), currentLanguage)}${control.unit}`;
    control.input.setAttribute("aria-valuetext", control.output.value);
}

function syncWidgetThemeControls() {
    window.ThemeHelpers.applyWidgetTheme();
    const font = localStorage.getItem("themeFont");
    widgetThemeFont.value = Object.hasOwn(window.ThemeHelpers.widgetThemeFonts, font) ? font : "default";
    widgetThemeControls.forEach(updateWidgetThemeControl);
    setWidgetOpacity(Number(document.getElementById("themeOpacity").value), false);
}

widgetThemeFont.addEventListener("change", () => {
    if (widgetThemeFont.value === "default") localStorage.removeItem("themeFont");
    else localStorage.setItem("themeFont", widgetThemeFont.value);
    window.ThemeHelpers.applyWidgetTheme();
});
widgetThemeControls.forEach(control => {
    control.input.addEventListener("input", () => {
        if (control.key === "bgOpacity") {
            setWidgetOpacity(Number(control.input.value));
            return;
        }
        localStorage.setItem(control.key, control.input.value);
        window.ThemeHelpers.applyWidgetTheme();
        updateWidgetThemeControl(control);
    });
});

document.getElementById("themeResetStyles").addEventListener("click", () => {
    localStorage.removeItem("themeFont");
    widgetThemeControls.forEach(({ key }) => localStorage.removeItem(key));
    syncWidgetThemeControls();
});
document.getElementById("languageSelector").addEventListener("change", () => {
    renderWallpaperSwatches();
    syncAccentAppearance();
    syncWidgetThemeControls();
});
compactThemeSpacing.addEventListener("change", syncWidgetThemeControls);
window.addEventListener("storage", event => {
    if (event.key === null || [wallpaperAccentKey, themeStorageKey, customThemeStorageKey].includes(event.key)) {
        syncAccentAppearance();
    }
    if (event.key === null || event.key === "themeFont" || widgetThemeControls.some(({ key }) => key === event.key)) {
        syncWidgetThemeControls();
    }
});
document.addEventListener("DOMContentLoaded", () => {
    syncAccentAppearance();
    syncWidgetThemeControls();
    updateWallpaperPalette(currentWallpaperImageUrl);
});
