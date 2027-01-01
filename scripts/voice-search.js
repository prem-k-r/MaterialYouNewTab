/*
 * Material You NewTab
 * Copyright (c) 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

//  -----------Voice Search------------
function isSupportedBrowser() {
    if (!isDesktop || isBrave) return false;
    if (!isFirefoxAll) return isChrome || isEdge;

    const api = window.SpeechRecognition;
    return typeof api === "function" && typeof api.available === "function" && "processLocally" in api.prototype;
}

// MYNT's language keys are not always speech recognition language tags.
function firefoxSpeechLanguage(language) {
    if (language === "en") return "en-US";
    if (language === "idn") return "id";
    if (language === "zh") return "zh-CN";
    if (language === "pt") return "pt-BR";
    return language.replace("_", "-");
}

// Set the initial state of the mic icon and checkbox based on saved state or supported browser
const micIcon = document.getElementById("micIcon");
const micIconCheckbox = document.getElementById("micIconCheckbox");

// Check if there's a saved state in localStorage
const savedState = localStorage.getItem("micIconVisible");
let isMicIconVisible;

// If saved state exists, use it; otherwise, fallback to initial state based on browser support
if (savedState !== null) {
    isMicIconVisible = savedState === "true";
} else {
    // Default state: Hide mic icon if browser is not supported
    isMicIconVisible = isSupportedBrowser();
    // Save the initial state based on the user agent
    localStorage.setItem("micIconVisible", isMicIconVisible);
}

// Do not offer a remote recognizer when Firefox lacks local support.
if (isFirefoxAll && !isSupportedBrowser()) {
    isMicIconVisible = false;
    micIconCheckbox.disabled = true;
}

// Set the checkbox state based on the saved or default state
micIconCheckbox.checked = !isMicIconVisible; // Checked hides the mic icon
if (isMicIconVisible) {
    micIcon.style.display = "block";  // Mic icon is displayed
} else {
    micIcon.style.display = "none";   // Hide the mic icon
}

// Function to toggle mic icon visibility
function toggleMicIconVisibility(isVisible) {
    micIcon.style.display = isVisible ? "block" : "none";
    localStorage.setItem("micIconVisible", isVisible); // Save to localStorage
}

// Toggle mic icon display based on checkbox state
micIconCheckbox.addEventListener("change", () => {
    const isChecked = micIconCheckbox.checked;
    toggleMicIconVisibility(!isChecked); // Checked hides the mic icon
});

function initializeSpeechRecognition() {
    const searchInput = document.getElementById("searchQ");
    const resultBox = document.getElementById("resultBox");
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition || (isFirefoxAll && !isSupportedBrowser())) return;

    // A successful Firefox install can be followed by another "downloadable" check.
    // Remember it only on this page and only for the language Firefox installed.
    const installedLanguages = new Set();
    let current = null;
    let listening = false;

    function reset() {
        current = null;
        listening = false;
        micIcon.style.color = "var(--darkColor-blue)";
        micIcon.classList.remove("micActive");
        searchInput.placeholder = getTranslation("searchPlaceholder");
    }

    micIconCheckbox.addEventListener("change", () => {
        if (!micIconCheckbox.checked || !current) return;
        const previous = current;
        reset();
        previous.abort();
    });

    function failedToStart(error) {
        reset();
        console.warn("Could not start speech recognition:", error);
        if (isFirefoxAll) alertPrompt(getTranslation("voiceModelUnavailable"));
    }

    micIcon.addEventListener("click", async () => {
        if (micIconCheckbox.checked) return;
        if (current) {
            if (listening) current.stop();
            return;
        }

        let recognition;
        try {
            recognition = new Recognition();
            recognition.continuous = false;
            recognition.interimResults = true;
            const language = getLanguageStatus("selectedLanguage") || "en";
            recognition.lang = isFirefoxAll ? firefoxSpeechLanguage(language) : language;
        } catch (error) {
            return failedToStart(error);
        }
        current = recognition;

        // When speech recognition starts
        recognition.onstart = () => {
            if (current !== recognition) return;
            listening = true;
            const selectedRadio = document.querySelector(".colorPlate:checked");
            if (selectedRadio?.value !== "dark") {
                micIcon.style.color = "var(--darkerColor-blue)";
            }
            searchInput.placeholder = `${getTranslation("listenPlaceholder")}`;
            micIcon.classList.add("micActive");
        };

        // When speech recognition results are available (including interim results)
        recognition.onresult = (event) => {
            if (current !== recognition || !event.results.length) return;
            let transcript = "";
            // Loop through results to build the transcript text
            for (let i = 0; i < event.results.length; i++) {
                transcript += event.results[i][0].transcript; // Append each piece of the transcript
            }
            // Display the interim result in the search input
            searchInput.value = transcript;
            // Trigger the input event manually to update suggestions
            searchInput.dispatchEvent(new Event("input"));
            // If the result is final, hide the result box
            if (event.results[event.results.length - 1].isFinal) {
                resultBox.style.display = "none"; // Hide result box after final input
            }
        };

        recognition.onerror = (event) => {
            if (current !== recognition) return;
            // Firefox can report service-not-allowed for a missing model when install-on-start is off.
            if (event.error === "language-not-supported" || event.error === "service-not-allowed") {
                installedLanguages.delete(recognition.lang);
            }
            reset();
            console.warn("Speech recognition ended:", event.error);
        };

        recognition.onend = () => {
            if (current === recognition) reset();
        };

        try {
            if (isFirefoxAll) {
                recognition.processLocally = true;
                if (!recognition.processLocally) throw new Error("Local recognition unavailable");
                const options = { langs: [recognition.lang], processLocally: true };
                const status = await Recognition.available(options);
                if (current !== recognition) return;

                const needsDownload = status === "downloadable" || status === "downloading";
                const alreadyInstalled = needsDownload && installedLanguages.has(recognition.lang);
                if (status !== "available" && !alreadyInstalled) {
                    installedLanguages.delete(recognition.lang);
                    let message = "voiceModelUnavailable";
                    if (needsDownload && Recognition.install) {
                        // Firefox asks before downloading. Never open the mic after a delayed install.
                        const installed = await Recognition.install(options);
                        if (current !== recognition) return;
                        if (installed) installedLanguages.add(recognition.lang);
                        message = installed ? "voiceModelReady" : "voiceModelNotInstalled";
                    }
                    reset();
                    return alertPrompt(getTranslation(message));
                }
            }
            recognition.start();
        } catch (error) {
            if (current === recognition) failedToStart(error);
        }
    });
}

// One click handler, even after hiding and showing the microphone.
initializeSpeechRecognition();
