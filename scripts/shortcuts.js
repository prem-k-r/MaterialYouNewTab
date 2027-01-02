/*
 * Material You New Tab
 * Copyright (c) 2024-2027 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 */

// Icon helpers
const iconUtils = (() => {
    // Validates custom icon URL
    function isValidCustomIconUrl(url) {
        if (typeof url !== "string") return false;
        const trimmedUrl = url.trim();
        if (trimmedUrl.includes(" ")) return false;
        const lowercaseUrl = trimmedUrl.toLowerCase();
        return (
            lowercaseUrl.startsWith("data:image/") ||
            lowercaseUrl.startsWith("https://") ||
            lowercaseUrl.startsWith("http://")
        );
    }

    // Normalizes URLs to ensure they're valid
    function normalizeUrl(url) {
        url = url.trim();
        const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        // encodeURI re-encodes the "%" of existing escapes (%20 -> %2520) and the brackets of an IPv6 host, so undo that
        return encodeURI(withScheme)
            .replace(/%25([0-9a-f]{2})/gi, "%$1")
            .replace(/^(https?:\/\/(?:[^/?#@]*@)?)%5B([0-9a-f:.]*)%5D/i, "$1[$2]");
    }

    // Sanitizes raw SVG code, returns data URL or null if unsafe
    function sanitizeSvg(raw) {
        const trimmed = raw.trim();
        const normalized = trimmed
            .replace(/^<\?xml[\s\S]*?\?>\s*/i, "")
            .replace(/^<!doctype[\s\S]*?>\s*/i, "")
            .replace(/^<!--[\s\S]*?-->\s*/i, "");
        if (!normalized.toLowerCase().startsWith("<svg")) return null;

        const forbidden = [
            /<script[\s>]/i,                // <script> tags
            /\bon\w+\s*=/i,                 // event handlers: onload=, onclick=, onerror=, …
            /<iframe[\s>]/i,                // iframes
            /<foreignObject[\s>]/i,         // foreignObject (can embed HTML)
            /javascript\s*:/i,              // javascript: URIs
            /data:(?!image\/[a-z]+;base64,)[^"'\s]*/i, // non-image data URIs
        ];

        for (const pattern of forbidden) {
            if (pattern.test(normalized)) return null;
        }

        return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(normalized);
    }

    // Normalizes icon input: converts raw SVG code → data URL, passes URLs through
    function processIconInput(raw) {
        const trimmed = raw.trim();
        if (!trimmed) return { value: "", error: null };

        if (/<svg[\s>]/i.test(trimmed)) {
            const dataUrl = sanitizeSvg(trimmed);
            return { value: dataUrl ?? "", error: null };
        }

        return { value: trimmed, error: null };
    }

    // Validates the icon input field on blur
    function validateIconInput(input) {
        const raw = input.value.trim();
        if (!raw) return;

        if (/<svg[\s>]/i.test(raw)) {
            const { value } = processIconInput(raw);
            if (!value) {
                alertPrompt(getTranslation("invalidSvgMessage"));
                input.value = "";
            } else {
                input.value = value;
            }
        } else {
            if (!isValidCustomIconUrl(raw)) {
                alertPrompt(getTranslation("invalidIconUrlMessage"));
                input.value = "";
            }
        }
    }

    function alertIconTooLarge(byteSize, maxBytes) {
        const iconFileTooLargeMessage = getTranslation("iconFileTooLargeMessage");
        const fileSizeKB = localizeNumbers((byteSize / 1024).toFixed(1), currentLanguage);
        const maxSizeKB = localizeNumbers((maxBytes / 1024).toFixed(0), currentLanguage);
        alertPrompt(
            iconFileTooLargeMessage
                .replace("{size}", fileSizeKB)
                .replace("{max}", maxSizeKB)
        );
    }

    // Downscales and compresses an oversized raster icon to fit within maxBytes
    function downscaleIconDataUrl(dataUrl, maxBytes, maxSide = 128) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                if (!img.naturalWidth || !img.naturalHeight) {
                    reject(new Error("Invalid image dimensions"));
                    return;
                }
                const longest = Math.max(img.naturalWidth, img.naturalHeight);
                const scale = longest > maxSide ? maxSide / longest : 1;
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    resolve({ dataUrl, estimatedBytes: Math.round(dataUrl.length * 0.75) });
                    return;
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

                const maxDataUrlLen = Math.floor(maxBytes / 0.75);
                let lastEncoded = dataUrl;
                for (const quality of [0.88, 0.78, 0.65]) {
                    let encoded = canvas.toDataURL("image/webp", quality);
                    if (!encoded.startsWith("data:image/webp")) {
                        encoded = canvas.toDataURL("image/png");
                    }
                    lastEncoded = encoded;
                    if (encoded.length <= maxDataUrlLen) {
                        resolve({ dataUrl: encoded, estimatedBytes: Math.round(encoded.length * 0.75) });
                        return;
                    }
                    if (encoded.startsWith("data:image/png")) break;
                }
                resolve({ dataUrl: lastEncoded, estimatedBytes: Math.round(lastEncoded.length * 0.75) });
            };
            img.onerror = () => reject(new Error("Image decode failed"));
            img.src = dataUrl;
        });
    }

    // Reads an uploaded icon file, downscaling oversized raster images, or returns null (after alerting) if unusable
    async function readIconFile(file) {
        if (!file.type.startsWith("image/")) {
            const invalidFileTypeMessage = getTranslation("invalidFileTypeMessage");
            alertPrompt(invalidFileTypeMessage);
            return null;
        }

        const maxIconBytes = 100 * 1024;
        const canDownscale = file.type !== "image/svg+xml" && file.type !== "image/gif";
        if (!canDownscale && file.size > maxIconBytes) {
            alertIconTooLarge(file.size, maxIconBytes);
            return null;
        }

        try {
            if (file.type === "image/svg+xml") {
                const sanitized = sanitizeSvg(await file.text());
                if (!sanitized) {
                    alertPrompt(getTranslation("invalidSvgMessage"));
                    return null;
                }
                return sanitized;
            }

            const rawDataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(file);
            });

            if (canDownscale && file.size > maxIconBytes) {
                let result;
                try {
                    result = await downscaleIconDataUrl(rawDataUrl, maxIconBytes);
                } catch (decodeError) {
                    console.error("Failed to decode selected icon:", decodeError);
                    alertPrompt(getTranslation("invalidFileTypeMessage"));
                    return null;
                }
                const { dataUrl, estimatedBytes } = result;
                if (estimatedBytes > maxIconBytes) {
                    alertIconTooLarge(estimatedBytes, maxIconBytes);
                    return null;
                }
                return dataUrl;
            }

            return rawDataUrl;
        } catch (error) {
            console.error("Failed to read selected file:", error);
            return null;
        }
    }

    function setIconType(element, type) {
        element.setAttribute("data-icon-type", type);
        return element;
    }

    // <img> icons can't inherit CSS color, so bake the theme color in
    function getIconColor() {
        if (document.documentElement.classList.contains("black-theme")) return "#bfbfbf";
        return getComputedStyle(document.documentElement).getPropertyValue("--accentLightTint-blue").trim() || "#e2eeff";
    }

    function setLetterIcon(img, letter) {
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50">
                <text x="50%" y="58%" text-anchor="middle" dominant-baseline="middle"
                    font-size="30" font-family="Inter, Segoe UI, Arial, sans-serif" font-weight="700"
                    fill="${getIconColor()}">
                    ${letter.replace(/&/g, "&amp;").replace(/</g, "&lt;")}
                </text>
            </svg>
        `;

        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        img.dataset.letter = letter;
        setIconType(img, "letter");
    }

    // Saved SVGs keep currentColor; it's replaced only when drawn
    function setThemedSvgIcon(img, source) {
        // Keep any #fragment (e.g. #svgView) outside the decoded SVG
        const match = source.match(/^data:image\/svg\+xml(?:;charset=utf-8)?,([^#]*)(#.*)?$/is);
        if (!match) {
            img.src = source;
            return;
        }

        let svg;
        try {
            svg = decodeURIComponent(match[1]);
        } catch {
            img.src = source;
            return;
        }
        const themed = svg.replace(/\bcurrentColor\b/gi, getIconColor());
        if (themed === svg) {
            img.src = source;
            return;
        }

        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(themed) + (match[2] ?? "");
        img.dataset.svgSource = source;
    }

    // Redraw themed icons when the theme color on <html> changes
    let iconColor = getIconColor();
    new MutationObserver(() => {
        const color = getIconColor();
        if (color === iconColor) return;
        iconColor = color;

        document.querySelectorAll('img[data-icon-type="letter"]').forEach(img => {
            setLetterIcon(img, img.dataset.letter);
        });
        document.querySelectorAll('img[data-icon-type="custom"][data-svg-source]').forEach(img => {
            setThemedSvgIcon(img, img.dataset.svgSource);
        });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });

    // Gets the appropriate logo element for a given URL.
    // getPresetLogo(hostname) can return a custom element for known sites, or null.
    function getLogoHtml(name, url, customIcon = "", getPresetLogo = null) {
        let hostname;

        function getFallbackLetter() {
            if (name.trim()) return name.trim().charAt(0).toUpperCase();
            try {
                const host = new URL(normalizeUrl(url)).hostname.replace(/^www\./, "");
                return host.charAt(0).toUpperCase() || "?";
            } catch {
                return (url.trim()?.charAt(0) || "?").toUpperCase();
            }
        }

        function createLetterFallback() {
            const img = document.createElement("img");
            img.alt = "";
            setLetterIcon(img, getFallbackLetter());
            return img;
        }

        if (customIcon && isValidCustomIconUrl(customIcon)) {
            const customIconImg = document.createElement("img");
            setThemedSvgIcon(customIconImg, customIcon.trim());
            customIconImg.alt = "";
            customIconImg.referrerPolicy = "no-referrer";
            setIconType(customIconImg, "custom");
            customIconImg.addEventListener("error", () => {
                setLetterIcon(customIconImg, getFallbackLetter());
            }, { once: true });

            return customIconImg;
        }

        try {
            hostname = new URL(normalizeUrl(url)).hostname.replace(/^www\./, "");
        } catch (error) {
            return createLetterFallback();
        }

        const presetLogo = getPresetLogo?.(hostname);
        if (presetLogo) return presetLogo;

        // Fetch favicon from Google
        const img = document.createElement("img");

        img.src = `https://s2.googleusercontent.com/s2/favicons?domain_url=https://${hostname}&sz=256`;
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        setIconType(img, "default");
        img.addEventListener("error", () => {
            setLetterIcon(img, getFallbackLetter());
        }, { once: true });

        return img;
    }

    return { normalizeUrl, validateIconInput, readIconFile, setIconType, getLogoHtml };
})();

document.addEventListener("DOMContentLoaded", function () {
    // Constants
    const MAX_SHORTCUTS = 50;
    const PLACEHOLDER = {
        get name() { return getTranslation("shortcutDefaultName"); },
        url: "https://github.com/prem-k-r/MaterialYouNewTab",
        get inputName() { return getTranslation("shortcutInputName"); },
        get inputUrl() { return getTranslation("shortcutInputUrl"); },
        get inputIcon() { return getTranslation("shortcutInputIcon"); },
    };

    const { normalizeUrl, validateIconInput, getLogoHtml, setIconType, readIconFile } = iconUtils;

    // DOM Elements
    const dom = {
        shortcuts: document.getElementById("shortcuts-section"),
        shortcutsCheckbox: document.getElementById("shortcutsCheckbox"),
        shortcutsToggleField: document.getElementById("shortcutsToggleField"),
        shortcutsOptions: document.querySelector(".shortcutsOptions"),
        shortcutEditField: document.getElementById("shortcutEditField"),
        adaptiveIconField: document.getElementById("adaptiveIconField"),
        adaptiveIconToggle: document.getElementById("adaptiveIconToggle"),
        shortcutSettingsContainer: document.getElementById("shortcutList"),
        shortcutsContainer: document.getElementById("shortcutsContainer"),
        newShortcutButton: document.getElementById("newShortcutButton"),
        resetShortcutsButton: document.getElementById("resetButton"),
        mostVisitedField: document.getElementById("mostVisitedField"),
        mostVisitedCheckbox: document.getElementById("mostVisitedCheckbox"),
        mostVisitedOptions: document.querySelector(".mostVisitedOptions"),
        mostVisitedCountField: document.getElementById("mostVisitedCountField"),
        mostVisitedCount: document.getElementById("mostVisitedCount"),
        mostVisitedMinus: document.getElementById("mostVisitedMinus"),
        mostVisitedPlus: document.getElementById("mostVisitedPlus"),
    };

    const MOST_VISITED_KEY = "mostVisitedCheckboxState";
    const MOST_VISITED_COUNT_KEY = "mostVisitedCount";
    const MOST_VISITED_DEFAULT = 5;
    const MOST_VISITED_MIN = 1;
    const MOST_VISITED_MAX = 10;
    let mostVisitedLoadToken = 0;

    // Preset Data
    const presets = [
        {
            name: "YouTube",
            url: "youtube.com",
            domains: ["youtube.com", "m.youtube.com", "youtu.be"],
            svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" class="accentColor shortcutDarkColor"/><g style="transform: scale(0.6); transform-origin: center;"><path class="bgLightTint" id="darkLightTint" fill-rule="evenodd"
                    d="M23.498 6.186a3.02 3.02 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.02 3.02 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.02 3.02 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.02 3.02 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814M9.545 15.568V8.432L15.818 12z"/></g></svg>`
        },
        {
            name: "Gmail",
            url: "mail.google.com",
            domains: ["gmail.com", "mail.google.com"],
            svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="12" class="accentColor shortcutDarkColor"/><g style="transform: scale(0.58); transform-origin: center;"><path class="bgLightTint" id="darkLightTint" 
                    d="m8.606 13.6 3.396 2.323 3.274-2.259 7.338 7.24q-.29.095-.614.096H2c-.264 0-.516-.052-.747-.144zM24 7.652V19a2 2 0 0 1-.18.83l-7.193-7.097zM0 7.715l7.25 4.958-7.123 7.03A2.04 2.04 0 0 1 0 19ZM22 3a2 2 0 0 1 2 2v.704l-12.002 8.274L0 5.772V5a2 2 0 0 1 2-2Z"/></g></svg>`
        },
        {
            name: "Telegram",
            url: "web.telegram.org",
            domains: ["telegram.org", "t.me", "web.telegram.org"],
            svg: `<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path class="accentColor shortcutDarkColor"
                    d="M10 0C4.48 0 0 4.48 0 10s4.48 10 10 10 10-4.48 10-10S15.52 0 10 0Zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 0 0-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38Z"/></svg>`
        },
        {
            name: "WhatsApp",
            url: "web.whatsapp.com",
            domains: ["whatsapp.com", "web.whatsapp.com", "api.whatsapp.com"],
            svg: `<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path class="accentColor shortcutDarkColor"
                    d="M10 0c5.523 0 10 4.477 10 10s-4.477 10-10 10a9.953 9.953 0 0 1-5.03-1.355L.004 20l1.352-4.968A9.953 9.953 0 0 1 0 10C0 4.477 4.477 0 10 0ZM6.592 5.3l-.2.008a.961.961 0 0 0-.372.1 1.293 1.293 0 0 0-.294.228c-.12.113-.188.211-.261.306a2.73 2.73 0 0 0-.566 1.678c.002.49.13.967.33 1.413.409.902 1.082 1.857 1.97 2.742.214.213.424.427.65.626a9.448 9.448 0 0 0 3.84 2.046l.568.087c.185.01.37-.004.556-.013a1.99 1.99 0 0 0 .833-.231c.131-.067.259-.14.383-.22 0 0 .043-.028.125-.09.135-.1.218-.171.33-.288.083-.086.155-.187.21-.302.078-.163.156-.474.188-.733.024-.198.017-.306.014-.373-.004-.107-.093-.218-.19-.265l-.582-.261s-.87-.379-1.402-.621a.497.497 0 0 0-.176-.041.482.482 0 0 0-.378.127c-.005-.002-.072.055-.795.931a.35.35 0 0 1-.368.13 1.432 1.432 0 0 1-.191-.066c-.124-.052-.167-.072-.252-.108a6.028 6.028 0 0 1-1.575-1.003c-.126-.11-.243-.23-.363-.346a6.298 6.298 0 0 1-1.02-1.268l-.059-.095a.923.923 0 0 1-.102-.205c-.038-.147.061-.265.061-.265s.243-.266.356-.41c.11-.14.203-.276.263-.373.118-.19.155-.385.093-.536-.28-.684-.57-1.365-.868-2.041-.059-.134-.234-.23-.393-.249a4.439 4.439 0 0 0-.162-.016 3.385 3.385 0 0 0-.403.004l.201-.008.001.001Z"/></svg>`
        },
        {
            name: "Twitter",
            url: "x.com",
            domains: ["twitter.com", "x.com"],
            svg: `<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path class="accentColor shortcutDarkColor"
                    d="M10 0c5.529 0 10 4.471 10 10s-4.471 10-10 10S0 15.529 0 10 4.471 0 10 0ZM8.171 15.271c4.429 0 6.858-3.671 6.858-6.857V8.1a4.783 4.783 0 0 0 1.2-1.257c-.429.186-.9.314-1.386.386.5-.3.886-.772 1.057-1.329a5.215 5.215 0 0 1-1.529.586 2.405 2.405 0 0 0-1.757-.757A2.42 2.42 0 0 0 10.2 8.143c0 .186.014.371.071.543-2-.1-3.785-1.057-4.971-2.515-.2.358-.329.772-.329 1.215 0 .828.429 1.571 1.072 2-.4 0-.772-.115-1.086-.3v.028c0 1.172.829 2.143 1.929 2.372a2.3 2.3 0 0 1-.629.085c-.157 0-.3-.014-.457-.042.3.957 1.2 1.657 2.243 1.671a4.883 4.883 0 0 1-3 1.029c-.2 0-.386 0-.572-.029a6.765 6.765 0 0 0 3.686 1.086"/></svg>`
        },
        {
            name: "Discord",
            url: "discord.com/app",
            domains: ["discord.com", "discord.gg", "discordapp.com"],
            svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="12" class="accentColor shortcutDarkColor"/><g style="transform: scale(0.75); transform-origin: center;"><path class="bgLightTint" id="darkLightTint"
                    d="M19.303 5.337A17.3 17.3 0 0 0 14.963 4c-.191.329-.403.775-.552 1.125a16.6 16.6 0 0 0-4.808 0C9.454 4.775 9.23 4.329 9.05 4a17 17 0 0 0-4.342 1.337C1.961 9.391 1.218 13.35 1.59 17.255a17.7 17.7 0 0 0 5.318 2.664 13 13 0 0 0 1.136-1.836c-.627-.234-1.22-.52-1.794-.86.149-.106.297-.223.435-.34 3.46 1.582 7.207 1.582 10.624 0 .149.117.287.234.435.34-.573.34-1.167.626-1.793.86a13 13 0 0 0 1.135 1.836 17.6 17.6 0 0 0 5.318-2.664c.457-4.52-.722-8.448-3.1-11.918M8.52 14.846c-1.04 0-1.889-.945-1.889-2.101s.828-2.102 1.89-2.102c1.05 0 1.91.945 1.888 2.102 0 1.156-.838 2.1-1.889 2.1m6.974 0c-1.04 0-1.89-.945-1.89-2.101s.828-2.102 1.89-2.102c1.05 0 1.91.945 1.889 2.102 0 1.156-.828 2.1-1.89 2.1"/></g></svg>`
        }
    ];

    // Cache for shortcuts data
    let shortcutsCache = [];
    const groupsKey = "shortcutGroups";
    let shortcutGroups = readShortcutGroups();
    const groupsList = document.getElementById("shortcutGroupsList");
    const groupForm = document.getElementById("newShortcutGroup");
    const groupNameInput = document.getElementById("shortcutGroupName");
    const groupDialog = document.getElementById("shortcutGroupDialog");
    const groupTitle = document.getElementById("shortcutGroupTitle");
    const groupItems = document.getElementById("shortcutGroupItems");

    // Initialization
    loadSettings();
    setupEventListeners();
    loadShortcuts();
    setupDragAndDrop();
    renderShortcutGroupSettings();

    function readShortcutGroups() {
        try {
            const saved = JSON.parse(localStorage.getItem(groupsKey));
            return Array.isArray(saved) ? saved.filter(group =>
                typeof group?.id === "string" && group.id && typeof group.name === "string" && group.name.trim()
            ) : [];
        } catch {
            return [];
        }
    }

    function saveShortcutGroups(groups) {
        try {
            localStorage.setItem(groupsKey, JSON.stringify(groups));
            shortcutGroups = groups;
            return true;
        } catch (error) {
            console.error("Could not save shortcut groups:", error);
            alertPrompt(getTranslation("shortcutGroupSaveError"));
            return false;
        }
    }

    function updateShortcutGroupSelect(entry, groupId = entry.querySelector(".shortcutGroupSelect").value) {
        const select = entry.querySelector(".shortcutGroupSelect");
        const name = entry.querySelector(".shortcutName").value;
        select.setAttribute("aria-label", getTranslation("shortcutGroupAssignment").replace("{shortcut}", () => name));
        select.replaceChildren(
            new Option(getTranslation("shortcutGroupUngrouped"), ""),
            ...shortcutGroups.map(group => new Option(group.name, group.id))
        );
        select.value = shortcutGroups.some(group => group.id === groupId) ? groupId : "";
        select.hidden = shortcutGroups.length === 0;
    }

    function refreshShortcutGroupSelects() {
        dom.shortcutSettingsContainer.querySelectorAll(".shortcutSettingsEntry").forEach(entry => updateShortcutGroupSelect(entry));
    }

    function renderShortcutGroupSettings() {
        const nameLabel = getTranslation("shortcutGroupName");
        const iconLabel = getTranslation("shortcutGroupIcon");
        groupNameInput.placeholder = nameLabel;
        groupNameInput.setAttribute("aria-label", nameLabel);
        groupsList.replaceChildren();

        shortcutGroups.forEach(group => {
            const row = document.createElement("div");
            row.className = "shortcutGroupSettingsRow";
            const name = document.createElement("input");
            name.value = group.name;
            name.maxLength = groupNameInput.maxLength;
            name.setAttribute("aria-label", nameLabel);

            const icon = document.createElement("input");
            icon.value = typeof group.icon === "string" ? group.icon : "";
            icon.placeholder = iconLabel;
            icon.setAttribute("aria-label", iconLabel);

            const label = document.createElement("label");
            const showName = document.createElement("input");
            showName.type = "checkbox";
            showName.checked = group.showName !== false;
            label.append(showName, getTranslation("shortcutGroupShowName"));

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "uploadButton";
            remove.textContent = getTranslation("shortcutGroupDelete");
            remove.addEventListener("click", () => deleteShortcutGroup(group.id));

            const update = changes => {
                refreshStoredShortcuts();
                const current = shortcutGroups.find(item => item.id === group.id);
                if (!current) return;

                // Only replace the edited field; another tab may have changed the others.
                const next = { ...current, ...changes };
                next.name = next.name.trim() || current.name;
                name.value = next.name;
                if (!saveShortcutGroups(shortcutGroups.map(item => item.id === group.id ? next : item))) {
                    name.value = current.name;
                    icon.value = current.icon || "";
                    showName.checked = current.showName !== false;
                    return;
                }
                if (!row.isConnected) renderShortcutGroupSettings();
                refreshShortcutGroupSelects();
                renderAllShortcuts();
            };
            name.addEventListener("change", () => update({ name: name.value }));
            icon.addEventListener("change", () => {
                validateIconInput(icon);
                update({ icon: icon.value.trim() });
            });
            showName.addEventListener("change", () => update({ showName: showName.checked }));
            row.append(name, icon, label, remove);
            groupsList.append(row);
        });
    }

    async function deleteShortcutGroup(groupId) {
        const group = shortcutGroups.find(item => item.id === groupId);
        if (!group || !(await confirmPrompt(getTranslation("shortcutGroupDeleteConfirm").replace("{group}", () => group.name)))) {
            return;
        }
        // Assignments and groups can both change while the confirmation is open.
        refreshStoredShortcuts();
        if (!shortcutGroups.some(item => item.id === groupId)) return;
        if (!saveShortcutGroups(shortcutGroups.filter(item => item.id !== groupId))) return;
        shortcutsCache.forEach((item, index) => {
            if (item.groupId === groupId) {
                item.groupId = "";
                localStorage.removeItem(`shortcutGroup${index}`);
            }
        });
        refreshShortcutGroupSelects();
        renderShortcutGroupSettings();
        renderAllShortcuts();
    }

    // Loads all settings from localStorage and applies them
    function loadSettings() {
        loadCheckboxState("shortcutsCheckboxState", dom.shortcutsCheckbox);
        loadCheckboxState("adaptiveIconToggle", dom.adaptiveIconToggle);
        loadCheckboxState(MOST_VISITED_KEY, dom.mostVisitedCheckbox, false);
        loadActiveStatus("shortcutEditField", dom.shortcutEditField);
        loadActiveStatus("adaptiveIconField", dom.adaptiveIconField);
        loadDisplayStatus("shortcutsDisplayStatus", dom.shortcuts);

        updateDockVisibility();
        updateMostVisitedUI(true);

        // Apply adaptive icon style if enabled
        syncAdaptiveIconsClass(dom.adaptiveIconToggle.checked);
    }

    function syncAdaptiveIconsClass(enabled) {
        const targets = [
            dom.shortcutsContainer,
            groupItems,
            document.getElementById("aiToolsCont"),
            document.getElementById("aiToolsSettingsModal"),
        ];
        targets.forEach(el => {
            if (el) el.classList.toggle("adaptive-icons", Boolean(enabled));
        });
    }

    // Sets up all event listeners
    function setupEventListeners() {
        // Checkbox events
        dom.shortcutsCheckbox.addEventListener("change", handleShortcutsToggle);
        dom.adaptiveIconToggle.addEventListener("change", handleAdaptiveIconToggle);
        dom.mostVisitedCheckbox?.addEventListener("change", handleMostVisitedToggle);
        dom.mostVisitedMinus?.addEventListener("click", () => setMostVisitedCount(getMostVisitedCount() - 1));
        dom.mostVisitedPlus?.addEventListener("click", () => setMostVisitedCount(getMostVisitedCount() + 1));

        // Button events
        dom.newShortcutButton.addEventListener("click", handleNewShortcutClick);
        dom.resetShortcutsButton.addEventListener("click", resetShortcuts);
        groupForm.addEventListener("submit", event => {
            event.preventDefault();
            const name = groupNameInput.value.trim();
            if (!name) return;
            refreshStoredShortcuts();
            if (!saveShortcutGroups([...shortcutGroups, { id: crypto.randomUUID(), name, icon: "", showName: true }])) return;
            groupForm.reset();
            renderShortcutGroupSettings();
            refreshShortcutGroupSelects();
            groupNameInput.focus();
        });
        document.getElementById("languageSelector").addEventListener("change", () => {
            renderShortcutGroupSettings();
            refreshShortcutGroupSelects();
        });
    }

    // Handles the new shortcut button click with animation and focus
    let focusTimeoutId;
    function handleNewShortcutClick() {
        if (!addNewShortcut()) return;

        // Scroll to the new shortcut and focus on the URL input
        const allEntries = document.querySelectorAll(".shortcutSettingsEntry");
        const lastEntry = allEntries[allEntries.length - 1];
        const urlInput = lastEntry.querySelector("input.URL");

        urlInput.scrollIntoView({ behavior: "smooth", block: "center" });

        clearTimeout(focusTimeoutId);
        const modalContainer = document.getElementById("prompt-modal-container");
        focusTimeoutId = setTimeout(() => {
            if (modalContainer?.style.display !== "flex")
                urlInput.focus();
        }, 800);
    }

    // Loads shortcuts from localStorage or uses presets if none exist
    function readShortcuts() {
        const amount = localStorage.getItem("shortcutAmount") || presets.length;
        const items = [];
        for (let i = 0; i < amount; i++) {
            const name = localStorage.getItem(`shortcutName${i}`) ?? (presets[i] ? presets[i].name : PLACEHOLDER.name);
            const url = localStorage.getItem(`shortcutURL${i}`) || (presets[i] ? presets[i].url : PLACEHOLDER.url);
            const icon = localStorage.getItem(`shortcutIcon${i}`) || "";
            const savedGroup = localStorage.getItem(`shortcutGroup${i}`);
            const groupId = shortcutGroups.some(group => group.id === savedGroup) ? savedGroup : "";

            items.push({ name, url, icon, groupId });
        }
        return items;
    }

    function renderShortcutEntries() {
        dom.shortcutSettingsContainer.replaceChildren(...shortcutsCache.map((item, index) =>
            createShortcutEntry(item.name, item.url, item.icon, shortcutsCache.length === 1, index, item.groupId)
        ));
        dom.newShortcutButton.classList.toggle("inactive", shortcutsCache.length >= MAX_SHORTCUTS);
    }

    function loadShortcuts(items = readShortcuts()) {
        shortcutsCache = items;
        renderShortcutEntries();
        renderAllShortcuts();
    }

    // Creates a shortcut entry element for the settings panel
    function createShortcutEntry(name, url, iconUrl, deleteInactive, index, groupId = "") {
        const entry = document.createElement("div");
        entry.className = "shortcutSettingsEntry";
        entry.draggable = true;
        entry._index = index;

        entry.innerHTML = `
            <div class="grip-container" draggable="true">
                <svg stroke="currentColor" width="18" height="18" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5">
                    <circle cy="2" cx="5.5" r=".75"/>
                    <circle cy="8" cx="5.5" r=".75"/>
                    <circle cy="14" cx="5.5" r=".75"/>
                    <circle cy="2" cx="10.5" r=".75"/>
                    <circle cy="8" cx="10.5" r=".75"/>
                    <circle cy="14" cx="10.5" r=".75"/>
                </svg>
            </div>
            <div class="shortcutInputGroup">
                <input class="shortcutName" placeholder="${PLACEHOLDER.inputName}" value="${escapeHtml(name)}">
                <div class="shortcutInputRow">
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39"/></svg>
                    <input class="URL" placeholder="${PLACEHOLDER.inputUrl}" value="${escapeHtml(url)}">
                </div>
                <div class="shortcutInputRow">
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"><path fill="currentColor" d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2M8.5 13.5l2.5 3.01L14.5 12l4.5 6H5z"/></svg>
                    <input class="iconURL" placeholder="${PLACEHOLDER.inputIcon}" value="${escapeHtml(iconUrl || "")}">
                </div>
                <select class="shortcutGroupSelect" hidden></select>
            </div>
            <div class="shortcutActions">
                <button type="button" class="uploadCustomIconButton has-tooltip">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                        <path d="M12 3.5a.89.89 0 0 0-.641.27l-3.57 3.571a.895.895 0 0 0 1.265 1.265l2.051-2.051v8.577a.895.895 0 1 0 1.79 0V6.555l2.051 2.051a.895.895 0 0 0 1.266-1.265l-3.57-3.57A.91.91 0 0 0 12 3.5m-6.263 9.842c-.494 0-.895.4-.895.895v3.579A2.7 2.7 0 0 0 7.526 20.5h8.948a2.7 2.7 0 0 0 2.684-2.684v-3.58a.895.895 0 1 0-1.79 0v3.58c0 .505-.39.895-.894.895H7.526a.88.88 0 0 1-.894-.895v-3.58c0-.493-.401-.894-.895-.894"/>
                    </svg>
                </button>
                <input type="file" class="iconFileInput" accept="image/*" hidden>
                <div class="shortcutDelete">
                    <button class="has-tooltip ${deleteInactive ? 'inactive' : ''}">
                        <svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24">
                            <path d="M7.8 20.4q-.742 0-1.271-.529Q6 19.343 6 18.6v-12h-.3q-.383 0-.641-.257-.259-.258-.259-.638t.259-.643Q5.317 4.8 5.7 4.8h3.9v-.3q0-.383.259-.641.258-.259.641-.259h3q.383 0 .641.259.259.258.259.641v.3h3.9q.383 0 .641.257.259.257.259.638 0 .38-.259.643-.258.262-.641.262H18v11.99q0 .76-.529 1.285-.529.525-1.271.525Zm8.4-13.8H7.8v12h8.4zm-5.705 10.2q.38 0 .643-.259.262-.259.262-.641V9.3q0-.383-.257-.641-.258-.259-.638-.259t-.643.259Q9.6 8.917 9.6 9.3v6.6q0 .383.257.641.258.259.638.259Zm3 0q.38 0 .643-.259.262-.259.262-.641V9.3q0-.383-.257-.641-.258-.259-.638-.259t-.643.259q-.262.258-.262.641v6.6q0 .383.257.641.258.259.638.259ZM7.8 6.6v12z"/>
                        </svg>
                    </button>
                </div>
            </div>
        `;

        const inputs = {
            name: entry.querySelector(".shortcutName"),
            url: entry.querySelector(".URL"),
            icon: entry.querySelector(".iconURL")
        };
        const uploadButton = entry.querySelector(".uploadCustomIconButton");
        const fileInput = entry.querySelector(".iconFileInput");
        const deleteBtn = entry.querySelector(".shortcutDelete button");
        const groupSelect = entry.querySelector(".shortcutGroupSelect");

        attachInputListeners(inputs, entry);
        updateShortcutGroupSelect(entry, groupId);
        groupSelect.addEventListener("change", () => {
            saveShortcut(entry, "groupId", groupSelect.value);
        });

        // Tooltip and accessible name
        [[uploadButton, "uploadIcon"], [deleteBtn, "deleteShortcut"]].forEach(([button, key]) => {
            const text = getTranslation(key);
            button.dataset.tooltip = text;
            button.setAttribute("aria-label", text);
        });

        uploadButton.addEventListener("click", () => fileInput.click());
        fileInput.addEventListener("change", async e => {
            const selectedFile = e.target.files?.[0];
            if (!selectedFile) return;

            const iconValue = await readIconFile(selectedFile);
            fileInput.value = "";
            if (iconValue === null) return;

            inputs.icon.value = iconValue;
            saveShortcut(entry, "icon", iconValue);
        });

        deleteBtn.addEventListener("click", () => deleteShortcut(entry));

        return entry;
    }

    function createShortcutElement(name, url, icon, index) {
        const normalizedUrl = normalizeUrl(url);

        const shortcut = document.createElement("div");
        shortcut.className = "shortcuts";
        shortcut._index = index;

        const link = document.createElement("a");
        link.href = normalizedUrl;

        if (index < 9) {
            link.dataset.shortcut = index + 1;
        }

        const logoContainer = document.createElement("div");
        logoContainer.className = "shortcutLogoContainer";

        const logo = getLogoHtml(name, normalizedUrl, icon, getPresetLogo);
        if (logo) logoContainer.appendChild(logo);

        const span = document.createElement("span");
        span.className = "shortcut-name";
        span.textContent = name;

        link.appendChild(logoContainer);
        link.appendChild(span);
        shortcut.appendChild(link);

        return shortcut;
    }

    // Escapes HTML to prevent XSS
    function escapeHtml(unsafe) {
        return unsafe.replace(/[&<>"']/g, match => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
        }[match]));
    }

    // Shortcut-specific logos (GitHub and presets), used by getLogoHtml
    function getPresetLogo(hostname) {
        // GitHub shortcut
        if (hostname === "github.com") {
            const img = document.createElement("img");
            img.src = "./svgs/github-shortcut.svg";
            img.alt = "";
            setIconType(img, "default");
            return img;
        }

        // Check presets for matching domain
        const preset = presets.find(p => p.domains.includes(hostname));
        if (preset) {
            const wrapper = document.createElement("div");
            wrapper.innerHTML = preset.svg;
            const svgElement = wrapper.firstElementChild;
            setIconType(svgElement, "default");
            return svgElement;
        }

        return null;
    }

    // Attaches event listeners to shortcut input fields
    function attachInputListeners(inputs, entry) {
        for (const [field, input] of Object.entries(inputs)) {
            input.addEventListener("blur", () => {
                if (field === "icon") validateIconInput(input);
                saveShortcut(entry, field, input.value);
            });
            input.addEventListener("focus", e => e.target.select());
        }

        inputs.name.addEventListener("keydown", e => e.key === "Enter" && inputs.url.focus());
        inputs.url.addEventListener("keydown", e => e.key === "Enter" && inputs.icon.focus());
        inputs.icon.addEventListener("keydown", e => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            e.stopPropagation();
            e.target.blur();
        });
    }

    // Drag and drop functionality for reordering shortcuts
    function setupDragAndDrop() {
        let draggedElement = null;
        let autoScrollInterval = null;
        let dragOffset = { x: 0, y: 0 };
        let isReordering = false;
        let pendingReorder = false;
        let isDragging = false;

        // Cache element positions for smooth gliding animation
        function cachePositions() {
            const map = new Map();
            const entries = dom.shortcutSettingsContainer.querySelectorAll(".shortcutSettingsEntry");
            for (const el of entries) {
                map.set(el, el.getBoundingClientRect().top);
            }
            return map;
        }

        // Animate smooth gliding effect for sibling elements
        function animateGlide(oldPositions) {
            const entries = [...dom.shortcutSettingsContainer.children];
            const newPositions = new Map();

            // Batch read
            entries.forEach(el => {
                if (el !== draggedElement) {
                    newPositions.set(el, el.getBoundingClientRect().top);
                }
            });

            // Batch write
            entries.forEach(el => {
                if (el === draggedElement) return;
                const oldTop = oldPositions.get(el);
                const newTop = newPositions.get(el);
                if (oldTop !== undefined && newTop !== undefined) {
                    const delta = oldTop - newTop;
                    if (delta !== 0) {
                        el.style.transition = "none";
                        el.style.transform = `translateY(${delta}px)`;
                        requestAnimationFrame(() => {
                            el.style.transition = "transform 300ms cubic-bezier(0.4, 0, 0.2, 1)";
                            el.style.transform = "none";
                        });
                    }
                }
            });
        }

        // Auto-scroll functionality
        function handleAutoScroll(clientY) {
            const container = dom.shortcutSettingsContainer;
            const containerRect = container.getBoundingClientRect();
            const scrollThreshold = 50; // pixels from edge to trigger scroll
            const scrollSpeed = 5; // pixels per frame

            // Clear existing interval
            if (autoScrollInterval) {
                clearInterval(autoScrollInterval);
                autoScrollInterval = null;
            }

            // Check if we need to scroll up
            if (clientY - containerRect.top < scrollThreshold && container.scrollTop > 0) {
                autoScrollInterval = setInterval(() => {
                    container.scrollTop = Math.max(0, container.scrollTop - scrollSpeed);
                }, 16); // ~60fps
            }
            // Check if we need to scroll down
            else if (containerRect.bottom - clientY < scrollThreshold &&
                container.scrollTop < container.scrollHeight - container.clientHeight) {
                autoScrollInterval = setInterval(() => {
                    const maxScroll = container.scrollHeight - container.clientHeight;
                    container.scrollTop = Math.min(maxScroll, container.scrollTop + scrollSpeed);
                }, 16); // ~60fps
            }
        }

        // Stop auto-scroll
        function stopAutoScroll() {
            if (autoScrollInterval) {
                clearInterval(autoScrollInterval);
                autoScrollInterval = null;
            }
        }

        // Helper function for drag and drop with cached rect
        let dragElementsCache = [];
        let cacheTimestamp = 0;

        function getSortedElements() {
            const now = Date.now();
            // Cache for 16ms (one frame) to avoid repeated getBoundingClientRect calls
            if (now - cacheTimestamp < 16) {
                return dragElementsCache;
            }

            dragElementsCache = [...dom.shortcutSettingsContainer.querySelectorAll(".shortcutSettingsEntry:not(.dragging)")]
                .map(el => ({
                    element: el,
                    rect: el.getBoundingClientRect()
                }));
            cacheTimestamp = now;
            return dragElementsCache;
        }

        function getDragAfterElement(y) {
            const elements = getSortedElements();
            let low = 0, high = elements.length - 1;

            while (low <= high) {
                const mid = (low + high) >>> 1;
                const middleY = elements[mid].rect.top + elements[mid].rect.height / 2;
                y < middleY ? (high = mid - 1) : (low = mid + 1);
            }

            return elements[low]?.element || null;
        }

        // Insert element with smooth animation
        function insertElementWithAnimation(element, targetElement, insertBefore = true) {
            const oldPositions = cachePositions();
            const container = dom.shortcutSettingsContainer;

            // Perform DOM insertion
            if (targetElement) {
                if (insertBefore) {
                    // Insert before target element
                    container.insertBefore(element, targetElement);
                } else {
                    // Insert after target element
                    container.insertBefore(element, targetElement.nextSibling);
                }
            } else {
                // Append to end if no target element
                container.appendChild(element);
            }

            animateGlide(oldPositions);
            pendingReorder = true;
        }

        // Common drag logic for both mouse and touch
        function handleDragMove(clientX, clientY) {
            if (!isReordering || !draggedElement) return;

            // Handle auto-scroll
            handleAutoScroll(clientY);

            const afterElement = getDragAfterElement(clientY);

            // Add null/undefined check
            if (afterElement === null || afterElement === undefined) {
                // Move to end
                insertElementWithAnimation(draggedElement, null, false);
                return;
            }

            // Check if we need to reorder
            if (afterElement && afterElement !== draggedElement) {
                // Only move if it's actually a different position
                if (afterElement.previousSibling !== draggedElement) {
                    insertElementWithAnimation(draggedElement, afterElement, true);
                }
            } else if (!afterElement) {
                // Move to end if no after element
                const lastElement = dom.shortcutSettingsContainer.lastElementChild;
                if (lastElement && lastElement !== draggedElement) {
                    insertElementWithAnimation(draggedElement, null, false);
                }
            }
        }

        // Common cleanup logic
        function cleanup() {
            stopAutoScroll();

            // Remove CSS classes
            if (draggedElement) {
                draggedElement.classList.remove("dragging");
            }

            // A stale reorder would write the same outdated rows as a stale deletion.
            if (pendingReorder && !refreshStoredShortcuts()) saveShortcutOrder();
            pendingReorder = false;

            // Reset state
            dom.shortcutSettingsContainer.classList.remove("dragging-ongoing");
            isReordering = false;
            isDragging = false;
            draggedElement = null;
        }

        // ==== MOUSE EVENTS ====
        dom.shortcutSettingsContainer.addEventListener("dragstart", e => {
            const item = e.target.closest(".shortcutSettingsEntry");
            if (item) {
                isReordering = true;
                draggedElement = item;

                // Calculate drag offset
                const rect = item.getBoundingClientRect();
                dragOffset.x = e.clientX - rect.left;
                dragOffset.y = e.clientY - rect.top;

                dom.shortcutSettingsContainer.classList.add("dragging-ongoing");

                // Add CSS classes for styling
                setTimeout(() => {
                    item.classList.add("dragging");
                }, 0);

                e.dataTransfer.effectAllowed = "move";
            }
        });

        dom.shortcutSettingsContainer.addEventListener("dragover", e => {
            e.preventDefault();
            handleDragMove(e.clientX, e.clientY);
        });

        dom.shortcutSettingsContainer.addEventListener("dragend", e => {
            if (!isReordering || !draggedElement) return;
            cleanup();
        });

        // Global event listeners for cleanup
        document.addEventListener("dragend", () => {
            if (isReordering) {
                cleanup();
            }
        });

        // Handle window blur for cleanup
        window.addEventListener("blur", () => {
            if (isReordering || isDragging) {
                cleanup();
            }
        });
    }

    function readShortcutEntry(entry) {
        return {
            name: entry.querySelector(".shortcutName").value,
            url: entry.querySelector(".URL").value,
            icon: entry.querySelector(".iconURL").value,
            groupId: entry.querySelector(".shortcutGroupSelect").value
        };
    }

    // A reorder or deletion can overwrite several slots before a later write fails.
    function persistShortcuts(next) {
        const changes = new Map();
        if (next.length !== shortcutsCache.length) changes.set("shortcutAmount", String(next.length));
        for (let index = 0; index < Math.max(next.length, shortcutsCache.length); index++) {
            const item = next[index];
            if (item === shortcutsCache[index]) continue;
            changes.set(`shortcutName${index}`, item?.name ?? null);
            changes.set(`shortcutURL${index}`, item?.url ?? null);
            changes.set(`shortcutIcon${index}`, item?.icon ?? null);
            changes.set(`shortcutGroup${index}`, item?.groupId || null);
        }

        const previous = new Map();
        try {
            for (const [key, value] of changes) {
                const old = localStorage.getItem(key);
                if (old === value) continue;
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
                previous.set(key, old);
            }
        } catch (error) {
            // Free the space taken by partial writes before restoring the original values.
            for (const key of previous.keys()) localStorage.removeItem(key);
            for (const [key, value] of previous) {
                if (value !== null) localStorage.setItem(key, value);
            }
            renderShortcutEntries();
            console.error("Could not save shortcuts:", error);
            alertPrompt(getTranslation("shortcutSaveError"));
            return false;
        }
        shortcutsCache = next;
        return true;
    }

    function saveShortcutOrder() {
        const entries = dom.shortcutSettingsContainer.querySelectorAll(".shortcutSettingsEntry");
        const newOrder = Array.from(entries, readShortcutEntry);
        if (hasOrderChanged(newOrder) && !persistShortcuts(newOrder)) return false;
        entries.forEach((entry, index) => {
            entry._index = index;
        });
        renderAllShortcuts();
        return true;
    }

    // Checks if the shortcut order has changed
    function hasOrderChanged(newOrder) {
        if (newOrder.length !== shortcutsCache.length) return true;

        return newOrder.some((item, index) => {
            const cached = shortcutsCache[index];
            return item.name !== cached.name || item.url !== cached.url ||
                (item.icon || "") !== (cached.icon || "") || item.groupId !== cached.groupId;
        });
    }

    function createShortcutGroupTile(group, index) {
        const tile = document.createElement("div");
        tile.className = "shortcuts shortcutGroupTile";
        tile.classList.toggle("shortcutGroupNamed", group.showName !== false);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "shortcutGroupButton";
        button.setAttribute("aria-label", group.name);
        button.setAttribute("aria-haspopup", "dialog");
        if (index < 9) button.dataset.shortcut = index + 1;

        const icon = document.createElement("span");
        icon.className = "shortcutLogoContainer";
        if (group.icon) {
            icon.append(getLogoHtml(group.name, "", group.icon));
        } else {
            icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z"/></svg>';
        }
        const name = document.createElement("span");
        name.className = "shortcut-name";
        name.textContent = group.name;
        button.append(icon, name);
        button.addEventListener("click", () => {
            groupTitle.textContent = group.name;
            groupItems.replaceChildren(...shortcutsCache
                .filter(item => item.groupId === group.id)
                .map((item, position) => createShortcutElement(item.name, item.url, item.icon, position)));
            groupDialog.showModal();
        });
        tile.append(button);
        return tile;
    }

    // A group takes the dock position of its first member.
    function renderAllShortcuts() {
        if (groupDialog.open) groupDialog.close();
        dom.shortcutsContainer.replaceChildren();
        if (dom.shortcutsCheckbox.checked) {
            const fragment = document.createDocumentFragment();
            const groups = new Map(shortcutGroups.map(group => [group.id, group]));
            const rendered = new Set();
            shortcutsCache.forEach(item => {
                const group = groups.get(item.groupId);
                const index = fragment.childElementCount;
                if (!group) {
                    fragment.append(createShortcutElement(item.name, item.url, item.icon, index));
                } else if (!rendered.has(group.id)) {
                    rendered.add(group.id);
                    fragment.append(createShortcutGroupTile(group, index));
                }
            });
            dom.shortcutsContainer.appendChild(fragment);
        }
        loadMostVisitedShortcuts();
    }

    function updateDockVisibility() {
        const dockVisible = dom.shortcutsCheckbox.checked || Boolean(dom.mostVisitedCheckbox?.checked);
        dom.shortcuts.style.display = dockVisible ? "flex" : "none";
        saveDisplayStatus("shortcutsDisplayStatus", dockVisible ? "flex" : "none");

        const aiToolsVisible = Boolean(document.getElementById("aiToolsCheckbox")?.checked);
        const adaptiveFieldActive = dockVisible || aiToolsVisible;
        dom.adaptiveIconField.classList.toggle("inactive", !adaptiveFieldActive);
        saveActiveStatus("adaptiveIconField", adaptiveFieldActive ? "active" : "inactive");
    }

    // ---- Most Visited Sites ----
    function getMostVisitedCount() {
        const n = parseInt(localStorage.getItem(MOST_VISITED_COUNT_KEY), 10);
        if (!Number.isFinite(n)) return MOST_VISITED_DEFAULT;
        return Math.min(MOST_VISITED_MAX, Math.max(MOST_VISITED_MIN, n));
    }

    function toggleOptionsVisibility(container, show) {
        if (!container) return;
        container.classList.toggle("not-applicable", !show);
        container.inert = !show;
    }

    function updateMostVisitedUI() {
        if (!dom.mostVisitedCount || !dom.mostVisitedCheckbox) return;
        const count = getMostVisitedCount();
        const shortcutsOn = dom.shortcutsCheckbox.checked;
        const mvOn = dom.mostVisitedCheckbox.checked;

        dom.mostVisitedCount.textContent = localizeNumbers(String(count), currentLanguage);
        dom.mostVisitedMinus.disabled = !mvOn || count <= MOST_VISITED_MIN;
        dom.mostVisitedPlus.disabled = !mvOn || count >= MOST_VISITED_MAX;
        toggleOptionsVisibility(dom.shortcutsOptions, shortcutsOn);
        toggleOptionsVisibility(dom.mostVisitedOptions, mvOn);
    }

    function setMostVisitedCount(count) {
        if (!dom.mostVisitedCheckbox.checked) return;
        const clamped = Math.min(MOST_VISITED_MAX, Math.max(MOST_VISITED_MIN, count));
        localStorage.setItem(MOST_VISITED_COUNT_KEY, String(clamped));
        updateMostVisitedUI();
        loadMostVisitedShortcuts();
    }

    async function ensureTopSitesPermission() {
        const granted = await requestOptionalPermission({ permissions: ["topSites"] }, "mostVisitedUnsupported");
        if (!granted) return false;
        const api = isFirefox ? browser?.topSites : chrome?.topSites;
        if (!api?.get) {
            await alertPrompt(getTranslation("mostVisitedUnsupported"));
            return false;
        }
        return true;
    }

    function normalizeSiteKey(rawUrl) {
        try {
            const u = new URL(normalizeUrl(rawUrl));
            const host = u.host.replace(/^www\./i, "").toLowerCase();
            const path = u.pathname.replace(/\/$/, "");
            return `${host}${path}${u.search}`;
        } catch {
            return String(rawUrl || "").trim().toLowerCase();
        }
    }

    async function loadMostVisitedShortcuts() {
        const token = ++mostVisitedLoadToken;
        dom.shortcutsContainer.querySelectorAll(".most-visited-shortcut").forEach(el => el.remove());

        if (!dom.mostVisitedCheckbox?.checked) return;

        const api = isFirefox ? browser?.topSites : (isChromiumBased ? chrome?.topSites : null);
        if (!api?.get) return;

        try {
            const sites = isFirefox
                ? await api.get()
                : await new Promise(resolve => api.get(res => {
                    if (chrome.runtime.lastError) resolve([]);
                    else resolve(res || []);
                }));

            if (token !== mostVisitedLoadToken) return;

            const showManual = dom.shortcutsCheckbox.checked;
            const manualCount = showManual ? (parseInt(localStorage.getItem("shortcutAmount")) || shortcutsCache.length) : 0;
            const manualTiles = dom.shortcutsContainer.childElementCount;
            const manualKeys = new Set();
            if (showManual) {
                for (let i = 0; i < manualCount; i++) {
                    const url = localStorage.getItem(`shortcutURL${i}`) || shortcutsCache[i]?.url;
                    if (url) manualKeys.add(normalizeSiteKey(url));
                }
            }

            const filtered = (sites || [])
                .filter(site => /^https?:\/\//i.test(site.url || "") && !manualKeys.has(normalizeSiteKey(site.url)))
                .slice(0, getMostVisitedCount());

            const fragment = document.createDocumentFragment();
            filtered.forEach((site, i) => {
                let fallbackTitle = site.url;
                try {
                    fallbackTitle = new URL(site.url).hostname.replace(/^www\./i, "");
                } catch { /* ignore */ }
                const el = createShortcutElement(site.title || fallbackTitle, site.url, "", manualTiles + i);
                el.classList.add("most-visited-shortcut");
                fragment.appendChild(el);
            });
            dom.shortcutsContainer.appendChild(fragment);
        } catch (err) {
            console.warn("Unable to load most visited sites:", err);
        }
    }

    async function handleMostVisitedToggle() {
        if (this.checked) {
            const allowed = await ensureTopSitesPermission();
            if (!allowed) {
                this.checked = false;
                saveCheckboxState(MOST_VISITED_KEY, this);
                updateMostVisitedUI();
                return;
            }
        }
        saveCheckboxState(MOST_VISITED_KEY, this);
        updateDockVisibility();
        updateMostVisitedUI();
        loadMostVisitedShortcuts();
    }

    // Handles the shortcuts toggle checkbox change
    function handleShortcutsToggle() {
        const isChecked = this.checked;
        saveCheckboxState("shortcutsCheckboxState", this);

        updateDockVisibility();

        dom.shortcutEditField.classList.toggle("inactive", !isChecked);
        saveActiveStatus("shortcutEditField", isChecked ? "active" : "inactive");

        updateMostVisitedUI();
        renderAllShortcuts();
    }

    // Handles the adaptive icon toggle checkbox change
    function handleAdaptiveIconToggle() {
        saveCheckboxState("adaptiveIconToggle", this);
        syncAdaptiveIconsClass(this.checked);
    }

    function refreshStoredShortcuts() {
        // Another tab may have added, edited or removed entries since this tab opened.
        const groups = readShortcutGroups();
        const groupsChanged = JSON.stringify(groups) !== JSON.stringify(shortcutGroups);
        if (groupsChanged) {
            shortcutGroups = groups;
            renderShortcutGroupSettings();
        }
        const saved = readShortcuts();
        if (!groupsChanged && !hasOrderChanged(saved)) return false;
        loadShortcuts(saved);
        return true;
    }

    // Adds a new shortcut
    function addNewShortcut(name = PLACEHOLDER.name, url = PLACEHOLDER.url) {
        refreshStoredShortcuts();
        const currentAmount = shortcutsCache.length;
        if (currentAmount >= MAX_SHORTCUTS) {
            alertPrompt(getTranslation("shortcutLimitReached").replace("{max}", localizeNumbers(String(MAX_SHORTCUTS), currentLanguage)));
            return;
        }

        const newAmount = currentAmount + 1;
        const entry = createShortcutEntry(name, url, "", false, currentAmount);
        if (!persistShortcuts([...shortcutsCache, readShortcutEntry(entry)])) return false;
        dom.shortcutSettingsContainer.appendChild(entry);

        if (currentAmount >= 1) {
            document.querySelectorAll(".shortcutDelete button.inactive").forEach(b => {
                b.classList.remove("inactive");
            });
        }

        if (newAmount === MAX_SHORTCUTS) {
            dom.newShortcutButton.classList.add("inactive");
        }

        renderAllShortcuts();
        return true;
    }

    function deleteShortcut(entry) {
        // Refreshing replaces the rows. Let the user choose again from the new list.
        if (refreshStoredShortcuts() || !entry.isConnected) return;
        const currentAmount = shortcutsCache.length;
        if (currentAmount <= 1) return;

        entry.remove();
        if (!saveShortcutOrder()) return;

        if (currentAmount - 1 === 1) {
            document.querySelectorAll(".shortcutDelete button").forEach(b => {
                b.classList.add("inactive");
            });
        }

        dom.newShortcutButton.classList.remove("inactive");
    }

    // Resets all shortcuts to default
    async function resetShortcuts() {
        if (!(await confirmPrompt(getTranslation("resetShortcutsPrompt"))))
            return;

        // Animation for shortcut elements
        const shortcutEntries = [...dom.shortcutSettingsContainer.querySelectorAll(".shortcutSettingsEntry")];
        shortcutEntries.forEach(el => el.classList.add("reset-shift-animation"));

        // Animation for reset button
        const svg = dom.resetShortcutsButton.querySelector("svg");
        svg.classList.add("rotate-animation");

        // Clear persisted slots, including entries added by another tab or left by an earlier reset.
        for (const key of Object.keys(localStorage)) {
            if (/^shortcut(?:Name|URL|Icon|Group)\d+$/.test(key)) localStorage.removeItem(key);
        }
        localStorage.removeItem("shortcutAmount");
        localStorage.removeItem(groupsKey);
        shortcutGroups = [];
        renderShortcutGroupSettings();

        // Wait for animations of shortcut elements to complete
        await new Promise(resolve => setTimeout(resolve, 300));

        // Reset UI
        setTimeout(() => svg.classList.remove("rotate-animation"), 500);

        // Reload
        loadShortcuts();
    }

    function saveShortcut(entry, field, value) {
        if (!entry.isConnected) return;
        const index = entry._index;
        const previous = shortcutsCache[index];
        if (previous[field] === value) return;

        const refreshed = refreshStoredShortcuts();
        // A replaced select belongs to the old row. Let the user choose again from the refreshed list.
        if (refreshed && field === "groupId") {
            alertPrompt(getTranslation("shortcutGroupAssignmentCanceled"));
            return;
        }

        const current = shortcutsCache[index];
        // After a deletion or reorder, the same slot may belong to another shortcut.
        if (!current || (current.name !== previous.name && current.url !== previous.url)) return;
        if (field === "groupId" && value && !shortcutGroups.some(group => group.id === value)) return;

        const next = shortcutsCache.slice();
        const item = { ...current, [field]: value };
        next[index] = item;
        if (!persistShortcuts(next)) return;
        if (refreshed) {
            renderShortcutEntries();
        } else if (field === "name") {
            const groupSelect = entry.querySelector(".shortcutGroupSelect");
            groupSelect.setAttribute("aria-label", getTranslation("shortcutGroupAssignment").replace("{shortcut}", () => item.name));
        }
        renderAllShortcuts();
    }

    // Used by "Add to shortcuts" in bookmarks.js
    globalThis.addNewShortcut = addNewShortcut;
});
