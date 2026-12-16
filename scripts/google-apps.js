/*
 * Material You NewTab
 * Copyright (c) 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

(() => {
    const launcher = document.getElementById("googleAppsCont");
    const panel = document.getElementById("iconContainer");
    const toggle = document.getElementById("googleAppsCheckbox");
    const settings = document.getElementById("googleAppsSettings");
    const header = document.getElementById("googleAppsSettingsHeader");
    const settingsBody = document.getElementById("googleAppsSettingsBody");
    const list = document.getElementById("googleAppsSettingsList");
    const empty = document.getElementById("googleAppsEmpty");
    const separator = panel.querySelector(".separator");
    const firstAfterSeparator = separator.nextElementSibling;

    const toggleKey = "googleAppsCheckboxState";
    const displayKey = "googleAppsDisplayStatus";
    const preferencesKey = "googleAppsPreferences";
    const apps = new Map([...panel.querySelectorAll(".icon-item")].map(link => {
        const label = link.querySelector(".label.full") || link.querySelector(".label.short");
        const name = [...label.childNodes].map(node => node.textContent.trim()).filter(Boolean).join(" ");
        return [link.href, { link, name }];
    }));
    const defaultOrder = [...apps.keys()];
    const separatorIndex = defaultOrder.indexOf(firstAfterSeparator.href);

    function readPreferences() {
        let saved;
        try {
            saved = JSON.parse(localStorage.getItem(preferencesKey));
        } catch {
            saved = null;
        }
        const order = Array.isArray(saved?.order) ? saved.order : [];
        return {
            order: [...new Set([...order, ...defaultOrder].filter(href => apps.has(href)))],
            hidden: new Set(Array.isArray(saved?.hidden) ? saved.hidden.filter(href => apps.has(href)) : [])
        };
    }

    function savePreferences({ order, hidden }) {
        localStorage.setItem(preferencesKey, JSON.stringify({ order, hidden: [...hidden] }));
        renderPreferences();
    }

    function moveApp(href, direction) {
        const preferences = readPreferences();
        const { order } = preferences;
        const from = order.indexOf(href);
        const to = from + direction;
        if (from < 0 || to < 0 || to >= order.length) return;
        [order[from], order[to]] = [order[to], order[from]];
        savePreferences(preferences);
    }

    for (const [href, app] of apps) {
        const row = document.createElement("li");
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.autocomplete = "off";
        label.append(checkbox, app.name);
        checkbox.addEventListener("change", () => {
            const preferences = readPreferences();
            if (checkbox.checked) preferences.hidden.delete(href);
            else preferences.hidden.add(href);
            savePreferences(preferences);
        });

        const actions = document.createElement("div");
        actions.className = "googleAppsOrderActions";
        for (const [symbol, direction] of [["↑", -1], ["↓", 1]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = symbol;
            button.addEventListener("click", () => moveApp(href, direction));
            actions.append(button);
        }
        const [up, down] = actions.children;
        row.append(label, actions);
        list.append(row);
        Object.assign(app, { row, checkbox, up, down });
    }

    function updateButtonLabels() {
        for (const { name, up, down } of apps.values()) {
            const upLabel = getTranslation("googleAppsMoveUp").replace("{app}", () => name);
            const downLabel = getTranslation("googleAppsMoveDown").replace("{app}", () => name);
            up.setAttribute("aria-label", upLabel);
            down.setAttribute("aria-label", downLabel);
            up.title = upLabel;
            down.title = downLabel;
        }
    }

    function renderPreferences() {
        const { order, hidden } = readPreferences();
        const focused = list.contains(document.activeElement) ? document.activeElement : null;
        order.forEach((href, index) => {
            const { row, link, checkbox, up, down } = apps.get(href);
            if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null);
            checkbox.checked = !hidden.has(href);
            link.hidden = !checkbox.checked;
            up.disabled = index === 0;
            down.disabled = index === order.length - 1;
        });
        if (focused) {
            const target = focused.disabled ? focused.closest("li").querySelector("input") : focused;
            if (target !== document.activeElement) target.focus();
        }

        const orderedLinks = order.map(href => apps.get(href).link);
        const defaultLayout = order.every((href, index) => href === defaultOrder[index]);
        panel.append(...orderedLinks);
        panel.insertBefore(separator, firstAfterSeparator);
        separator.hidden = !defaultLayout || !orderedLinks.slice(0, separatorIndex).some(link => !link.hidden) ||
            !orderedLinks.slice(separatorIndex).some(link => !link.hidden);
        empty.hidden = hidden.size !== apps.size;
    }

    function setMenuOpen(open) {
        panel.style.display = open ? "grid" : "none";
        launcher.classList.toggle("menu-open", open);
        if (open) panel.style.animation = "panelScaleIn 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards";
    }

    function applyToggle() {
        launcher.style.display = toggle.checked ? "flex" : "none";
        if (!toggle.checked) setMenuOpen(false);
    }

    function loadToggle() {
        loadCheckboxState(toggleKey, toggle, localStorage.getItem(displayKey) === "flex");
        applyToggle();
    }

    launcher.addEventListener("click", event => {
        event.stopPropagation();
        if (toggle.checked) setMenuOpen(panel.style.display !== "grid");
    });
    document.addEventListener("click", event => {
        if (panel.style.display === "grid" && !panel.contains(event.target) && !launcher.contains(event.target)) {
            setMenuOpen(false);
        }
    });
    header.addEventListener("click", () => {
        const expanded = settings.classList.contains("expanded");
        header.setAttribute("aria-expanded", String(expanded));
        settingsBody.inert = !expanded;
    });
    toggle.addEventListener("change", () => {
        saveCheckboxState(toggleKey, toggle);
        applyToggle();
        saveDisplayStatus(displayKey, launcher.style.display);
    });
    window.addEventListener("storage", event => {
        if (event.key === null || event.key === preferencesKey) renderPreferences();
        if (event.key === null || event.key === toggleKey || event.key === displayKey) loadToggle();
    });
    document.getElementById("languageSelector").addEventListener("change", updateButtonLabels);

    loadToggle();
    renderPreferences();
    updateButtonLabels();
})();
