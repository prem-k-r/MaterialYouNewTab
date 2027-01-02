/*
 * Material You New Tab
 * Copyright (c) 2024-2027 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// Translation data
const translations = {
    en: en, // English
    pt: pt, // Portuguese-BR (Brazil)
    zh: zh, // Chinese (Simplified)
    zh_TW: zh_TW, // Chinese (Traditional)
    hi: hi, // Hindi
    hu: hu, // Hungarian
    cs: cs, // Czech
    it: it, // Italian
    tr: tr, // Turkish
    bn: bn, // Bengali
    vi: vi, // Vietnamese
    ru: ru, // Russian
    uz: uz, // Uzbek
    es: es, // Spanish
    ja: ja, // Japanese
    ko: ko, // Korean
    idn: idn, // Indonesian
    mr: mr, // Marathi
    fr: fr, // French
    az: az, // Azerbaijani
    sl: sl, // Slovenian
    ne: ne, // Nepali
    ur: ur, // Urdu
    de: de, // German
    fa: fa, // Farsi (Persian)
    ar_SA: ar_SA, // Arabic (Saudi Arabia)
    el: el, // Greek
    ta: ta, // தமிழ்
    th: th, // Thai
    pl: pl, // Polish
    uk: uk, // Ukrainian
    sv: sv, // Swedish
    hy: hy, // Armenian
    nl: nl, // Dutch
    pt_PT: pt_PT, // Portuguese (Portugal)
    ro: ro, // Romanian
    fil: fil, // Filipino
};

// Define the width of the menu container for each language
const menuWidths = {
    en: "440px",
    ta: "500px",
    pt: "513px",
    sv: "473px",
    bn: "450px",
    uz: "498px",
    vi: "488px",
    cs: "495px",
    es: "489px",
    hi: "440px",
    mr: "461px",
    hu: "488px",
    ja: "487px",
    ru: "443px",
    it: "480px",
    idn: "478px",
    tr: "473px",
    fr: "518px",
    az: "461px",
    sl: "513px",
    ne: "473px",
    de: "503px",
    fa: "503px",
    ar_SA: "483px",
    el: "498px",
    th: "498px",
    pl: "498px",
    uk: "498px",
    hy: "513px",
    nl: "498px",
    pt_PT: "496px",
    ro: "503px",
    fil: "503px",
    // Add more languages and widths as needed
};

const numberMappings = {
    "bn": { "0": "০", "1": "১", "2": "২", "3": "৩", "4": "৪", "5": "৫", "6": "৬", "7": "৭", "8": "৮", "9": "৯" },
    "ta": { "0": "௦", "1": "௧", "2": "௨", "3": "௩", "4": "௪", "5": "௫", "6": "௬", "7": "௭", "8": "௮", "9": "௯" },
    "mr": { "0": "०", "1": "१", "2": "२", "3": "३", "4": "४", "5": "५", "6": "६", "7": "७", "8": "८", "9": "९" },
    "ne": { "0": "०", "1": "१", "2": "२", "3": "३", "4": "४", "5": "५", "6": "६", "7": "७", "8": "८", "9": "९" },
    "fa": { 0: "۰", 1: "۱", 2: "۲", 3: "۳", 4: "۴", 5: "۵", 6: "۶", 7: "۷", 8: "۸", 9: "۹" },
    "ar_SA": { 0: "۰", 1: "۱", 2: "۲", 3: "۳", 4: "٤", 5: "٥", 6: "٦", 7: "۷", 8: "۸", 9: "۹" }
    // Add more languages as needed, Ensure it is supported in the fonts
};

const LRM = "\u200E"; // Left-to-Right Mark

/**
 * Localizes numbers in a string for the given language.
 * Replaces the decimal point with a comma for languages that use a decimal comma,
 * maps Western digits to native numerals when a mapping exists, and wraps the
 * result in Left-to-Right Marks for RTL languages that need it.
 *
 * @param {string} text - Text containing the number(s) to localize.
 * @param {string} language - Language code (e.g. "en", "hy", "ar_SA").
 * @returns {string} The localized text.
 */
function localizeNumbers(text, language) {
    const map = numberMappings[language]; // Get the numeral map for the current language

    // Define languages that use a comma as the decimal separator instead of a dot
    const specialDecimalLanguages = ["cs", "it", "pt", "pt_PT", "ru", "tr", "vi", "uz", "es", "ko", "idn", "fr", "az", "sl", "hu", "de", "fa", "el", "uk", "sv", "hy", "nl", "ro"]; // Add more languages here as needed

    if (specialDecimalLanguages.includes(language)) {
        // Replace decimal point with a comma for specific languages
        text = text.replace(".", ",");
    }
    // Apply digit localization if the numeral map exists
    if (map) {
        text = text.replace(/\d/g, (digit) => map[digit] || digit);
    }

    // LRM marks, for RTL languages to ensure correct display
    const rtlFlipLanguages = ["ar_SA"];
    if (rtlFlipLanguages.includes(language)) {
        text = `${LRM}${text}${LRM}`;
    }

    return text; // Return the localized text
}

// Right-to-left languages
const rtlLanguages = ["ur", "fa", "ar_SA"];

// Languages that put a space between a number and its unit (e.g. "10 px", "90 %")
const unitSpaceLanguages = ["cs"];

/**
 * Applies the selected language to the page.
 * Translates all text, placeholders and hover titles, loads a language-specific
 * font when needed, sets the text direction for RTL languages, and saves the
 * choice to localStorage.
 *
 * @param {string} lang - Language code to apply (a key of `translations`).
 * @returns {void}
 */
function applyLanguage(lang) {
    document.title = translations[lang]?.newTabTitle || translations["en"].newTabTitle;

    // Mapping of text elements and their translation keys
    const translationMap = [
        "feedback",
        "resetsettings",
        "shortcutsText",
        "enableShortcutsText",
        "editShortcutsText",
        "shortcutsInfoText",
        "editShortcutsList",
        "editShortcutsListInfo",
        "shortcutGroupsHeading",
        "addShortcutGroup",
        "closeShortcutGroup",
        "adaptiveIconText",
        "adaptiveIconInfoText",
        "mostVisitedText",
        "mostVisitedInfo",
        "mostVisitedCountText",
        "mostVisitedCountInfo",
        "ai_tools_button",
        "enable_ai_tools",
        "aiToolsSettingsText",
        "aiToolsSettingsInfo",
        "googleAppsMenuText",
        "googleAppsMenuInfo",
        "googleAppsSettingsHint",
        "googleAppsEmpty",
        "todoListText",
        "todoListInfo",
        "fahrenheitCelsiusCheckbox",
        "fahrenheitCelsiusText",
        "minMaxTempText",
        "minMaxTempSubText",
        "hideWeatherTitle",
        "hideWeatherInfo",
        "hideWeatherBox",
        "hideWeatherBoxInfo",
        "micIconTitle",
        "micIconInfo",
        "aiModeIconTitle",
        "aiModeIconInfo",
        "hideSearchWith",
        "hideSearchWithInfo",
        "motivationalQuotesText",
        "motivationalQuotesInfo",
        "newQuoteOnRefreshText",
        "newQuoteOnRefreshInfo",
        "search_suggestions_button",
        "search_suggestions_text",
        "hideClockBox",
        "hideClockBoxInfo",
        "digitalclocktitle",
        "digitalclockinfo",
        "timeformattitle",
        "timeformatinfo",
        "greetingtitle",
        "greetinginfo",
        "userTextTitle",
        "userTextInfo",
        "useproxytitletext",
        "useproxyText",
        "ProxyText",
        "ProxySubtext",
        "HostproxyButton",
        "UserLocText",
        "UserLocSubtext",
        "useGPS",
        "useGPSInfo",
        "PrivacyPolicy",
        "WeatherApiText",
        "WeatherApiSubtext",
        "LearnMoreButton",
        "saveAPI",
        "enterBtn",
        "ai_tools",
        "defaultEngine",
        "googleEngine",
        "duckEngine",
        "bingEngine",
        "braveEngine",
        "youtubeEngine",
        "gImagesEngine",
        "redditEngine",
        "wikipediaEngine",
        "quoraEngine",
        "chatGPT",
        "gemini",
        "copilot",
        "claude",
        "grok",
        "perplexity",
        "deepseek",
        "metaAI",
        "github",
        "googleAppsHover",
        "todoListHover",
        "uploadWallpaperText",
        "wallpaperFolderTrigger",
        "wallpaperIntervalLabel",
        "wallpaperShuffleLabel",
        "widgetLayoutTitle",
        "widgetLayoutMove",
        "widgetLayoutResize",
        "widgetLayoutVisibility",
        "widgetLayoutReset",
        "widgetLayoutDone",
        "backupText",
        "restoreText",
        "whatsNewText",
        "whatsNewInfo",
        "rangColor",
        "bookmarksText",
        "bookmarksInfo",
        "bookmarksHeading",
        "bookmarkSortBy",
        "sortAlphabetical",
        "sortTimeAdded",
        "sortDefault",
        "sortAlphabeticalDesc",
        "sortTimeAddedDesc",
        "bookmarkViewAs",
        "bookmarkViewGrid",
        "bookmarkViewList",
        "editBookmarkHeading",
        "bookmarkDisplay",
        "showRecent",
        "showFavorites",
        "showReadingList",
        "showFolderCount",
        "hideFavorites",
        "hideRecent",
        "hideReadingList",
        "moveFavoriteUp",
        "moveFavoriteDown",
        "addToShortcuts",
        "addToReadingList",
        "addToBookmarks",
        "editBookmarkLabel",
        "deleteBookmarkLabel",
        "deleteBookmarkFolderLabel",
        "removeFromReadingListLabel",
        "markAllAsRead",
        "clearAllRead",
        "bookmarkFolder",
        "newFolderName",
        "newFolderButton",
        "createFolderButton",
        "addBookmark",
        "recentCount",
        "lightThemed",
        "darkThemed",
        "systemThemed",
        "switchSearchModes",
        "switchSearchModesInfo",
        "adjustZoom",
        "changeBrowserTheme",
        "updateFirefoxHomepage",
        "dontShowTips",
        "aiSettingsIntro",
        "resetAISettingsBtn",
        "themeEditorTitle",
        "themeAutoAccentLabel",
        "themeWallpaperColorsLabel",
        "themeWallpaperHint",
        "themeFontLabel",
        "themeDefaultFont",
        "themeSystemFont",
        "themeMonospaceFont",
        "themeRadiusLabel",
        "themeSpacingLabel",
        "themeOpacityLabel",
        "themeBlurLabel",
        "themeResetStyles",
        "opacityTitle",
        "adjustOpacityDesc",
        "wallpaperBlurTitle",
        "wallpaperBlurDesc",
        "dimWallpaperTitle",
        "dimWallpaperInfo",
        "wallpaperFadeTitle",
        "wallpaperFadeDesc",
        "wallpaperQualityTitle",
        "wallpaperQualityDesc",
        "wallpaperQualityOriginal",
        "wallpaperSourceSelectTitle",
        "wallpaperSourceSelectDesc",
        "wallpaperAttributionTitle",
        "wallpaperAttributionDesc",
        "footerToastTitle",
        "footerToastMessage",
        "personalizationSectionTitle",
        "clockSectionTitle",
        "searchSectionTitle",
        "weatherSectionTitle",
        "appearanceSectionTitle",
        "settingsSectionTitle",
        "iconFileTooLargeMessage",
        "iconStorageQuotaMessage"
    ];

    // Specific mapping for placeholders
    const placeholderMap = [
        { id: "userLoc", key: "userLoc" },
        { id: "userAPI", key: "userAPI" },
        { id: "searchQ", key: "searchPlaceholder" },
        { id: "todoInput", key: "todoPlaceholder" },
        { id: "bookmarkSearch", key: "bookmarkSearch" },
        { id: "editBookmarkName", key: "editBookmarkName" },
        { id: "editBookmarkURL", key: "editBookmarkURL" },
        { id: "settingsSearchInput", key: "searchSettingsPlaceholder" }
    ];

    // Mapping of elements and their different translation keys
    const elementsMap = [
        { id: "todoListHeading", key: "todoListText" },
        { id: "defaultEngineDD", key: "defaultEngine" },
        { id: "googleEngineDD", key: "googleEngine" },
        { id: "duckEngineDD", key: "duckEngine" },
        { id: "bingEngineDD", key: "bingEngine" },
        { id: "braveEngineDD", key: "braveEngine" },
        { id: "youtubeEngineDD", key: "youtubeEngine" },
        { id: "gImagesEngineDD", key: "gImagesEngine" },
        { id: "redditEngineDD", key: "redditEngine" },
        { id: "wikipediaEngineDD", key: "wikipediaEngine" },
        { id: "quoraEngineDD", key: "quoraEngine" },
        { id: "bookmarksHover", key: "bookmarksHeading" },
        { id: "saveproxy", key: "saveAPI" },
        { id: "saveLoc", key: "saveAPI" },
        { id: "saveBookmarkChanges", key: "saveAPI" },
        { id: "cancelBookmarkEdit", key: "cancelText" },
        { id: "aiSettingsHeader", key: "aiToolsSettingsText" },
        { id: "saveAISettingsBtn", key: "saveAPI" },
        { id: "aiToolAddBtnText", key: "aiToolAddButton" },
        { id: "aiToolNameLabel", key: "aiToolName" },
        { id: "aiToolUrlLabel", key: "aiToolUrl" },
        { id: "aiToolIconLabel", key: "aiToolIcon" },
        { id: "aiToolEditorCancelBtn", key: "cancelText" },
        { id: "editBookmarkNameLabel", key: "editBookmarkName" },
        { id: "editBookmarkURLLabel", key: "editBookmarkURL" },
        { id: "shortcutsSectionTitle", key: "shortcutsText" },
        { id: "cancelBookmarkFolderLabel", key: "cancelText" },
        { id: "bookmarkAddHereLabel", key: "addBookmark" },
        { id: "bookmarkRecentMenuCountLabel", key: "recentCount" },
        { id: "aiToolsSubGroupLabel", key: "ai_tools_button" },
        { id: "clockDisplaySubGroupLabel", key: "bookmarkDisplay" },
        { id: "greetingCustomTextSubGroupLabel", key: "greetingCustomTextTitle" },
        { id: "searchBarSubGroupLabel", key: "searchBarTitle" },
        { id: "quotesSubGroupLabel", key: "quotesTitle" },
        { id: "suggestionsSubGroupLabel", key: "suggestionsTitle" },
        { id: "weatherDisplaySubGroupLabel", key: "bookmarkDisplay" },
        { id: "weatherLocationSubGroupLabel", key: "weatherLocationTitle" },
        { id: "weatherApiSubGroupLabel", key: "weatherApiTitle" },
        { id: "wallpaperSubGroupLabel", key: "wallpaperTitle" },
        { id: "randomWallpaperSubGroupLabel", key: "randomWallpaperText" },
        { id: "randomWallpaperActionText", key: "fetchRandomWallpaper" },
        { id: "randomWallpaperTitle", key: "dailyRefreshTitle" },
        { id: "randomWallpaperDesc", key: "dailyRefreshDesc" },
        { id: "languageSubGroupLabel", key: "languageTitle" },
        { id: "updatesSubGroupLabel", key: "updatesTitle" },
        { id: "backupResetSubGroupLabel", key: "backupResetTitle" }
    ];

    // Tooltips of icon-only buttons (also used as their accessible name)
    const tooltipMap = [
        { id: "newShortcutButton", key: "addShortcut" },
        { id: "resetButton", key: "resetShortcuts" },
        { id: "aiToolIconUploadBtn", key: "uploadIcon" }
    ];

    // Accessible names (aria-label)
    const ariaLabelMap = [
        { id: "mostVisitedMinus", key: "decrease" },
        { id: "mostVisitedPlus", key: "increase" },
        { id: "settingsSearchInput", key: "searchSettingsPlaceholder" },
        { id: "settingsSearchClear", key: "clearSearch" },
        { id: "menuCloseButton", key: "menuCloseText" }
    ];

    // Function to apply translations
    function applyTranslations(items, isPlaceholder, isTooltip, isAriaLabel) {
        items.forEach(item => {
            // Get the element by its ID
            const element = document.getElementById(item.id || item);
            if (element) {
                // Use "key" if defined, otherwise use "id" as the translation key
                const key = item.key || item;
                // Get the translation, fallback to English if not found in the current language
                const translation = translations[lang]?.[key] || translations["en"]?.[key];

                // Apply the translation to either placeholder, tooltip, aria-label, or innerText
                if (isPlaceholder) {
                    element.placeholder = translation;
                } else if (isTooltip) {
                    element.dataset.tooltip = translation;
                    element.setAttribute("aria-label", translation);
                } else if (isAriaLabel) {
                    element.setAttribute("aria-label", translation);
                } else {
                    element.innerText = translation;
                }
            }
        });
    }

    // Apply the translations
    applyTranslations(placeholderMap, true);        // For placeholders
    applyTranslations(tooltipMap, false, true);     // For tooltips
    applyTranslations(ariaLabelMap, false, false, true); // For aria-labels
    applyTranslations(elementsMap, false);          // For innerTexts with different IDs and keys
    applyTranslations(translationMap, false);       // For innerTexts with same ID and keys

    // For userText
    const userTextDiv = document.getElementById("userText");
    if (translations[lang]) {
        const placeholder = translations[lang]?.userText || translations["en"].userText;
        userTextDiv.dataset.placeholder = placeholder; // Update the placeholder in data attribute
    }

    // Update placeholders on already-rendered shortcut inputs
    document.querySelectorAll(".shortcutSettingsEntry .shortcutName")
        .forEach(el => el.placeholder = translations[lang]?.shortcutInputName || translations["en"].shortcutInputName);
    document.querySelectorAll(".shortcutSettingsEntry .URL")
        .forEach(el => el.placeholder = translations[lang]?.shortcutInputUrl || translations["en"].shortcutInputUrl);
    document.querySelectorAll(".shortcutSettingsEntry .iconURL")
        .forEach(el => el.placeholder = translations[lang]?.shortcutInputIcon || translations["en"].shortcutInputIcon);

    // Use native title (not tooltipMap's data-tooltip) so tooltips aren't clipped by overflow: hidden cards
    [
        { id: "downloadWallpaper", key: "downloadWallpaperText" },
        { id: "randomImageTrigger", key: "fetchRandomWallpaper" },
        { id: "clearImage", key: "clearWallpaperText" }
    ].forEach(({ id, key }) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        const text = translations[lang]?.[key] || translations["en"]?.[key] || "";
        btn.setAttribute("title", text);
        btn.setAttribute("aria-label", text);
    });

    // Update the width of the menu container based on the language
    // On desktop rail (>720px), preserve each language's exact right-pane width + 214px left rail
    const menuCont = document.querySelector(".menuBar .menuCont");
    const updateMenuWidth = () => {
        if (!menuCont) return;
        const langWidth = parseInt(menuWidths[lang] || menuWidths["en"], 10);
        menuCont.style.setProperty("--settings-stage-width", `${langWidth}px`);
        if (window.innerWidth <= 523) {
            menuCont.style.width = "100vw";
        } else if (window.innerWidth <= 720) {
            menuCont.style.width = `${langWidth}px`;
        } else {
            menuCont.style.width = "";
        }
    };
    updateMenuWidth();
    window.removeEventListener("resize", window._myntUpdateMenuWidth);
    window._myntUpdateMenuWidth = updateMenuWidth;
    window.addEventListener("resize", updateMenuWidth);

    // Function to dynamically load Google Fonts
    function loadFont(fontUrl) {
        if (!document.querySelector(`link[href="${fontUrl}"]`)) {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = fontUrl;
            document.head.appendChild(link);
        }
    }

    // Dynamically update the font family based on the language
    const root = document.documentElement;
    const commonFontStack = "'poppins', 'Poppins', sans-serif";
    if (lang === "vi") {
        loadFont("https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro&display=swap");
        root.style.setProperty("--locale-font-family", `"Be Vietnam Pro", ${commonFontStack}`);
    } else if (lang === "ur") {
        loadFont("https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic&display=swap");
        root.style.setProperty("--locale-font-family", `"Noto Sans Arabic", ${commonFontStack}`);
    } else if (lang === "fa") {
        loadFont("https://fonts.googleapis.com/css2?family=Vazirmatn&display=swap"); // Using Vazirmatn for Farsi
        root.style.setProperty("--locale-font-family", `"Vazirmatn", ${commonFontStack}`);
    } else if (lang === "hy") {
        loadFont("https://fonts.googleapis.com/css2?family=Noto+Sans+Armenian&display=swap"); // Poppins has no Armenian glyphs; Latin text keeps Poppins
        root.style.setProperty("--locale-font-family", "'poppins', 'Poppins', 'Noto Sans Armenian', sans-serif");
    } else {
        root.style.setProperty("--locale-font-family", commonFontStack);
    }

    // Apply the direction attribute to specific selectors for RTL languages
    const isRTL = rtlLanguages.includes(lang);
    const rtlSelectors = [".topDiv", ".searchbar", ".searchWithCont", ".resultBox", ".quotesCont",
        ".leftDiv", ".shortcutsContainer", ".page", "#prompt-modal-box", ".todo-container",
        ".bookmark-search-container", ".bookmark-controls-container", "#editBookmarkModal", ".liquidGlass-toast"];

    rtlSelectors.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => {
            el.setAttribute("dir", isRTL ? "rtl" : "ltr");
        });
    });

    // Update feelsLike element styles for RTL languages
    const feelsLikeElement = document.getElementById("feelsLike");
    feelsLikeElement.style.left = isRTL ? "12px" : "";
    feelsLikeElement.style.paddingRight = isRTL ? "43px" : "";
    feelsLikeElement.style.width = isRTL ? "calc(100% - 12px)" : "";
    feelsLikeElement.style.textAlign = isRTL ? "right" : "left";

    const quotesText = document.querySelector(".quotesContainer");
    // quotesText.style.textAlign = isRTL ? "right" : "left";
    quotesText.style.fontFamily = commonFontStack;

    // Save the selected language in localStorage
    document.documentElement.lang = lang;
    saveLanguageStatus("selectedLanguage", lang);
}

// Detect language from navigator.language
document.getElementById("languageSelector").addEventListener("change", (event) => {
    applyLanguage(event.target.value);
    location.reload();
});

// Function to apply the language when the page loads
window.onload = function () {
    const savedLanguage = getLanguageStatus("selectedLanguage") || "en"; // Default language is English
    document.getElementById("languageSelector").value = savedLanguage;
    applyLanguage(savedLanguage);
};

// Function to save the language status in localStorage
function saveLanguageStatus(key, languageStatus) {
    localStorage.setItem(key, languageStatus);
}

// Function to get the language status from localStorage
function getLanguageStatus(key) {
    return localStorage.getItem(key);
}

// Function to get the translation for a given key
function getTranslation(key, fallback = "") {
    return translations?.[currentLanguage]?.[key] || translations?.["en"]?.[key] || fallback;
}
