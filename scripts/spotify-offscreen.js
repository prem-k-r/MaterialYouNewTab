/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// Runs inside the offscreen page (Chromium). New tab pages send commands here and
// receive the player state back, so music continues when a tab navigates or closes,
// and no tab shows a "playing audio" icon.

const SPOTIFY_IDLE_TIMEOUT = 5 * 60 * 1000; // Free the memory after 5 minutes without music
let spotifyIdleTimer = null;

function updateSpotifyIdleTimer(state) {
    if (state.isPlaying || state.isLoading) {
        clearTimeout(spotifyIdleTimer);
        spotifyIdleTimer = null;
    } else if (!spotifyIdleTimer) {
        // The song and position are saved, so the play button continues from the same place
        spotifyIdleTimer = setTimeout(() => window.close(), SPOTIFY_IDLE_TIMEOUT);
    }
}

const spotifyBackgroundPlayer = new SpotifyPlayer(document.getElementById("spotifyPlayerHost"), (state) => {
    updateSpotifyIdleTimer(state);
    chrome.runtime.sendMessage({ target: "spotify-ui", state }).catch(() => { }); // No new tab open is fine
});

updateSpotifyIdleTimer(spotifyBackgroundPlayer.getState());

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.target !== "spotify-player") return;
    sendResponse(spotifyBackgroundPlayer.command(message.cmd, message.args));
});
