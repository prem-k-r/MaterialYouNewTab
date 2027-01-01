/*
 * Material You New Tab
 * Copyright (c) 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// Custom text
document.addEventListener("DOMContentLoaded", () => {
    const userTextDiv = document.getElementById("userText");
    const userTextCheckbox = document.getElementById("userTextCheckbox");

    // Load and apply the checkbox state
    const isUserTextVisible = localStorage.getItem("userTextVisible") !== "false";
    userTextCheckbox.checked = isUserTextVisible;
    userTextDiv.style.display = isUserTextVisible ? "block" : "none";

    // Toggle userText display based on checkbox state
    userTextCheckbox.addEventListener("change", () => {
        const isVisible = userTextCheckbox.checked;
        userTextDiv.style.display = isVisible ? "block" : "none";
        localStorage.setItem("userTextVisible", isVisible);
    });

    // Set the default language to English if no language is saved
    const savedLang = localStorage.getItem("selectedLanguage") || "en";
    applyLanguage(savedLang);

    // Load the stored text if it exists (empty leaves CSS :empty::before placeholder visible)
    const storedValue = localStorage.getItem("userText");
    userTextDiv.textContent = storedValue && storedValue.trim() !== "" ? storedValue : "";

    function saveUserText(text) {
        if (text.trim() === "") {
            localStorage.removeItem("userText");
        } else {
            localStorage.setItem("userText", text);
        }
    }

    userTextDiv.addEventListener("input", () => saveUserText(userTextDiv.innerText));

    userTextDiv.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            userTextDiv.blur();
        }
    });

    // Trim on blur and clear leftover <br>/whitespace so :empty::before shows the placeholder again
    userTextDiv.addEventListener("blur", () => {
        const text = userTextDiv.innerText.trim();
        saveUserText(text);
        if (!text) userTextDiv.textContent = "";
    });
});