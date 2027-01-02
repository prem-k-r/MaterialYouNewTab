/*
 * Material You New Tab
 * Copyright (c) 2024-2027 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// ===============================================================
// Preload: Apply saved theme BEFORE first paint to prevent flash
// This script runs synchronously in <head>, before <body> exists.
// ===============================================================

(function () {
    const root = document.documentElement;

    // --- Loading Screen Color ---
    root.style.setProperty(
        '--Loading-Screen-Color',
        localStorage.getItem('LoadingScreenColor') || '#bbd6fd'
    );

    // --- Wallpaper blur ---
    const savedBlur = Math.round(Number(localStorage.getItem('wallpaperBlur')));
    if (savedBlur > 0) {
        root.style.setProperty('--wallpaper-blur', `${Math.min(24, savedBlur)}px`);
        root.setAttribute('data-wallpaper-blur', 'true');
    }

    // --- Wallpaper dim ---
    const savedDim = localStorage.getItem('wallpaperDimOpacity');
    if (savedDim) {
        root.style.setProperty('--wallpaper-dim-opacity', `${Math.round(Number(savedDim))}%`);
    }
    const savedDimColor = localStorage.getItem('wallpaperDimColor');
    if (/^#[0-9a-f]{6}$/i.test(savedDimColor)) {
        root.style.setProperty('--wallpaper-dim-color', savedDimColor);
    }

    // --- Light/Dark/System mode preference ---
    const preferredTheme = localStorage.getItem('preferredTheme');
    // Migrate legacy dark mode checkbox
    const legacyDarkCheckbox = localStorage.getItem('enableDarkModeCheckboxState');
    let resolvedPreference = preferredTheme || 'light';

    if (legacyDarkCheckbox === 'checked' && !preferredTheme) {
        resolvedPreference = 'dark';
    }

    // Set data attribute on <html> for CSS early-paint dark mode selectors
    root.setAttribute('data-preferred-theme', resolvedPreference);

    // For system theme: detect if OS is in dark mode
    if (resolvedPreference === 'system') {
        const systemIsDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        root.setAttribute('data-system-dark', systemIsDark ? 'true' : 'false');
    }

    // --- Color theme application ---
    const storedTheme = localStorage.getItem('selectedTheme');
    const storedCustomColor = localStorage.getItem('customThemeColor');

    const widgetThemeFonts = {
        poppins: '"poppins", "Poppins", sans-serif',
        system: 'system-ui, sans-serif',
        arial: 'Arial, sans-serif',
        georgia: 'Georgia, serif',
        monospace: 'ui-monospace, monospace'
    };
    const widgetThemeRanges = {
        themeRadius: { property: '--theme-radius', min: 0, max: 48, unit: 'px' },
        themeSpacing: { property: '--theme-spacing', min: 12, max: 48, unit: 'px' },
        bgOpacity: { property: '--transparency', min: 20, max: 100, unit: '%' },
        themeBlur: { property: '--theme-widget-blur', min: 0, max: 24, unit: 'px' }
    };

    function readWidgetThemeRange(key) {
        const saved = localStorage.getItem(key);
        if (saved === null || !saved.trim()) return null;
        const value = Number(saved);
        const { min, max } = widgetThemeRanges[key];
        return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : null;
    }

    function applyWidgetTheme() {
        const font = localStorage.getItem('themeFont');
        if (Object.hasOwn(widgetThemeFonts, font)) {
            root.style.setProperty('--theme-font', widgetThemeFonts[font]);
        } else {
            root.style.removeProperty('--theme-font');
        }
        for (const [key, { property, unit }] of Object.entries(widgetThemeRanges)) {
            const value = readWidgetThemeRange(key);
            if (value === null) root.style.removeProperty(property);
            else root.style.setProperty(property, `${value}${unit}`);
        }
        root.toggleAttribute('data-widget-blur', readWidgetThemeRange('themeBlur') > 0);
    }

    window.ThemeHelpers = {
        widgetThemeFonts,
        readWidgetThemeRange,
        applyWidgetTheme,
        isAccentColor: color => /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color),
        adjustHexColor: function (hex, factor, isLighten = true) {
            hex = hex.replace('#', '');
            if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
            let r = parseInt(hex.substring(0, 2), 16);
            let g = parseInt(hex.substring(2, 4), 16);
            let b = parseInt(hex.substring(4, 6), 16);
            if (isLighten) {
                r = Math.floor(r + (255 - r) * factor);
                g = Math.floor(g + (255 - g) * factor);
                b = Math.floor(b + (255 - b) * factor);
            } else {
                r = Math.floor(r * (1 - factor));
                g = Math.floor(g * (1 - factor));
                b = Math.floor(b * (1 - factor));
            }
            return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase();
        },
        isNearWhite: function (hex, threshold = 240) {
            hex = hex.replace('#', '');
            let r = parseInt(hex.substring(0, 2), 16);
            let g = parseInt(hex.substring(2, 4), 16);
            let b = parseInt(hex.substring(4, 6), 16);
            return r > threshold && g > threshold && b > threshold;
        },
        applyCustomPalette(color) {
            const adjusted = this.isNearWhite(color) ? '#696969' : color;
            root.style.setProperty('--bg-color-blue', this.adjustHexColor(adjusted, 0.7));
            root.style.setProperty('--accentLightTint-blue', this.adjustHexColor(adjusted, 0.9));
            root.style.setProperty('--darkerColor-blue', this.adjustHexColor(adjusted, 0.3, false));
            root.style.setProperty('--darkColor-blue', adjusted);
            root.style.setProperty('--textColorDark-blue', this.adjustHexColor(adjusted, 0.8, false));
            root.style.setProperty('--whitishColor-blue', '#ffffff');
        }
    };
    applyWidgetTheme();

    if (window.ThemeHelpers.isAccentColor(storedCustomColor)) {
        window.ThemeHelpers.applyCustomPalette(storedCustomColor);
    } else if (storedTheme && storedTheme !== 'blue') {
        // --- Predefined theme (not blue, since blue is the CSS default) ---
        var isDarkMode = storedTheme === 'dark';
        var prefix = isDarkMode ? 'dark' : storedTheme;

        root.style.setProperty('--bg-color-blue', 'var(--bg-color-' + prefix + ')');
        root.style.setProperty('--accentLightTint-blue', 'var(--accentLightTint-' + prefix + ')');
        root.style.setProperty('--darkerColor-blue', 'var(--darkerColor-' + prefix + ')');
        root.style.setProperty('--darkColor-blue', 'var(--darkColor-' + prefix + ')');
        root.style.setProperty('--textColorDark-blue', 'var(--textColorDark-' + prefix + ')');

        if (!isDarkMode) {
            root.style.setProperty('--whitishColor-blue', 'var(--whitishColor-' + storedTheme + ')');
        }

        // Add black-theme class for the "dark" color preset
        if (isDarkMode) {
            root.classList.add('black-theme');
        }
    }
})();
