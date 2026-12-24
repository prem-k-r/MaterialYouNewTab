/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// ------------------------------ Spotify Player Engine ------------------------------
// Shared by the new tab page and the background (offscreen) player page.
// Plays one song at a time through Spotify's official embed, controlled with the
// commands Spotify's own iFrame API uses, and handles the queue, shuffle and auto-next itself.
// No login or API key: users signed in to Spotify in this browser get full songs, others 30-second previews.

const SPOTIFY_LINK_KEY = "spotifyLink";
const SPOTIFY_QUEUE_KEY = "spotifyQueue";
const SPOTIFY_ORIGIN = "https://open.spotify.com";
const SPOTIFY_TYPES = "track|album|playlist|artist|show|episode";
// Give up on a song whose player never becomes ready (generous, for slow devices)
const SPOTIFY_LOAD_TIMEOUT = 28000;
const SPOTIFY_MAX_FAILURES = 3; // Stop after this many unplayable songs in a row

// Accepts "https://open.spotify.com/(intl-xx/)playlist/<id>?si=..." or "spotify:playlist:<id>"
function parseSpotifyLink(text) {
    const value = (text || "").trim();
    let match = value.match(new RegExp(`^spotify:(${SPOTIFY_TYPES}):([A-Za-z0-9]{22})$`));
    if (!match) {
        try {
            const url = new URL(value);
            if (url.hostname === "open.spotify.com") {
                match = url.pathname.match(new RegExp(`^/(?:intl-[a-z-]+/)?(?:embed/)?(${SPOTIFY_TYPES})/([A-Za-z0-9]{22})`, "i"));
            }
        } catch {
            return null;
        }
    }
    return match ? { type: match[1].toLowerCase(), id: match[2] } : null;
}

// Reads the song list from Spotify's embed page (needs the open.spotify.com host permission)
async function fetchSpotifySource(item) {
    const response = await fetch(`${SPOTIFY_ORIGIN}/embed/${item.type}/${item.id}`, { credentials: "omit" });
    if (!response.ok) throw new Error(`Spotify returned ${response.status}`);
    const html = await response.text();
    const json = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
    const entity = json && JSON.parse(json)?.props?.pageProps?.state?.data?.entity;
    if (!entity) throw new Error("Unexpected Spotify page format");

    const list = entity.trackList?.length ? entity.trackList : [entity];
    const tracks = list
        .filter(track => /^spotify:(track|episode):[A-Za-z0-9]+$/.test(track?.uri) && track.isPlayable !== false)
        .map(track => ({
            uri: track.uri,
            title: track.title || track.name || "",
            artist: track.subtitle || track.artists?.map(artist => artist.name).join(", ") || "",
            duration: track.duration || 0
        }));
    if (!tracks.length) throw new Error("No playable songs");

    return {
        name: entity.name || entity.title || "",
        cover: entity.coverArt?.sources?.[0]?.url || "",
        tracks
    };
}

// Cover art for any Spotify URI, through Spotify's public oEmbed endpoint (allows cross-origin requests)
const spotifyCoverCache = new Map();
async function fetchSpotifyCover(uri) {
    if (spotifyCoverCache.has(uri)) return spotifyCoverCache.get(uri);
    const [, type, id] = uri.split(":");
    const request = fetch(`${SPOTIFY_ORIGIN}/oembed?url=${encodeURIComponent(`${SPOTIFY_ORIGIN}/${type}/${id}`)}`, { credentials: "omit" })
        .then(response => (response.ok ? response.json() : null))
        .then(data => (typeof data?.thumbnail_url === "string" && data.thumbnail_url.startsWith("https://") ? data.thumbnail_url : ""))
        .catch(() => "");
    spotifyCoverCache.set(uri, request);
    return request;
}

// The queue lives in localStorage, which the new tab page and the offscreen page share (same extension origin)
function getSpotifyQueue() {
    try {
        const queue = JSON.parse(localStorage.getItem(SPOTIFY_QUEUE_KEY));
        // Ignore incomplete data, e.g. from an edited backup file
        const isValid = queue?.tracks?.length && queue.order?.length === queue.tracks.length
            && queue.tracks.every(track => /^spotify:(track|episode):[A-Za-z0-9]+$/.test(track?.uri))
            && queue.tracks[queue.order[queue.pos]];
        return isValid ? queue : null;
    } catch {
        return null;
    }
}

function saveSpotifyQueue(queue) {
    if (queue) localStorage.setItem(SPOTIFY_QUEUE_KEY, JSON.stringify(queue));
    else localStorage.removeItem(SPOTIFY_QUEUE_KEY);
}

function createSpotifyQueue(link, source) {
    return {
        link,
        name: source.name,
        cover: source.cover,
        tracks: source.tracks,
        order: source.tracks.map((_, index) => index),
        pos: 0,
        shuffle: false,
        position: 0
    };
}

// Order of songs; shuffled orders keep the current song first so playback doesn't jump
function buildSpotifyOrder(length, shuffle, currentIndex) {
    const order = Array.from({ length }, (_, index) => index);
    if (!shuffle) return order;
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    const at = order.indexOf(currentIndex);
    if (at > 0) [order[0], order[at]] = [order[at], order[0]];
    return order;
}

class SpotifyPlayer {
    constructor(container, onState) {
        this.container = container;
        this.onState = onState;
        this.frame = null;
        this.frameUri = null;
        this.resumeAt = 0;
        this.endedUri = null;
        this.lastSaved = 0;
        this.loadTimer = null;
        this.failures = 0;
        this.state = { isPlaying: false, isLoading: false, position: 0, duration: 0, error: null };
        window.addEventListener("message", (event) => this.handleMessage(event));
    }

    getState() {
        const queue = getSpotifyQueue();
        return {
            ...this.state,
            uri: this.frameUri,
            pos: queue?.pos ?? 0,
            order: queue?.order || [],
            shuffle: Boolean(queue?.shuffle),
            link: queue?.link || null
        };
    }

    emit() {
        this.onState?.(this.getState());
    }

    send(message) {
        this.frame?.contentWindow?.postMessage(message, SPOTIFY_ORIGIN);
    }

    // Load and start the song at a position in the play order
    play(pos, resumeAt = 0) {
        const queue = getSpotifyQueue();
        if (!queue?.tracks?.length) return;
        queue.pos = ((pos % queue.order.length) + queue.order.length) % queue.order.length;
        queue.position = resumeAt;
        saveSpotifyQueue(queue);

        const track = queue.tracks[queue.order[queue.pos]];
        const [, type, id] = track.uri.split(":");
        this.frame?.remove();
        this.frame = document.createElement("iframe");
        this.frame.allow = "autoplay; encrypted-media";
        this.frame.title = "Spotify";
        this.frame.tabIndex = -1; // Hidden player: keep it out of keyboard navigation
        this.frame.src = `${SPOTIFY_ORIGIN}/embed/${type}/${id}?utm_source=iframe-api`;
        this.frameUri = track.uri;
        this.resumeAt = resumeAt;
        this.endedUri = null;
        this.state = { isPlaying: false, isLoading: true, position: resumeAt, duration: track.duration, error: null };
        this.container.appendChild(this.frame);
        clearTimeout(this.loadTimer);
        this.loadTimer = setTimeout(() => this.fail(false), SPOTIFY_LOAD_TIMEOUT);
        this.emit();
    }

    // A song couldn't be played: skip it, or stop if nothing loads or several fail in a row
    fail(canSkip) {
        clearTimeout(this.loadTimer);
        this.failures++;
        if (canSkip && this.failures < SPOTIFY_MAX_FAILURES && getSpotifyQueue()?.tracks.length > 1) {
            this.next();
            return;
        }
        this.failures = 0;
        this.frame?.remove();
        this.frame = null; // The play button starts over from here
        this.frameUri = null;
        this.state = { ...this.state, isPlaying: false, isLoading: false, error: "playback" };
        this.emit();
    }

    toggle() {
        if (!this.frame) {
            const queue = getSpotifyQueue();
            this.play(queue?.pos ?? 0, queue?.position || 0);
        } else {
            this.send({ command: this.state.isPlaying ? "pause" : "resume" });
        }
    }

    next() {
        this.play((getSpotifyQueue()?.pos ?? 0) + 1);
    }

    previous() {
        // Like most players: restart the song unless it has only just begun
        if (this.frame && this.state.position > 3000) this.seek(0);
        else this.play((getSpotifyQueue()?.pos ?? 0) - 1);
    }

    seek(ms) {
        if (!this.frame) return;
        // Stay just before the end, so dragging a paused song to the end doesn't start the next one
        ms = Math.max(0, Math.min(ms, this.state.duration - 1000));
        this.send({ command: "seek", timestamp: ms / 1000 });
        this.state.position = ms;
        this.emit();
    }

    setShuffle(shuffle) {
        const queue = getSpotifyQueue();
        if (!queue) return;
        const current = queue.order[queue.pos] ?? 0;
        queue.shuffle = shuffle;
        queue.order = buildSpotifyOrder(queue.tracks.length, shuffle, current);
        queue.pos = queue.order.indexOf(current);
        saveSpotifyQueue(queue);
        this.emit();
    }

    // Play a specific song from the list (index in the track list)
    playTrack(trackIndex) {
        const queue = getSpotifyQueue();
        if (!queue) return;
        if (queue.shuffle) {
            queue.order = buildSpotifyOrder(queue.tracks.length, true, trackIndex);
            saveSpotifyQueue(queue);
        }
        this.play(queue.order.indexOf(trackIndex));
    }

    stop() {
        this.savePosition(true);
        clearTimeout(this.loadTimer);
        this.frame?.remove();
        this.frame = null;
        this.frameUri = null;
        this.state = { ...this.state, isPlaying: false, isLoading: false };
        this.emit();
    }

    savePosition(force = false) {
        const now = Date.now();
        if (!force && now - this.lastSaved < 5000) return;
        const queue = getSpotifyQueue();
        // Skip if nothing is loaded or the queue was replaced meanwhile
        if (!this.frameUri || queue?.tracks[queue.order[queue.pos]].uri !== this.frameUri) return;
        queue.position = this.state.position;
        saveSpotifyQueue(queue);
        this.lastSaved = now;
    }

    command(name, args = {}) {
        switch (name) {
            case "toggle": this.toggle(); break;
            case "next": this.next(); break;
            case "previous": this.previous(); break;
            case "seek": this.seek(args.ms); break;
            case "shuffle": this.setShuffle(Boolean(args.on)); break;
            case "playTrack": this.playTrack(args.index); break;
            case "stop": this.stop(); break;
        }
        return this.getState();
    }

    handleMessage(event) {
        if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== SPOTIFY_ORIGIN) return;
        const { type, payload } = event.data || {};

        if (type === "ready") {
            clearTimeout(this.loadTimer);
            this.send({ command: "load_complete_ack" });
            this.send({ command: "play" });
            if (this.resumeAt > 0) this.send({ command: "seek", timestamp: this.resumeAt / 1000 });
        } else if (type === "playback_update" && payload) {
            this.state.isPlaying = !payload.isPaused;
            this.state.isLoading = Boolean(payload.isBuffering);
            this.state.position = payload.position || 0;
            if (payload.duration) this.state.duration = payload.duration;
            if (this.state.isPlaying && this.state.position > 0) this.failures = 0;

            // Spotify reports the end as position reaching the duration: move on to the next song
            if (payload.duration > 0 && payload.position >= payload.duration - 400 && this.endedUri !== this.frameUri) {
                this.endedUri = this.frameUri;
                this.next();
                return;
            }
            this.savePosition(payload.isPaused);
            this.emit();
        } else if (type === "error") {
            this.fail(true);
        }
    }
}
