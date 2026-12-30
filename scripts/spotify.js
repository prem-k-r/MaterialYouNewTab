/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// ------------------------------ Spotify Player ------------------------------
// Remote control for the player engine (spotify-engine.js).
// Chromium: the engine runs in an offscreen page, so music keeps playing when this tab
// navigates (e.g. after a search) or closes, and tabs don't show a "playing audio" icon.
// Other browsers: the engine runs hidden inside this page.

const SPOTIFY_HOST_PERMISSION = { origins: ["https://open.spotify.com/*"] };
const spotifyUsesOffscreen = Boolean(globalThis.chrome?.offscreen?.createDocument && globalThis.chrome?.runtime?.id);
const spotifyIsExtension = Boolean(globalThis.chrome?.runtime?.id || globalThis.browser?.runtime?.id);

// Must be called directly from a click, so the browser can show its permission prompt
async function ensureSpotifyPermission() {
    if (!spotifyIsExtension) {
        await alertPrompt(getTranslation("spotifyExtensionOnly")); // Live website or deploy preview
        return false;
    }
    const granted = await requestOptionalPermission(SPOTIFY_HOST_PERMISSION);
    if (!granted) await alertPrompt(getTranslation("spotifyPermissionNeeded"));
    return granted;
}

const spotifyCont = document.getElementById("spotifyCont");
const spotifyContainer = document.getElementById("spotifyContainer");
const spotifyEmptyText = document.getElementById("spotifyEmptyText");
const spotifyCloseBtn = document.getElementById("spotifyClose");
const spotifyUi = {
    player: document.getElementById("spotifyPlayer"),
    art: document.getElementById("spotifyArt"),
    name: document.getElementById("spotifyTrackName"),
    artist: document.getElementById("spotifyTrackArtist"),
    source: document.getElementById("spotifySourceName"),
    elapsed: document.getElementById("spotifyElapsed"),
    duration: document.getElementById("spotifyDuration"),
    seek: document.getElementById("spotifySeek"),
    shuffle: document.getElementById("spotifyShuffle"),
    prev: document.getElementById("spotifyPrev"),
    playPause: document.getElementById("spotifyPlayPause"),
    playIcon: document.getElementById("spotifyPlayIcon"),
    pauseIcon: document.getElementById("spotifyPauseIcon"),
    next: document.getElementById("spotifyNext"),
    openLink: document.getElementById("spotifyOpenLink"),
    message: document.getElementById("spotifyMessage"),
    list: document.getElementById("spotifyTrackList")
};

let spotifyLocalPlayer = null;
let spotifyRenderedQueueId = null;
let spotifyCurrentUri = null;
let spotifyCurrentIndex = null; // Separate from the URI: a playlist can contain the same song twice
let spotifyIsSeeking = false;

function formatSpotifyTime(ms) {
    const totalSeconds = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

function showSpotifyMessage(key) {
    spotifyUi.message.textContent = key ? getTranslation(key) : "";
    spotifyUi.message.hidden = !key;
}

// ---------- Player host ----------
async function ensureSpotifyOffscreen() {
    if (chrome.runtime.getContexts) {
        const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
        if (contexts.length) return;
    }
    try {
        await chrome.offscreen.createDocument({
            url: "spotify-player.html",
            // With AUDIO_PLAYBACK alone, Chromium closes the page after 30 seconds without detected sound,
            // e.g. while a song loads slowly. The page closes itself when idle (see spotify-offscreen.js).
            reasons: ["AUDIO_PLAYBACK", "IFRAME_SCRIPTING"],
            justification: "Controls the embedded Spotify player in the background, so music keeps playing when a new tab navigates."
        });
    } catch (error) {
        if (!String(error?.message).includes("single offscreen")) throw error; // Already created by another tab
    }
}

async function spotifyOffscreenExists() {
    if (!chrome.runtime.getContexts) return true; // Older Chromium: just try sending
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    return contexts.length > 0;
}

function getSpotifyLocalPlayer() {
    if (!spotifyLocalPlayer) {
        const host = document.createElement("div");
        host.className = "spotifyHiddenHost";
        host.setAttribute("aria-hidden", "true");
        document.body.appendChild(host);
        spotifyLocalPlayer = new SpotifyPlayer(host, renderSpotifyState);
    }
    return spotifyLocalPlayer;
}

async function sendSpotifyCommand(cmd, args = {}) {
    if (!isSpotifyEnabled()) return null; // Turned off in another tab
    try {
        if (spotifyUsesOffscreen) {
            await ensureSpotifyOffscreen();
            // Another tab may have turned the player off while the page was being created
            if (!isSpotifyEnabled()) {
                await stopSpotifyPlayer(false);
                return null;
            }
            const state = await chrome.runtime.sendMessage({ target: "spotify-player", cmd, args });
            renderSpotifyState(state);
            return state;
        }
        const state = getSpotifyLocalPlayer().command(cmd, args);
        renderSpotifyState(state);
        return state;
    } catch (error) {
        console.warn("Spotify player error:", error);
        showSpotifyMessage("spotifyPlaybackError");
        return null;
    }
}

// Current state without starting the background player
async function getSpotifyPlayerState() {
    if (!spotifyUsesOffscreen) return spotifyLocalPlayer?.command("state") || null;
    try {
        if (!(await spotifyOffscreenExists())) return null;
        return await chrome.runtime.sendMessage({ target: "spotify-player", cmd: "state" });
    } catch {
        return null;
    }
}

// Pass false when the saved queue was or will be replaced, so this player doesn't write its position to it
async function stopSpotifyPlayer(savePosition = true) {
    if (spotifyUsesOffscreen) {
        if (await spotifyOffscreenExists().catch(() => false)) {
            await chrome.runtime.sendMessage({ target: "spotify-player", cmd: "stop", args: { savePosition } }).catch(() => { });
            await chrome.offscreen.closeDocument().catch(() => { });
        }
    } else {
        spotifyLocalPlayer?.stop(savePosition);
    }
}

if (spotifyUsesOffscreen) {
    chrome.runtime.onMessage.addListener((message) => {
        if (message?.target === "spotify-ui") renderSpotifyState(message.state);
    });
}

// ---------- Rendering ----------
function renderSpotifyList(queue) {
    spotifyUi.list.replaceChildren();
    queue.tracks.forEach((track, index) => {
        const li = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "spotifyTrack";
        button.dataset.index = index;

        const number = document.createElement("span");
        number.className = "spotifyTrackNumber";
        number.textContent = index + 1;

        const texts = document.createElement("span");
        texts.className = "spotifyTrackTexts";
        const title = document.createElement("span");
        title.className = "spotifyTrackTitle";
        title.textContent = track.title;
        const artist = document.createElement("span");
        artist.className = "spotifyTrackSub";
        artist.textContent = track.artist;
        texts.append(title, artist);

        const time = document.createElement("span");
        time.className = "spotifyTrackTime";
        time.textContent = formatSpotifyTime(track.duration);

        button.append(number, texts, time);
        button.addEventListener("click", () => sendSpotifyCommand("playTrack", { index, queueId: queue.id, uri: track.uri }));
        li.appendChild(button);
        spotifyUi.list.appendChild(li);
    });

    spotifyUi.source.textContent = queue.name;
    const item = parseSpotifyLink(queue.link);
    spotifyUi.openLink.href = item ? `${SPOTIFY_ORIGIN}/${item.type}/${item.id}` : SPOTIFY_ORIGIN;
    spotifyRenderedQueueId = queue.id;
    spotifyCurrentUri = null;
    spotifyCurrentIndex = null;
    showSpotifyMessage(null); // An error belonged to the previous list
}

function renderSpotifyState(state) {
    const queue = getSpotifyQueue();

    // Music icon shows a dot (and says so to screen readers) while music plays, even with the panel closed
    const playingTrack = state?.isPlaying && queue?.tracks.find(item => item.uri === state.uri);
    spotifyCont.classList.toggle("playing", Boolean(state?.isPlaying));
    spotifyCont.setAttribute("aria-label", playingTrack ? `Spotify: ${playingTrack.title}` : "Spotify");

    // Nothing else is visible: don't build the list or load covers in every new tab
    if (spotifyContainer.style.display !== "block") return;

    spotifyEmptyText.hidden = Boolean(queue);
    spotifyUi.player.hidden = !queue;
    if (!queue) return;
    if (spotifyRenderedQueueId !== queue.id) renderSpotifyList(queue);
    if (state?.queueId !== queue.id) state = null; // State of a replaced queue

    const order = state?.order?.length ? state.order : queue.order;
    const pos = state?.pos ?? queue.pos;
    const trackIndex = order[pos] ?? 0;
    const track = queue.tracks[trackIndex];
    const isPlaying = Boolean(state?.isPlaying);
    const position = state ? state.position : queue.position || 0;
    const duration = state?.duration || track.duration;

    // Song details: update only when the song changes, so the live region isn't repeated every second
    if (spotifyCurrentUri !== track.uri) {
        spotifyCurrentUri = track.uri;
        spotifyUi.name.textContent = track.title;
        spotifyUi.artist.textContent = track.artist;
        const cover = getSpotifyImageUrl(queue.cover);
        spotifyUi.art.hidden = !cover;
        if (cover) spotifyUi.art.src = cover;
        fetchSpotifyCover(track.uri).then((url) => {
            if (url && spotifyCurrentUri === track.uri) {
                spotifyUi.art.src = url;
                spotifyUi.art.hidden = false;
            }
        });
    }

    if (spotifyCurrentIndex !== trackIndex) {
        spotifyCurrentIndex = trackIndex;
        spotifyUi.list.querySelectorAll(".spotifyTrack").forEach((button) => {
            const isCurrent = Number(button.dataset.index) === trackIndex;
            button.classList.toggle("active", isCurrent);
            if (isCurrent) {
                button.setAttribute("aria-current", "true");
                button.scrollIntoView({ block: "nearest" });
            } else {
                button.removeAttribute("aria-current");
            }
        });
    }

    spotifyUi.seek.max = duration;
    if (!spotifyIsSeeking) {
        spotifyUi.seek.value = Math.min(position, duration);
        spotifyUi.elapsed.textContent = formatSpotifyTime(position);
    }
    spotifyUi.duration.textContent = formatSpotifyTime(duration);

    // SVG elements have no "hidden" property, so toggle the attribute
    spotifyUi.playIcon.toggleAttribute("hidden", isPlaying);
    spotifyUi.pauseIcon.toggleAttribute("hidden", !isPlaying);
    spotifyUi.playPause.classList.toggle("loading", Boolean(state?.isLoading));
    spotifyUi.playPause.setAttribute("aria-label", getTranslation(isPlaying ? "spotifyPause" : "spotifyPlay"));

    const shuffle = state ? state.shuffle : queue.shuffle;
    spotifyUi.shuffle.setAttribute("aria-pressed", String(Boolean(shuffle)));
    spotifyUi.shuffle.classList.toggle("active", Boolean(shuffle));

    if (state?.error) showSpotifyMessage("spotifyPlaybackError");
    else if (state) showSpotifyMessage(null);
}

async function refreshSpotifyPanel() {
    // A player whose queue was replaced stops itself when asked for its state
    renderSpotifyState(await getSpotifyPlayerState());
}

// ---------- Panel ----------
function toggleSpotifyPanel(forceOpen) {
    const isOpen = spotifyContainer.style.display === "block";
    const shouldOpen = forceOpen ?? !isOpen;
    spotifyContainer.style.display = shouldOpen ? "block" : "none";
    spotifyCont.setAttribute("aria-expanded", String(shouldOpen));
    spotifyCont.classList.toggle("menu-open", shouldOpen); // Hide tooltip

    if (shouldOpen) {
        spotifyContainer.style.animation = "panelScaleIn 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards";
        spotifyCurrentIndex = null; // Re-scroll the list to the current song
        refreshSpotifyPanel();
        spotifyCloseBtn.focus({ preventScroll: true }); // Move keyboard focus into the dialog
    }
}

// Close and return focus to the button that opened the panel
function closeSpotifyPanelAndRefocus() {
    toggleSpotifyPanel(false);
    spotifyCont.focus();
}

spotifyCont.addEventListener("click", () => toggleSpotifyPanel());
spotifyCloseBtn.addEventListener("click", closeSpotifyPanelAndRefocus);
spotifyUi.playPause.addEventListener("click", () => sendSpotifyCommand("toggle"));
spotifyUi.next.addEventListener("click", () => sendSpotifyCommand("next"));
spotifyUi.prev.addEventListener("click", () => sendSpotifyCommand("previous"));
spotifyUi.shuffle.addEventListener("click", () => {
    sendSpotifyCommand("shuffle", { on: spotifyUi.shuffle.getAttribute("aria-pressed") !== "true" });
});

spotifyUi.seek.addEventListener("input", () => {
    spotifyIsSeeking = true;
    spotifyUi.elapsed.textContent = formatSpotifyTime(Number(spotifyUi.seek.value));
});
spotifyUi.seek.addEventListener("change", () => {
    spotifyIsSeeking = false;
    sendSpotifyCommand("seek", { ms: Number(spotifyUi.seek.value) });
});

// Close when keyboard focus moves outside the panel (e.g. tabbing past the song list)
document.addEventListener("focusin", (event) => {
    if (spotifyContainer.style.display !== "block") return;
    if (spotifyContainer.contains(event.target) || spotifyCont.contains(event.target)) return;
    if (event.target.closest?.("#prompt-modal-container")) return; // Alert dialogs
    toggleSpotifyPanel(false);
});

// Close when clicking outside or pressing Escape
document.addEventListener("click", (event) => {
    if (spotifyContainer.style.display !== "block") return;
    if (spotifyContainer.contains(event.target) || spotifyCont.contains(event.target)) return;
    if (event.target.closest?.("#prompt-modal-blur, #prompt-modal-container")) return; // Alert dialogs
    toggleSpotifyPanel(false);
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && spotifyContainer.style.display === "block") {
        closeSpotifyPanelAndRefocus();
    }
});

// ---------- Settings ----------
document.addEventListener("DOMContentLoaded", function () {
    const spotifyCheckbox = document.getElementById("spotifyCheckbox");
    const linkField = document.getElementById("spotifyLinkField");
    const linkInput = document.getElementById("spotifyLinkInput");
    const saveLinkBtn = document.getElementById("saveSpotifyLink");

    // Show the saved link, also when another tab changes it, but keep what the user is typing
    let shownLink = "";
    function syncSpotifyLinkInput() {
        if (linkInput.value !== shownLink) return;
        shownLink = localStorage.getItem(SPOTIFY_LINK_KEY) || "";
        linkInput.value = shownLink;
    }
    linkInput.value = "";
    syncSpotifyLinkInput();

    function applySpotifyVisibility() {
        const display = spotifyCheckbox.checked ? "flex" : "none";
        spotifyCont.style.display = display;
        linkField.style.display = spotifyCheckbox.checked ? "block" : "none";
        linkField.classList.toggle("not-applicable", !spotifyCheckbox.checked); // Keeps it out of the settings search
        if (!spotifyCheckbox.checked) {
            toggleSpotifyPanel(false);
            stopSpotifyPlayer(); // Turning the player off stops the music
        }
    }

    spotifyCheckbox.addEventListener("change", async function () {
        if (spotifyCheckbox.checked) spotifyCheckbox.checked = await ensureSpotifyPermission();
        saveCheckboxState(SPOTIFY_ENABLED_KEY, spotifyCheckbox);
        applySpotifyVisibility();
    });

    saveLinkBtn.addEventListener("click", async () => {
        const value = linkInput.value.trim();
        const item = parseSpotifyLink(value);
        if (value && !item) {
            await alertPrompt(getTranslation("spotifyInvalidLink"));
            return;
        }

        if (!value) {
            await stopSpotifyPlayer();
            localStorage.removeItem(SPOTIFY_LINK_KEY);
            shownLink = linkInput.value;
            saveSpotifyQueue(null);
            renderSpotifyState(null);
            await alertPrompt(getTranslation("spotifyLinkSaved"));
            return;
        }

        // Usually granted already, but it can be missing, e.g. after restoring a backup
        if (!(await ensureSpotifyPermission())) return;

        try {
            saveLinkBtn.disabled = true;
            const source = await fetchSpotifySource(item);
            await stopSpotifyPlayer();
            localStorage.setItem(SPOTIFY_LINK_KEY, value);
            shownLink = linkInput.value = value;
            saveSpotifyQueue(createSpotifyQueue(value, source));
            renderSpotifyState(null);
            await alertPrompt(getTranslation("spotifyLinkSaved"));
        } catch (error) {
            console.warn("Could not load the Spotify link:", error);
            await alertPrompt(getTranslation("spotifyLoadFailed"));
        } finally {
            saveLinkBtn.disabled = false;
        }
    });

    linkInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") saveLinkBtn.click();
    });

    // Follow changes made in other tabs (key is null when all settings are cleared)
    window.addEventListener("storage", (event) => {
        if (event.key === null || event.key === SPOTIFY_ENABLED_KEY) {
            loadCheckboxState(SPOTIFY_ENABLED_KEY, spotifyCheckbox);
            applySpotifyVisibility();
        }
        if (event.key === null || event.key === SPOTIFY_LINK_KEY) syncSpotifyLinkInput();
        // The running player also saves its position in the queue, so only react to a different one
        const isPanelOpen = spotifyContainer.style.display === "block";
        if (event.key === SPOTIFY_QUEUE_KEY && isPanelOpen && getSpotifyQueue()?.id !== spotifyRenderedQueueId) refreshSpotifyPanel();
    });

    loadCheckboxState(SPOTIFY_ENABLED_KEY, spotifyCheckbox);
    applySpotifyVisibility();
    if (spotifyCheckbox.checked) refreshSpotifyPanel(); // Show if music is already playing in the background
});
