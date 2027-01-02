/*
 * Material You New Tab
 * Copyright (c) 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */


// Get the current language from localStorage
const currentLanguage = localStorage.getItem("selectedLanguage") || "en";
const isRTL = rtlLanguages.includes(currentLanguage);

// ------------Showing & Hiding Menu-bar ---------------
const menuButton = document.getElementById("menuButton");
const menuBar = document.getElementById("menuBar");
const menuCont = document.getElementById("menuCont");
const optCont = document.getElementById("optCont");
const overviewPage = document.getElementById("overviewPage");
const shortcutsPage = document.getElementById("shortcutsPage");
const shortcutEditPage = document.getElementById("shortcutEditPage");
const shortcutEditButton = document.getElementById("shortcutEditButton");
const backButton = document.getElementById("backButton");
const subPages = document.querySelectorAll(".settingsSubPage");
const allPages = [overviewPage, ...subPages, shortcutEditPage];
const settingsSearchInput = document.getElementById("settingsSearchInput");
const settingsSearchClear = document.getElementById("settingsSearchClear");
const settingsSearchResults = document.getElementById("settingsSearchResults");
const settingsNavList = document.querySelector(".settingsNavList");
const tipsSection = document.getElementById("tips");

const settingsPagesStage = document.getElementById("settingsPagesStage");
const tipsPage = document.getElementById("tipsPage");
const desktopRailQuery = window.matchMedia("(min-width: 721px)");
const navItems = document.querySelectorAll(".settingsNavItem[data-target-page]");

let activePage = overviewPage;
let navHistory = [overviewPage];
let navIndex = 0;
const pageTransitionTimers = new WeakMap();
const pageTransitionFrames = new WeakMap();

function isDesktopRail() {
    return desktopRailQuery.matches;
}

function getScrollContainer() {
    return isDesktopRail() && settingsPagesStage ? settingsPagesStage : optCont;
}

const railFooterLinks = document.querySelector(".railFooterLinks");

function placeTipsForViewport() {
    if (railFooterLinks && overviewPage) {
        if (isDesktopRail()) {
            if (settingsNavList && settingsNavList.nextElementSibling !== railFooterLinks) {
                settingsNavList.after(railFooterLinks);
            }
        } else if (overviewPage.firstElementChild !== railFooterLinks) {
            overviewPage.prepend(railFooterLinks);
        }
    }

    if (!tipsSection || !tipsPage) return;
    if (isDesktopRail()) {
        if (tipsSection.parentElement !== tipsPage) {
            tipsPage.appendChild(tipsSection);
        }
    } else if (tipsSection.parentElement !== overviewPage) {
        overviewPage.appendChild(tipsSection);
    }
}

function updateActiveRailItem(targetPage) {
    if (!targetPage || targetPage === tipsPage || targetPage === overviewPage) {
        navItems.forEach((btn) => btn.classList.remove("active"));
        return;
    }
    const matchId = targetPage === shortcutEditPage ? "shortcutsPage" : targetPage.id;
    navItems.forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-target-page") === matchId);
    });
}

function cancelPageTimer(page) {
    const timerId = pageTransitionTimers.get(page);
    if (timerId) {
        clearTimeout(timerId);
        pageTransitionTimers.delete(page);
    }
    const frameId = pageTransitionFrames.get(page);
    if (frameId) {
        cancelAnimationFrame(frameId);
        pageTransitionFrames.delete(page);
    }
}

function areTipsHidden() {
    return localStorage.getItem("hideTips") === "true";
}

function pageReset() {
    optCont.scrollTop = 0;
    if (settingsPagesStage) settingsPagesStage.scrollTop = 0;

    placeTipsForViewport();
    const initialPage = isDesktopRail()
        ? (areTipsHidden() ? shortcutsPage : tipsPage)
        : overviewPage;
    const resetPages = tipsPage ? [...allPages, tipsPage] : allPages;

    resetPages.forEach((page) => {
        if (!page) return;
        cancelPageTimer(page);
        if (isDesktopRail() && page === overviewPage) {
            page.style.transform = "translateX(0)";
            page.style.opacity = "1";
            page.style.display = "block";
        } else if (page === initialPage) {
            page.style.transform = "translateX(0)";
            page.style.opacity = "1";
            page.style.display = "block";
        } else {
            page.style.transform = isDesktopRail() ? "translateX(0)" : "translateX(120%)";
            page.style.opacity = "0";
            page.style.display = "none";
        }
    });

    activePage = initialPage;
    navHistory = [initialPage];
    navIndex = 0;
    updateActiveRailItem(initialPage);

    if (typeof clearSettingsSearch === "function") {
        clearSettingsSearch();
    }
}

function navigateToPage(fromPage, toPage, direction = "forward", pushHistory = true) {
    if (!fromPage || !toPage || fromPage === toPage) return;

    cancelPageTimer(fromPage);
    cancelPageTimer(toPage);

    const scrollEl = getScrollContainer();
    if (scrollEl) scrollEl.scrollTop = 0;

    const railMode = isDesktopRail();
    const isSubFlow =
        (fromPage === shortcutsPage && toPage === shortcutEditPage) ||
        (fromPage === shortcutEditPage && toPage === shortcutsPage);

    if (railMode && !isSubFlow) {
        // Instant crisp crossfade inside the right pane when switching rail tabs
        if (fromPage !== overviewPage) {
            fromPage.style.display = "none";
            fromPage.style.opacity = "0";
            fromPage.style.transform = "translateX(0)";
        }
        toPage.style.transform = "translateX(0)";
        toPage.style.opacity = "0";
        toPage.style.display = "block";
        requestAnimationFrame(() => {
            toPage.style.opacity = "1";
        });
    } else {
        const enterFrom = direction === "forward" ? "translateX(120%)" : "translateX(-120%)";
        const exitTo = direction === "forward" ? "translateX(-120%)" : "translateX(120%)";

        toPage.style.transform = enterFrom;
        toPage.style.opacity = "0";
        toPage.style.display = "block";

        cancelAnimationFrame(pageTransitionFrames.get(fromPage));
        pageTransitionFrames.set(fromPage, requestAnimationFrame(() => {
            pageTransitionFrames.delete(fromPage);
            fromPage.style.transform = exitTo;
            fromPage.style.opacity = "0";
        }));

        setTimeout(() => {
            requestAnimationFrame(() => {
                toPage.style.transform = "translateX(0)";
                toPage.style.opacity = "1";
            });
        }, 50);

        const hideTimer = setTimeout(() => {
            if (!(railMode && fromPage === overviewPage)) {
                fromPage.style.display = "none";
            }
            pageTransitionTimers.delete(fromPage);
        }, 650);
        pageTransitionTimers.set(fromPage, hideTimer);
    }

    activePage = toPage;
    updateActiveRailItem(toPage);

    if (pushHistory) {
        navHistory = navHistory.slice(0, navIndex + 1);
        navHistory.push(toPage);
        navIndex = navHistory.length - 1;
    }
}

desktopRailQuery.addEventListener("change", () => {
    if (overviewPage) {
        updateCollapsedSearchA11y(overviewPage.classList.contains("rail-collapsed"));
    }
    if (isMenuOpen()) {
        pageReset();
    }
});

function isMenuOpen() {
    return menuBar.style.display === "block";
}

function goBack() {
    if (navIndex <= 0) return false;
    const fromPage = activePage;
    navIndex -= 1;
    navigateToPage(fromPage, navHistory[navIndex], "back", false);
    return true;
}

function goForward() {
    if (navIndex >= navHistory.length - 1) return false;
    const fromPage = activePage;
    navIndex += 1;
    navigateToPage(fromPage, navHistory[navIndex], "forward", false);
    return true;
}

// Keep nav row labels and sub-page headers synced with localized *SectionTitle elements
function syncSectionTitles() {
    document.querySelectorAll("[data-source-title]").forEach((el) => {
        const sourceId = el.getAttribute("data-source-title");
        const sourceEl = document.getElementById(sourceId);
        if (!sourceEl) return;
        const text = sourceEl.textContent.trim();
        if (!text) return;
        const label = el.querySelector(".settingsNavLabel") || el;
        label.textContent = text;
    });
}

syncSectionTitles();
const sectionTitleIds = [
    "shortcutsSectionTitle",
    "personalizationSectionTitle",
    "clockSectionTitle",
    "searchSectionTitle",
    "weatherSectionTitle",
    "appearanceSectionTitle",
    "settingsSectionTitle"
];
const titleObserver = new MutationObserver(syncSectionTitles);
sectionTitleIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
        titleObserver.observe(el, { childList: true, characterData: true, subtree: true });
    }
});

const closeMenuBar = (immediate = false) => {
    if (immediate) {
        menuBar.style.display = "none";
        menuBar.style.opacity = "0";
        menuCont.style.transform = "translateX(100%)";
        return;
    }
    requestAnimationFrame(() => {
        optCont.style.opacity = "0"
        optCont.style.transform = "translateX(100%)"
    });
    setTimeout(() => {
        requestAnimationFrame(() => {
            menuBar.style.opacity = "0"
            menuCont.style.transform = "translateX(100%)"
        });
    }, 14);
    setTimeout(() => {
        // Disable smooth scroll temporarily
        menuCont.style.scrollBehavior = "auto";
        menuCont.scrollTop = 0;

        // Restore smooth scroll
        requestAnimationFrame(() => {
            menuCont.style.scrollBehavior = "smooth";
        });

        menuBar.style.display = "none";
    }, 555);
}

const openMenuBar = () => {
    menuBar.dispatchEvent(new Event("settingsopen"));
    setTimeout(() => {
        menuBar.style.display = "block";
        pageReset();
    });
    setTimeout(() => {
        requestAnimationFrame(() => {
            menuBar.style.opacity = "1"
            menuCont.style.transform = "translateX(0px)"
        });
    }, 7);
    setTimeout(() => {
        requestAnimationFrame(() => {
            optCont.style.opacity = "1"
            optCont.style.transform = "translateX(0px)"
        });
    }, 11);
}

menuButton.addEventListener("click", () => {
    if (menuBar.style.display === "none" || menuBar.style.display === "") {
        openMenuBar();
    } else {
        closeMenuBar();
    }
});

//   ----------Hiding Menu Bar--------
menuBar.addEventListener("click", (event) => {
    if (event.target === menuBar) {
        closeMenuBar()
    }
});

// Hiding Menu Bar when user click on close button
document.getElementById("menuCloseButton").onclick = () => {
    closeMenuBar()
}


// Toggle expand/collapse sections
document.querySelectorAll(".sectionHeader").forEach(header => {
    header.addEventListener("click", () => {
        header.closest(".section").classList.toggle("expanded");
    });
});


/* ------ Sub-page & Shortcut Page Transitions & Animations ------ */

// Overview category buttons -> open target sub-page
document.querySelectorAll(".settingsNavItem[data-target-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-target-page");
        const targetPage = document.getElementById(targetId);
        navigateToPage(activePage, targetPage, "forward");
    });
});

// Sub-page back buttons -> return to previous page in history (overview)
document.querySelectorAll(".subPageBackBtn").forEach((btn) => {
    btn.addEventListener("click", () => {
        if (!goBack()) {
            const currentPage = btn.closest(".settingsSubPage");
            navigateToPage(currentPage, overviewPage, "back");
        }
    });
});

// Shortcuts sub-page -> Edit Shortcuts page
shortcutEditButton.onclick = () => {
    navigateToPage(shortcutsPage, shortcutEditPage, "forward");
};

// Edit Shortcuts page -> previous page in history (Shortcuts sub-page)
backButton.onclick = () => {
    if (!goBack()) {
        navigateToPage(shortcutEditPage, shortcutsPage, "back");
    }
};

// Keyboard navigation: Alt+Left (back) / Alt+Right (forward)
document.addEventListener("keydown", (event) => {
    if (!isMenuOpen()) return;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const target = event.target;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
    }

    if (event.key === "ArrowLeft") {
        if (goBack()) {
            event.preventDefault();
            event.stopPropagation();
        }
    } else if (event.key === "ArrowRight") {
        if (goForward()) {
            event.preventDefault();
            event.stopPropagation();
        }
    }
});

// Mouse navigation: Back (button 3) / Forward (button 4)
document.addEventListener("mouseup", (event) => {
    if (!isMenuOpen()) return;
    if (event.button === 3) {
        if (goBack()) {
            event.preventDefault();
            event.stopPropagation();
        }
    } else if (event.button === 4) {
        if (goForward()) {
            event.preventDefault();
            event.stopPropagation();
        }
    }
});

document.addEventListener("mousedown", (event) => {
    if (!isMenuOpen()) return;
    if ((event.button === 3 && navIndex > 0) || (event.button === 4 && navIndex < navHistory.length - 1)) {
        event.preventDefault();
    }
});

/* ------ Overview Settings Search ------ */
function isSettingRowUnavailable(row) {
    if (row.closest(".not-applicable, [inert]")) return true;
    if (row.closest("#opacityBarControl") && document.body.dataset.bg !== "wallpaper") return true;
    if (row.closest(".wallpaperOptionRow, #randomWallpaperRow") && document.body.dataset.bgType !== "random") return true;
    return false;
}

function buildSettingsSearchIndex() {
    const items = [];
    const seen = new Set();

    subPages.forEach((page) => {
        const headerTitleEl = page.querySelector(".subPageHeaderTitle");
        const category = headerTitleEl ? headerTitleEl.textContent.trim() : "";

        page.querySelectorAll(".ttcont").forEach((row) => {
            if (isSettingRowUnavailable(row)) return;
            const titleEl = row.querySelector(".bigText");
            const title = titleEl ? titleEl.textContent.trim() : "";
            if (!title) return;
            const infoEl = row.querySelector(".infoText");
            const info = infoEl ? infoEl.textContent.trim() : "";
            const key = `${page.id}:${title}`;
            if (seen.has(key)) return;
            seen.add(key);
            items.push({ page, target: row, title, info, category });
        });

        // Include controls without .ttcont wrappers (e.g., Language, Backup, Restore, Reset)
        const extraSelectors = [
            { sel: ".languageSection", label: () => getTranslation("languageTitle") },
            { sel: "#backupBtn", label: (el) => el.textContent.trim() },
            { sel: "#restoreBtn", label: (el) => el.textContent.trim() },
            { sel: "#resetsettings", label: (el) => el.textContent.trim() },
            { sel: "#themeSegment", label: (el) => el.textContent.trim().replace(/\s+/g, " ") },
            { sel: "#widgetLayoutTitle", label: (el) => el.textContent.trim() },
            { sel: "#themeEditorTitle", label: (el) => el.textContent.trim() },
            { sel: "#wallpaperFolderTrigger", label: (el) => el.textContent.trim() },
            { sel: "#uploadTrigger", label: (el) => el.textContent.trim() }
        ];
        extraSelectors.forEach(({ sel, label }) => {
            const el = page.querySelector(sel);
            if (!el) return;
            const title = label(el);
            if (!title) return;
            const key = `${page.id}:${sel}`;
            if (seen.has(key)) return;
            seen.add(key);
            items.push({ page, target: el, title, info: "", category });
        });
    });

    return items;
}

function clearSettingsSearch() {
    if (!settingsSearchInput) return;
    settingsSearchInput.value = "";
    if (settingsSearchClear) settingsSearchClear.style.display = "none";
    if (settingsSearchResults) {
        settingsSearchResults.style.display = "none";
        settingsSearchResults.innerHTML = "";
    }
    if (settingsNavList) settingsNavList.style.display = "";
    if (railFooterLinks) railFooterLinks.style.display = "";
    if (tipsSection && !areTipsHidden()) tipsSection.style.display = "";
}

function renderSettingsSearchResults(query) {
    if (!settingsSearchResults) return;
    const trimmed = query.trim().toLowerCase();

    if (!trimmed) {
        clearSettingsSearch();
        return;
    }

    if (settingsSearchClear) settingsSearchClear.style.display = "flex";
    if (settingsNavList) settingsNavList.style.display = "none";
    if (railFooterLinks && isDesktopRail()) railFooterLinks.style.display = "none";
    if (tipsSection) tipsSection.style.display = "none";
    settingsSearchResults.style.display = "flex";
    settingsSearchResults.innerHTML = "";

    const matches = buildSettingsSearchIndex().filter((item) => {
        const haystack = `${item.title} ${item.info} ${item.category}`.toLowerCase();
        return haystack.includes(trimmed);
    });

    if (matches.length === 0) {
        const empty = document.createElement("div");
        empty.className = "settingsSearchEmpty";
        empty.textContent = getTranslation("noMatchingSettings");
        settingsSearchResults.appendChild(empty);
        return;
    }

    matches.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "settingsSearchResult";

        const titleEl = document.createElement("span");
        titleEl.className = "settingsSearchResultTitle";
        titleEl.textContent = item.title;
        btn.appendChild(titleEl);

        if (item.category) {
            const catEl = document.createElement("span");
            catEl.className = "settingsSearchResultCategory";
            catEl.textContent = item.category;
            btn.appendChild(catEl);
        }

        btn.addEventListener("click", () => {
            if (isSettingRowUnavailable(item.target)) return;
            navigateToPage(activePage, item.page, "forward");
            setTimeout(() => {
                const details = item.target.closest("details");
                if (details) details.open = true;
                item.target.scrollIntoView({ behavior: "smooth", block: "center" });
                item.target.classList.remove("settingsSearchHighlight");
                void item.target.offsetWidth;
                item.target.classList.add("settingsSearchHighlight");
                setTimeout(() => {
                    item.target.classList.remove("settingsSearchHighlight");
                }, 1500);
            }, 120);
        });

        settingsSearchResults.appendChild(btn);
    });
}

if (settingsSearchInput) {
    settingsSearchInput.addEventListener("input", (event) => {
        renderSettingsSearchResults(event.target.value);
    });
    settingsSearchInput.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && settingsSearchInput.value) {
            event.preventDefault();
            event.stopPropagation();
            clearSettingsSearch();
        }
    });
}

if (settingsSearchClear) {
    settingsSearchClear.addEventListener("click", () => {
        clearSettingsSearch();
        if (settingsSearchInput) settingsSearchInput.focus();
    });
}

const dontShowTipsBtn = document.getElementById("dontShowTips");
if (dontShowTipsBtn) {
    dontShowTipsBtn.addEventListener("click", () => {
        if (isDesktopRail() && activePage === tipsPage) {
            navigateToPage(tipsPage, shortcutsPage, "forward");
            navHistory = [shortcutsPage];
            navIndex = 0;
        }
    });
}

// ------------Collapsible Desktop Settings Rail---------------
const railCollapseBtn = document.getElementById("railCollapseBtn");
const settingsSearchWrap = overviewPage ? overviewPage.querySelector(".settingsSearchWrap") : null;
const RAIL_COLLAPSED_KEY = "settingsRailCollapsed";

const railTooltip = document.createElement("div");
railTooltip.className = "railTooltip";
railTooltip.setAttribute("role", "tooltip");
(menuBar || document.body).appendChild(railTooltip);

let railTooltipTimer = null;

function hideRailTooltip() {
    clearTimeout(railTooltipTimer);
    railTooltipTimer = null;
    railTooltip.classList.remove("visible");
}

function getRailTooltipText(el) {
    if (!el) return "";
    if (el === railCollapseBtn) {
        return el.getAttribute("aria-label") || "";
    }
    if (el === settingsSearchWrap) {
        return (settingsSearchInput && (settingsSearchInput.getAttribute("aria-label") || settingsSearchInput.placeholder)) || "Search";
    }
    const label = el.querySelector(".settingsNavLabel") || el.querySelector("span");
    return label ? label.textContent.trim() : "";
}

function showRailTooltip(el) {
    if (!isDesktopRail() || !overviewPage) return;
    if (el !== railCollapseBtn && !overviewPage.classList.contains("rail-collapsed")) return;
    const text = getRailTooltipText(el);
    if (!text) return;

    clearTimeout(railTooltipTimer);
    railTooltipTimer = setTimeout(() => {
        if (!isDesktopRail() || !overviewPage) return;
        if (el !== railCollapseBtn && !overviewPage.classList.contains("rail-collapsed")) return;
        railTooltip.textContent = text;
        railTooltip.classList.add("visible");

        const rect = el.getBoundingClientRect();
        const tipWidth = railTooltip.offsetWidth;
        const top = rect.top + rect.height / 2;
        const left = isRTL ? rect.left - tipWidth - 10 : rect.right + 10;
        railTooltip.style.top = `${top}px`;
        railTooltip.style.left = `${Math.max(8, left)}px`;
    }, 250);
}

function updateCollapsedSearchA11y(collapsed) {
    if (!settingsSearchWrap) return;
    if (collapsed && isDesktopRail()) {
        const searchLabel = getTranslation("searchSettingsPlaceholder");
        settingsSearchWrap.setAttribute("role", "button");
        settingsSearchWrap.setAttribute("tabindex", "0");
        settingsSearchWrap.setAttribute("aria-label", searchLabel);
    } else {
        settingsSearchWrap.removeAttribute("role");
        settingsSearchWrap.removeAttribute("tabindex");
        settingsSearchWrap.removeAttribute("aria-label");
    }
}

function setRailCollapsed(collapsed, save = true) {
    if (!overviewPage) return;
    overviewPage.classList.toggle("rail-collapsed", collapsed);
    if (railCollapseBtn) {
        const label = getTranslation(collapsed ? "railExpand" : "railCollapse");
        railCollapseBtn.setAttribute("aria-expanded", String(!collapsed));
        railCollapseBtn.setAttribute("aria-label", label);
    }
    updateCollapsedSearchA11y(collapsed);
    hideRailTooltip();
    if (collapsed) {
        clearSettingsSearch();
    }
    if (save) {
        localStorage.setItem(RAIL_COLLAPSED_KEY, String(collapsed));
    }
}

if (overviewPage) {
    setRailCollapsed(localStorage.getItem(RAIL_COLLAPSED_KEY) === "true", false);
    overviewPage.addEventListener("scroll", hideRailTooltip, { passive: true });
}

if (railCollapseBtn) {
    railCollapseBtn.addEventListener("click", () => {
        const nextCollapsed = !overviewPage.classList.contains("rail-collapsed");
        setRailCollapsed(nextCollapsed);
    });
}

function expandForSearch() {
    if (isDesktopRail() && overviewPage && overviewPage.classList.contains("rail-collapsed")) {
        setRailCollapsed(false, false);
        if (settingsSearchInput) {
            setTimeout(() => settingsSearchInput.focus(), 0);
        }
    }
}

if (settingsSearchWrap) {
    settingsSearchWrap.addEventListener("click", expandForSearch);
    settingsSearchWrap.addEventListener("keydown", (event) => {
        if ((event.key === "Enter" || event.key === " ") && isDesktopRail() && overviewPage && overviewPage.classList.contains("rail-collapsed")) {
            event.preventDefault();
            expandForSearch();
        }
    });
}

const railTooltipTargets = overviewPage
    ? [...overviewPage.querySelectorAll(".settingsNavItem, .railFooterLinks .tiles, .settingsSearchWrap, #railCollapseBtn")]
    : [];

railTooltipTargets.forEach((el) => {
    el.addEventListener("mouseenter", () => showRailTooltip(el));
    el.addEventListener("mouseleave", hideRailTooltip);
    el.addEventListener("focusin", () => showRailTooltip(el));
    el.addEventListener("focusout", hideRailTooltip);
    el.addEventListener("keydown", (event) => {
        if (event.key === "Escape") hideRailTooltip();
    });
});

const railMenuCloseBtn = document.getElementById("menuCloseButton");
if (railMenuCloseBtn) {
    railMenuCloseBtn.addEventListener("click", hideRailTooltip);
}

window.addEventListener("resize", hideRailTooltip);
