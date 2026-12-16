/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */


// -------------------------- Wallpaper -----------------------------
const dbName = "ImageDB";
const storeName = "backgroundImages";
const timestampKey = "lastUpdateTime"; // Key to store last update time
const imageTypeKey = "imageType"; // Key to store the type of image ("random" or "upload")

let currentBgUrl = null;
let currentWallpaperImageUrl = null;
const wallpaperVideo = document.getElementById("wallpaperVideo");
const reduceWallpaperMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let wallpaperOperations = Promise.resolve();

function queueWallpaperOperation(operation) {
    const result = wallpaperOperations.then(operation);
    wallpaperOperations = result.catch(() => {});
    return result;
}

function updateWallpaperPlayback() {
    if (wallpaperVideo.hidden) return;
    if (document.hidden || reduceWallpaperMotion.matches) {
        wallpaperVideo.pause();
    } else {
        wallpaperVideo.play().catch(() => {});
    }
}

function clearBackground(notify = true) {
    if (wallpaperVideo.hasAttribute("src")) {
        wallpaperVideo.hidden = true;
        wallpaperVideo.pause();
        wallpaperVideo.removeAttribute("src");
        wallpaperVideo.load();
    }
    document.body.style.removeProperty("--bg-image");
    if (currentBgUrl) {
        URL.revokeObjectURL(currentBgUrl);
        currentBgUrl = null;
    }
    toggleBackgroundType(false);
    if (notify) updateWallpaperImage(null);
}

function setBackground(blob) {
    const newUrl = URL.createObjectURL(blob);
    clearBackground(false);
    currentBgUrl = newUrl;
    const isVideo = blob.type.startsWith("video/");
    if (isVideo) {
        wallpaperVideo.muted = true;
        wallpaperVideo.src = newUrl;
        wallpaperVideo.hidden = false;
        updateWallpaperPlayback();
    } else {
        document.body.style.setProperty("--bg-image", `url(${newUrl})`);
    }
    toggleBackgroundType(true);
    updateWallpaperImage(isVideo ? null : newUrl);
}

function updateWallpaperImage(url) {
    currentWallpaperImageUrl = url;
    document.dispatchEvent(new CustomEvent("wallpaperimagechange", { detail: url }));
}

document.addEventListener("visibilitychange", updateWallpaperPlayback);
reduceWallpaperMotion.addEventListener("change", updateWallpaperPlayback);
wallpaperVideo.addEventListener("error", () => {
    if (wallpaperVideo.error && wallpaperVideo.hasAttribute("src")) clearBackground();
});

// Open IndexedDB database
function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = function (event) {
            const db = event.target.result;
            db.createObjectStore(storeName);
        };
        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = (event) => reject("Database error: " + event.target.errorCode);
    });
}

async function writeWallpaperData(write) {
    const db = await openDatabase();
    try {
        await new Promise((resolve, reject) => {
            const transaction = db.transaction(storeName, "readwrite");
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
            try {
                write(transaction.objectStore(storeName));
            } catch (error) {
                transaction.abort();
                reject(error);
            }
        });
    } finally {
        db.close();
    }
}

// Use the existing record so image wallpapers and backups remain compatible.
async function saveWallpaperToIndexedDB(blob, isRandom, previousTimestamp) {
    let saved = false;
    await writeWallpaperData(store => {
        const save = () => {
            deleteWallpaperSlideshow(store);
            store.put(blob, "backgroundImage");
            store.put(new Date().toISOString(), timestampKey);
            store.put(isRandom ? "random" : "upload", imageTypeKey);
            saved = true;
        };
        if (previousTimestamp === undefined) {
            save();
        } else {
            // A scheduled refresh must not replace a wallpaper chosen while it was fetching.
            const request = store.get(timestampKey);
            request.onsuccess = () => {
                if (request.result === previousTimestamp) save();
            };
        }
    });
    return saved;
}

async function readWallpaperData(...keys) {
    const db = await openDatabase();
    try {
        const store = db.transaction(storeName, "readonly").objectStore(storeName);
        return await Promise.all(keys.map(key => getFromStore(store, key)));
    } finally {
        db.close();
    }
}

function getFromStore(store, key) {
    return new Promise((resolve, reject) => {
        const request = store.get(key);

        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject("Request error: " + event.target.errorCode);
    });
}

// Clear image data from IndexedDB
async function clearImageFromIndexedDB() {
    await writeWallpaperData(store => {
        deleteWallpaperSlideshow(store);
        store.delete("backgroundImage");
        store.delete(timestampKey);
        store.delete(imageTypeKey);
    });
}

async function canLoadWallpaperVideo(file) {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    try {
        return await new Promise(resolve => {
            video.onloadedmetadata = () => resolve(video.videoWidth > 0);
            video.onerror = () => resolve(false);
            video.src = url;
        });
    } finally {
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}

document.getElementById("imageUpload").addEventListener("change", async function (event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;

    // Some systems leave the MIME type blank for local video files.
    const extension = file.name.split(".").pop().toLowerCase();
    const hasVideoExtension = extension === "mp4" || extension === "webm";
    const blob = hasVideoExtension && (!file.type || file.type === "application/octet-stream")
        ? file.slice(0, file.size, `video/${extension}`)
        : file;

    try {
        const saved = await queueWallpaperOperation(async () => {
            if (blob.type.startsWith("video/") && !(await canLoadWallpaperVideo(blob))) {
                return false;
            }
            await saveWallpaperToIndexedDB(blob, false);
            setWallpaperSlideshow(null);
            setBackground(blob);
            notifyWallpaperChange();
            return true;
        });
        if (!saved) await alertPrompt(getTranslation("wallpaperVideoError"));
    } catch (error) {
        console.error("Error saving wallpaper:", error);
        await alertPrompt(getTranslation("wallpaperSaveError"));
    }
});

// Fetch and apply random image as background
const RANDOM_IMAGE_URL = "https://picsum.photos/1920/1080";

async function applyRandomImage(previousTimestamp) {
    try {
        const response = await fetch(RANDOM_IMAGE_URL);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (!(await saveWallpaperToIndexedDB(blob, true, previousTimestamp))) return;
        setWallpaperSlideshow(null);
        setBackground(blob);
        notifyWallpaperChange();
    } catch (error) {
        console.error("Error fetching random image:", error);
    }
}

// Function to update the background type attribute
function toggleBackgroundType(hasWallpaper) {
    document.body.setAttribute("data-bg", hasWallpaper ? "wallpaper" : "color");
}

// Check and update image on page load
function checkAndUpdateImage(refreshRandom = true) {
    return readWallpaperData("backgroundImage", timestampKey, imageTypeKey, wallpaperSlideshowKey)
        .then(([blob, savedTimestamp, imageType, slideshow]) => {
            if (imageType === "slideshow" && isWallpaperSlideshow(slideshow)) {
                setWallpaperSlideshow(slideshow);
                return renderWallpaperSlide();
            }

            setWallpaperSlideshow(null);
            const now = new Date();
            const lastUpdate = new Date(savedTimestamp);

            if (!blob || !savedTimestamp || isNaN(lastUpdate)) {
                clearBackground();
                return;
            }

            if (imageType === "upload") {
                setBackground(blob);
                return;
            }

            if (refreshRandom && lastUpdate.toDateString() !== now.toDateString()) {
                setBackground(blob);
                return applyRandomImage(savedTimestamp);
            }
            setBackground(blob);
        })
        .catch((error) => {
            console.warn("Unable to load image details:", error);
            clearBackground();
        });
}

// Event listeners for buttons
document.getElementById("uploadTrigger").addEventListener("click", () =>
    document.getElementById("imageUpload").click()
);

document.getElementById("clearImage").addEventListener("click", async function () {
    try {
        const [imageType] = await queueWallpaperOperation(() => readWallpaperData(imageTypeKey));
        if (!imageType) {
            await alertPrompt(translations[currentLanguage]?.Nobackgroundset || translations["en"].Nobackgroundset);
            return;
        }

        const confirmationMessage = translations[currentLanguage]?.clearbackgroundimage || translations["en"].clearbackgroundimage;
        if (await confirmPrompt(confirmationMessage)) {
            await queueWallpaperOperation(async () => {
                await clearImageFromIndexedDB();
                setWallpaperSlideshow(null);
                clearBackground();
                notifyWallpaperChange();
            });
        }
    } catch (error) {
        console.error(error);
    }
});

document.getElementById("randomImageTrigger").addEventListener("click", async () => {
    if (await confirmPrompt(getTranslation("confirmWallpaper"))) {
        await queueWallpaperOperation(() => applyRandomImage());
    }
});
