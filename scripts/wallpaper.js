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
const imageTypeKey = "imageType"; // "random", "upload", or "slideshow"

let currentWallpaperImageUrl = null;
const wallpaperVideo = document.getElementById("wallpaperVideo");
const reduceWallpaperMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let wallpaperOperations = Promise.resolve();
let currentBgUrl = null;
let pendingBgUrl = null;
let bgLoadToken = 0;
let bgOpId = 0;
let activeAutoRefreshOpId = null;
let displayedRandomBlob = null;
let displayedRandomInfo = null;

const wallpaperFadeKey = "wallpaperFadeEnabled"; // Key to store smooth fade-in preference (default on)

function isWallpaperFadeEnabled() {
    return localStorage.getItem(wallpaperFadeKey) !== "false";
}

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

function clearBackground() {
    ++bgLoadToken;
    const img = document.getElementById("bg-img");
    img.onload = img.onerror = null;
    img.removeAttribute("src");
    img.classList.remove("bg-visible");
    wallpaperVideo.classList.remove("bg-visible");
    if (wallpaperVideo.hasAttribute("src")) {
        wallpaperVideo.hidden = true;
        wallpaperVideo.pause();
        wallpaperVideo.removeAttribute("src");
        wallpaperVideo.load();
    }
    if (pendingBgUrl) {
        URL.revokeObjectURL(pendingBgUrl);
        pendingBgUrl = null;
    }
    if (currentBgUrl) {
        URL.revokeObjectURL(currentBgUrl);
        currentBgUrl = null;
    }
    localStorage.removeItem("hasWallpaper");
    displayedRandomBlob = displayedRandomInfo = null;
    updateBackgroundType("color");
    updateWallpaperSourceUI(null);
    updateWallpaperImage(null);
}

function updateWallpaperImage(url) {
    currentWallpaperImageUrl = url;
    document.dispatchEvent(new CustomEvent("wallpaperimagechange", { detail: url }));
}

document.addEventListener("visibilitychange", updateWallpaperPlayback);
reduceWallpaperMotion.addEventListener("change", updateWallpaperPlayback);

if (localStorage.getItem("hasWallpaper") === "true") {
    updateBackgroundType("upload");
}

function isValidWallpaperMime(type) {
    return !type || type === "application/octet-stream" || type.startsWith("image/");
}

// Keep the fade, accent sampling and URL cleanup in sync when switching media.
function setBackground(blob, bgType = "upload", infoData = null) {
    if (!(blob instanceof Blob)) return;
    const isVideo = bgType === "upload" && blob.type.startsWith("video/");
    if (!isVideo && !isValidWallpaperMime(blob.type)) {
        clearBackground();
        return;
    }

    const media = isVideo ? wallpaperVideo : document.getElementById("bg-img");
    const url = URL.createObjectURL(blob);
    const token = ++bgLoadToken;
    const fade = isWallpaperFadeEnabled();
    if (pendingBgUrl) URL.revokeObjectURL(pendingBgUrl);
    pendingBgUrl = url;
    displayedRandomBlob = bgType === "random" ? blob : null;
    displayedRandomInfo = infoData;
    updateWallpaperSourceUI(infoData);
    updateBackgroundType(bgType);
    localStorage.setItem("hasWallpaper", "true");

    media.classList.toggle("bg-no-fade", !fade);
    media.classList.remove("bg-visible");
    function reveal() {
        if (token !== bgLoadToken) return;
        if (currentBgUrl) URL.revokeObjectURL(currentBgUrl);
        currentBgUrl = url;
        pendingBgUrl = null;
        media.classList.add("bg-visible");
        updateWallpaperImage(isVideo ? null : url);
    }
    function loaded() {
        if (token !== bgLoadToken) return;
        if (fade) requestAnimationFrame(() => requestAnimationFrame(reveal));
        else reveal();
    }
    media.onerror = () => {
        if (token === bgLoadToken) clearBackground();
    };
    if (isVideo) {
        const img = document.getElementById("bg-img");
        img.onload = img.onerror = null;
        img.classList.remove("bg-visible");
        img.removeAttribute("src");
        wallpaperVideo.onloadeddata = loaded;
        wallpaperVideo.muted = true;
        wallpaperVideo.hidden = false;
        wallpaperVideo.src = url;
        updateWallpaperPlayback();
    } else {
        if (!wallpaperVideo.hidden) {
            wallpaperVideo.hidden = true;
            wallpaperVideo.pause();
            wallpaperVideo.removeAttribute("src");
            wallpaperVideo.load();
        }
        media.onload = loaded;
        media.src = url;
    }
}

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
async function saveWallpaperToIndexedDB(blob, isRandom, infoData = null, previousTimestamp) {
    let saved = false;
    await writeWallpaperData(store => {
        const save = () => {
            deleteWallpaperSlideshow(store);
            store.put(blob, "backgroundImage");
            store.put(new Date().toISOString(), timestampKey);
            store.put(isRandom ? "random" : "upload", imageTypeKey);
            if (infoData) store.put(infoData, "imageInfo");
            else store.delete("imageInfo");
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
        store.delete("imageInfo");
    });
}

async function canLoadWallpaperImage(blob) {
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return true;
    } catch {
        return false;
    } finally {
        URL.revokeObjectURL(url);
    }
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

    if (!blob.type.startsWith("video/") && !isValidWallpaperMime(blob.type)) return;
    try {
        const saved = await queueWallpaperOperation(async () => {
            const canLoad = blob.type.startsWith("video/") ? canLoadWallpaperVideo : canLoadWallpaperImage;
            if (!(await canLoad(blob))) return false;
            await saveWallpaperToIndexedDB(blob, false);
            setWallpaperSlideshow(null);
            setBackground(blob);
            notifyWallpaperChange();
            return true;
        });
        if (!saved) {
            const message = blob.type.startsWith("video/") ? "wallpaperVideoError" : "wallpaperImageError";
            await alertPrompt(getTranslation(message));
        }
    } catch (error) {
        console.error("Error saving wallpaper:", error);
        await alertPrompt(getTranslation("wallpaperSaveError"));
    }
});

function clearBingCache() {
    localStorage.removeItem("bingWallpaperIndex");
    localStorage.removeItem("bingWallpaperDate");
    localStorage.removeItem("bingWallpaperArchive");
}

// Fetch Bing wallpaper using official Image Archive API with 8-day rotation
async function fetchBingWallpaper(showAlert = true) {
    const unsupportedKey = showAlert ? "bingWallpaperUnsupported" : null;
    if (!isFirefox && !isChromiumBased) {
        if (showAlert) {
            await alertPrompt(getTranslation("bingWallpaperUnsupported"));
        }
        return null;
    }
    const hasPerm = await hasBingPermission();
    if (!hasPerm) {
        if (!showAlert) return null;
        const granted = await requestOptionalPermission({ origins: ["https://www.bing.com/*"] }, unsupportedKey);
        if (!granted) {
            return null;
        }
    }

    const todayStr = new Date().toDateString();
    const lastBingDate = localStorage.getItem("bingWallpaperDate");
    const lastBingIndexStr = localStorage.getItem("bingWallpaperIndex");

    let images = null;
    if (lastBingDate === todayStr) {
        try {
            const cached = JSON.parse(localStorage.getItem("bingWallpaperArchive") || "null");
            if (Array.isArray(cached) && cached.length > 0) {
                images = cached;
            }
        } catch {
            images = null;
        }
    }

    let freshArchive = false;
    if (!images) {
        const archiveResponse = await fetch("https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=en-US");
        if (!archiveResponse.ok) {
            throw new Error(`Bing API returned status ${archiveResponse.status}`);
        }
        const archiveData = await archiveResponse.json();
        if (!Array.isArray(archiveData?.images) || archiveData.images.length === 0) {
            throw new Error("No images found in Bing archive response");
        }
        images = archiveData.images.map(({ urlbase, copyright, copyrightlink, quiz, title }) => ({
            urlbase,
            copyright,
            copyrightlink,
            quiz,
            title
        }));
        freshArchive = true;
        try {
            localStorage.setItem("bingWallpaperArchive", JSON.stringify(images));
        } catch {
            // Ignore storage quota errors; rotation still works for this fetch
        }
    }

    let selectedIndex = 0;
    // First fetch should always select today's wallpaper (idx=0).
    // Subsequent random selections rotate through the available 8 images.
    if (!freshArchive && lastBingDate === todayStr && lastBingIndexStr !== null) {
        const prevIndex = parseInt(lastBingIndexStr, 10);
        selectedIndex = (!isNaN(prevIndex) ? (prevIndex + 1) : 1) % images.length;
    } else {
        selectedIndex = 0;
    }

    localStorage.setItem("bingWallpaperDate", todayStr);
    localStorage.setItem("bingWallpaperIndex", String(selectedIndex));

    const selectedImage = images[selectedIndex];
    if (!selectedImage?.urlbase || !selectedImage.urlbase.startsWith("/")) {
        throw new Error("Invalid Bing image URL base");
    }
    const quality = localStorage.getItem("wallpaperQuality") || "1080p";
    const resSuffix = {
        "720p": "_1366x768.jpg",
        "1080p": "_1920x1080.jpg",
        "original": "_UHD.jpg"
    }[quality] || "_1920x1080.jpg";

    const imageUrl = `https://www.bing.com${selectedImage.urlbase}${resSuffix}`;
    const imageResponse = await fetch(imageUrl);
    if (!imageResponse.ok) {
        throw new Error(`Failed to fetch Bing image file: ${imageResponse.status}`);
    }
    const blob = await imageResponse.blob();

    const infoData = {
        author: selectedImage.copyright || "Bing Wallpaper",
        url: selectedImage.copyrightlink || (selectedImage.quiz ? `https://www.bing.com${selectedImage.quiz}` : "https://www.bing.com"),
        downloadUrl: `https://www.bing.com${selectedImage.urlbase}_UHD.jpg`,
        title: selectedImage.title || "",
        isBing: true
    };

    return { blob, infoData };
}

// Fetch random wallpaper from Picsum
async function fetchPicsumWallpaper() {
    const quality = localStorage.getItem("wallpaperQuality") || "1080p";
    const dimensions = {
        "720p": { width: 1280, height: 720 },
        "1080p": { width: 1920, height: 1080 },
        "original": { width: 3840, height: 2160 }
    }[quality] || { width: 1920, height: 1080 };

    const response = await fetch(`https://picsum.photos/${dimensions.width}/${dimensions.height}`);
    if (!response.ok) {
        throw new Error(`Picsum request failed: ${response.status}`);
    }
    const blob = await response.blob();

    let infoData = null;
    try {
        const redirectedUrl = response.url;
        const match = redirectedUrl.match(/\/id\/(\d+)\//);
        if (match) {
            const photoId = match[1];
            const infoResponse = await fetch(`https://picsum.photos/id/${photoId}/info`);
            if (infoResponse.ok) {
                infoData = await infoResponse.json();
            }
        }
    } catch (infoError) {
        console.error("Error fetching wallpaper metadata:", infoError);
    }

    return { blob, infoData };
}

// Fetch and apply random image as background
async function applyRandomImage(showConfirmation = true, isManual = true, previousTimestamp) {
    if (showConfirmation && !(await confirmPrompt(
        getTranslation("confirmWallpaper")
    ))) {
        return;
    }
    const opId = ++bgOpId;
    if (!isManual) {
        activeAutoRefreshOpId = opId;
    }
    const randomBtn = showConfirmation ? document.getElementById("randomImageTrigger") : null;
    const randomLabel = randomBtn ? document.getElementById("randomWallpaperActionText") : null;
    if (randomBtn) {
        randomBtn.classList.add("is-loading");
        randomBtn.disabled = true;
        randomBtn.setAttribute("aria-busy", "true");
        if (randomLabel) {
            randomLabel.textContent =
                getTranslation("fetchingWallpaper");
        }
    }
    try {
        const source = localStorage.getItem("wallpaperSource") || "picsum";
        let result;
        if (source === "bing") {
            result = await fetchBingWallpaper(Boolean(isManual));
        } else {
            result = await fetchPicsumWallpaper();
        }
        if (!result || opId !== bgOpId) return;

        const { blob, infoData } = result;
        await queueWallpaperOperation(async () => {
            if (opId !== bgOpId) return;
            const saved = await saveWallpaperToIndexedDB(blob, true, infoData, previousTimestamp);
            if (!saved) return;
            if (source === "picsum") clearBingCache();
            setWallpaperSlideshow(null);
            setBackground(blob, "random", infoData);
            notifyWallpaperChange();
        });
    } catch (error) {
        console.error("Error fetching random image:", error);
    } finally {
        if (activeAutoRefreshOpId === opId) activeAutoRefreshOpId = null;
        if (randomBtn) {
            randomBtn.classList.remove("is-loading");
            randomBtn.disabled = false;
            randomBtn.removeAttribute("aria-busy");
            if (randomLabel) {
                randomLabel.textContent =
                    getTranslation("fetchRandomWallpaper");
            }
        }
    }
}

// Function to update the background type attributes
function updateBackgroundType(bgType) {
    const isRandom = bgType === "random";
    const hasWallpaper = bgType !== "color";

    document.body.setAttribute("data-bg", hasWallpaper ? "wallpaper" : "color");
    document.body.setAttribute("data-bg-type", bgType);

    // Block focus and dragging right away, not only once the collapse animation ends
    document.getElementById("opacityBarControl")?.toggleAttribute("inert", !hasWallpaper);

    const downloadBtn = document.getElementById("downloadWallpaper");
    if (downloadBtn) {
        downloadBtn.classList.toggle("hidden", !isRandom);
        if (!isRandom) {
            downloadBtn.setAttribute("tabindex", "-1");
            downloadBtn.setAttribute("aria-hidden", "true");
        } else {
            downloadBtn.removeAttribute("tabindex");
            downloadBtn.removeAttribute("aria-hidden");
        }
    }

    const clearBtn = document.getElementById("clearImage");
    if (clearBtn) {
        clearBtn.classList.toggle("hidden", !hasWallpaper);
        if (!hasWallpaper) {
            clearBtn.setAttribute("tabindex", "-1");
            clearBtn.setAttribute("aria-hidden", "true");
        } else {
            clearBtn.removeAttribute("tabindex");
            clearBtn.removeAttribute("aria-hidden");
        }
    }

    const fadeToggle = document.getElementById("wallpaperFadeToggle");
    if (fadeToggle) {
        fadeToggle.checked = isWallpaperFadeEnabled();
        if (!hasWallpaper) {
            fadeToggle.setAttribute("tabindex", "-1");
            fadeToggle.setAttribute("aria-hidden", "true");
        } else {
            fadeToggle.removeAttribute("tabindex");
            fadeToggle.removeAttribute("aria-hidden");
        }
    }

    const randomToggle = document.getElementById("randomWallpaperToggle");
    if (randomToggle) {
        randomToggle.checked = localStorage.getItem("autoDailyWallpaper") !== "false";
    }

    const optionControls = [
        document.getElementById("randomWallpaperToggle"),
        document.getElementById("wallpaperQuality"),
        document.getElementById("wallpaperSourceSelect"),
        document.getElementById("showAttributionCheckbox")
    ];
    optionControls.forEach((ctrl) => {
        if (ctrl) {
            if (!isRandom) {
                ctrl.setAttribute("tabindex", "-1");
                ctrl.setAttribute("aria-hidden", "true");
            } else {
                ctrl.removeAttribute("tabindex");
                ctrl.removeAttribute("aria-hidden");
            }
        }
    });
}

function isSafeHttpUrl(urlStr) {
    try {
        if (!urlStr) return false;
        const parsed = new URL(urlStr);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}

// Helper function to validate Unsplash URLs
function isValidUnsplashUrl(urlStr) {
    try {
        if (!urlStr) return false;
        const parsed = new URL(urlStr);
        return parsed.protocol === "https:" && (parsed.hostname === "unsplash.com" || parsed.hostname.endsWith(".unsplash.com"));
    } catch (e) {
        return false;
    }
}

// Function to show/hide the wallpaper source attribution link
function updateWallpaperSourceUI(infoData) {
    const sourceContainer = document.getElementById("wallpaperSource");
    if (!sourceContainer) return;

    const showAttribution = localStorage.getItem("showWallpaperAttribution") === "true";
    const attributionCheckbox = document.getElementById("showAttributionCheckbox");
    if (attributionCheckbox) {
        attributionCheckbox.checked = showAttribution;
    }

    if (showAttribution && infoData && infoData.author) {
        const prefixElement = document.getElementById("wallpaperSourcePrefix");
        const linkElement = document.getElementById("wallpaperSourceLink");
        const photoByText = getTranslation("photoBy");

        const fullCredit = infoData.author;
        const creditMatch = infoData.isBing ? fullCredit.match(/\(\s*©\s*([^)]+)\)/) : null;
        const displayAuthor = creditMatch ? creditMatch[1].trim() : fullCredit;

        prefixElement.textContent = infoData.isBing && !creditMatch ? "" : `${photoByText} `;
        linkElement.textContent = displayAuthor;
        linkElement.title = infoData.isBing ? fullCredit : "";
        linkElement.href = isSafeHttpUrl(infoData.url) ? infoData.url : "#";
        sourceContainer.style.display = "block";
    } else {
        sourceContainer.style.display = "none";
    }
}

// Check and update image on page load
async function checkAndUpdateImage(refreshRandom = true) {
    try {
        const [blob, savedTimestamp, imageType, infoData, slideshow] = await readWallpaperData(
            "backgroundImage", timestampKey, imageTypeKey, "imageInfo", wallpaperSlideshowKey
        );
        if (imageType === "slideshow" && isWallpaperSlideshow(slideshow)) {
            setWallpaperSlideshow(slideshow);
            return await renderWallpaperSlide();
        }
        setWallpaperSlideshow(null);
        const lastUpdate = new Date(savedTimestamp);
        if (!blob || !savedTimestamp || isNaN(lastUpdate)) {
            clearBackground();
            return;
        }
        setBackground(blob, imageType, infoData);
        const autoDaily = localStorage.getItem("autoDailyWallpaper") !== "false";
        if (refreshRandom && imageType === "random" && autoDaily && lastUpdate.toDateString() !== new Date().toDateString()) {
            // Fetch outside the write queue so an upload can supersede an in-flight refresh.
            applyRandomImage(false, false, savedTimestamp);
        }
    } catch (error) {
        console.warn("Unable to load image details:", error);
        clearBackground();
    }
}

// Event listeners for buttons
document.getElementById("uploadTrigger").addEventListener("click", () =>
    document.getElementById("imageUpload").click()
);

document.getElementById("clearImage").addEventListener("click", async function () {
    try {
        const [imageType] = await queueWallpaperOperation(() => readWallpaperData(imageTypeKey));
        if (!imageType && document.body.dataset.bg !== "wallpaper") {
            await alertPrompt(getTranslation("Nobackgroundset"));
            return;
        }
        if (await confirmPrompt(getTranslation("clearbackgroundimage"))) {
            await queueWallpaperOperation(async () => {
                await clearImageFromIndexedDB();
                setWallpaperSlideshow(null);
                clearBackground();
                notifyWallpaperChange();
                const fileInput = document.getElementById("imageUpload");
                if (fileInput) fileInput.value = "";

                localStorage.removeItem("autoDailyWallpaper");
                localStorage.removeItem("wallpaperSource");
                clearBingCache();
                const sourceSelect = document.getElementById("wallpaperSourceSelect");
                if (sourceSelect) {
                    sourceSelect.value = "picsum";
                    sourceSelect.dispatchEvent(new Event("change"));
                    localStorage.removeItem("wallpaperSource");
                }
            });
        }
    } catch (error) {
        console.error(error);
    }
});

document.getElementById("randomImageTrigger").addEventListener("click", applyRandomImage);

// Keyboard shortcut for random wallpaper
let randomWallpaperRunning = false;
let lastRandomWallpaperTime = 0;

globalThis.chrome?.runtime?.onMessage?.addListener((message) => {
    if (message.action !== "random-wallpaper") {
        return;
    }

    chrome.tabs?.getCurrent?.((tab) => {
        if (tab?.id !== message.tabId) {
            return;
        }

        const now = Date.now();

        // Ignore if previous request is still loading
        if (randomWallpaperRunning) {
            return;
        }

        // Ignore if less than 1 second since previous wallpaper change
        if (now - lastRandomWallpaperTime < 1000) {
            return;
        }

        randomWallpaperRunning = true;

        applyRandomImage(false, true)
            .then(() => {
                lastRandomWallpaperTime = Date.now();
            })
            .finally(() => {
                randomWallpaperRunning = false;
            });
    });
});

// Smooth Wallpaper Fade-In Toggle switch listener
const wallpaperFadeToggle = document.getElementById("wallpaperFadeToggle");
if (wallpaperFadeToggle) {
    wallpaperFadeToggle.checked = isWallpaperFadeEnabled();
    wallpaperFadeToggle.addEventListener("change", (e) => {
        const enabled = e.target.checked;
        localStorage.setItem(wallpaperFadeKey, enabled ? "true" : "false");
        const img = wallpaperVideo.hidden ? document.getElementById("bg-img") : wallpaperVideo;
        if (img) {
            img.classList.toggle("bg-no-fade", !enabled);
        }
    });
}

// Random Wallpaper Daily Auto-Fetch Toggle switch listener
const randomToggle = document.getElementById("randomWallpaperToggle");
if (randomToggle) {
    randomToggle.checked = localStorage.getItem("autoDailyWallpaper") !== "false";
    randomToggle.addEventListener("change", (e) => {
        localStorage.setItem("autoDailyWallpaper", e.target.checked ? "true" : "false");
        if (!e.target.checked && activeAutoRefreshOpId !== null && activeAutoRefreshOpId === bgOpId) {
            ++bgOpId;
            activeAutoRefreshOpId = null;
        }
    });
}

// Attribution Toggle switch listener
const attributionCheckbox = document.getElementById("showAttributionCheckbox");
if (attributionCheckbox) {
    attributionCheckbox.checked = localStorage.getItem("showWallpaperAttribution") === "true";
    attributionCheckbox.addEventListener("change", (e) => {
        localStorage.setItem("showWallpaperAttribution", e.target.checked ? "true" : "false");
        const isRandom = document.body.getAttribute("data-bg-type") === "random";
        updateWallpaperSourceUI(isRandom && displayedRandomInfo ? displayedRandomInfo : null);
    });
}

// Quality and Source Select persistence
const qualitySelect = document.getElementById("wallpaperQuality");
if (qualitySelect) {
    qualitySelect.value = localStorage.getItem("wallpaperQuality") || "1080p";
    qualitySelect.addEventListener("change", (e) => {
        localStorage.setItem("wallpaperQuality", e.target.value);
    });
}

// Helper to check host permissions for Bing (Chrome MV3 optional host permissions)
async function hasBingPermission() {
    const permApi = isFirefox ? browser?.permissions : (isChromiumBased ? chrome?.permissions : null);
    if (!permApi?.contains) return false;
    return isFirefox
        ? Boolean(await permApi.contains({ origins: ["https://www.bing.com/*"] }))
        : new Promise((resolve) => {
            permApi.contains({ origins: ["https://www.bing.com/*"] }, (granted) => {
                resolve(chrome.runtime.lastError ? false : Boolean(granted));
            });
        });
}

const sourceSelect = document.getElementById("wallpaperSourceSelect");
if (sourceSelect) {
    sourceSelect.value = localStorage.getItem("wallpaperSource") || "picsum";
    sourceSelect.addEventListener("change", async (e) => {
        const previousSource = localStorage.getItem("wallpaperSource") || "picsum";
        if (e.target.value === "bing") {
            const granted = await requestOptionalPermission(
                { origins: ["https://www.bing.com/*"] },
                "bingWallpaperUnsupported"
            );
            if (!granted) {
                sourceSelect.value = previousSource;
                return;
            }
        }
        localStorage.setItem("wallpaperSource", e.target.value);
    });
}

// Function to download the current background image displayed in this tab
async function downloadWallpaper() {
    try {
        const blob = displayedRandomBlob;
        const infoData = displayedRandomInfo;
        if (!blob || document.body.getAttribute("data-bg-type") !== "random") {
            return;
        }

        // For random wallpaper with valid Unsplash attribution, trigger direct high-res download when online
        if (navigator.onLine && infoData && isValidUnsplashUrl(infoData.url)) {
            const unsplashMatch = infoData.url.match(/photos\/([a-zA-Z0-9_-]+)/);
            if (unsplashMatch) {
                const photoId = unsplashMatch[1];
                const unsplashDownloadUrl = `https://unsplash.com/photos/${photoId}/download?force=true`;

                // Trigger direct download from Unsplash (bypasses Picsum compression)
                const a = document.createElement("a");
                a.href = unsplashDownloadUrl;
                a.target = "_blank";
                a.rel = "noopener noreferrer";
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                return;
            }
        }

        // Determine file blob (for Bing, fetch full original UHD resolution when online)
        let downloadBlob = blob;
        if (navigator.onLine && infoData && infoData.isBing && infoData.downloadUrl && isSafeHttpUrl(infoData.downloadUrl)) {
            try {
                const uhdResponse = await fetch(infoData.downloadUrl);
                if (uhdResponse.ok) {
                    downloadBlob = await uhdResponse.blob();
                }
            } catch (uhdError) {
                console.warn("Bing UHD download failed, falling back to displayed wallpaper:", uhdError);
            }
        }

        const extMap = {
            "image/png": "png",
            "image/webp": "webp",
            "image/gif": "gif",
            "image/jpeg": "jpg"
        };
        const extension = extMap[downloadBlob.type] || "jpg";

        // Fallback: date-based filename for blobs without Unsplash metadata
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const sanitizedTitle = (infoData && infoData.isBing && infoData.title)
            ? infoData.title.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "")
            : "";
        const fileName = sanitizedTitle
            ? `bing-${sanitizedTitle}.${extension}`
            : `wallpaper-${year}-${month}-${day}.${extension}`;

        // Create temporary link and trigger download for blob fallback
        const url = URL.createObjectURL(downloadBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
        console.error("Error downloading wallpaper:", error);
    }
}

document.getElementById("downloadWallpaper").addEventListener("click", downloadWallpaper);
