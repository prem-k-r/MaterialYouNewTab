/*
 * Material You New Tab
 * Copyright (c) 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

// -------------------- Backup-Restore Settings ----------------------
document.getElementById("backupBtn").addEventListener("click", backupData);
document.getElementById("restoreBtn").addEventListener("click", () => document.getElementById("fileInput").click());
document.getElementById("fileInput").addEventListener("change", validateAndRestoreData);

// Backup data from localStorage and IndexedDB
async function backupData() {
    try {
        const backup = { localStorage: {}, indexedDB: {} };

        // Backup localStorage
        for (let key in localStorage) {
            if (localStorage.hasOwnProperty(key)) {
                backup.localStorage[key] = localStorage.getItem(key);
            }
        }

        // Backup IndexedDB (ImageDB)
        backup.indexedDB = await backupIndexedDB();

        // Generate filename with current date (format: DDMMYYYY)
        const date = new Date();
        const formattedDate = `${String(date.getDate()).padStart(2, "0")}${String(date.getMonth() + 1).padStart(2, "0")}${date.getFullYear()}`;
        const fileName = `MYNT_Backup_${formattedDate}.json`;

        // Create and download the backup file
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        console.log("Backup completed successfully!");
    } catch (error) {
        await alertPrompt((getTranslation("failedbackup")) + error.message);
    }
}

// Validate and restore data from a backup file
async function validateAndRestoreData(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;

    try {
        const backup = JSON.parse(await file.text());
        await restoreData(backup);
        await alertPrompt(getTranslation("restorecompleted"));
        location.reload();
    } catch (error) {
        const message = error?.message ?? String(error);
        await alertPrompt(message === getTranslation("invalidBackup") ? message : getTranslation("restorefailed") + message);
    }
}

// True only for plain objects (rejects null, arrays, and other non-plain types)
function isPlainObject(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

// Backup IndexedDB: Extract data from ImageDB -> backgroundImages
async function backupIndexedDB() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, "readonly");
        const store = transaction.objectStore(storeName);
        const data = {};

        store.getAllKeys().onsuccess = (keysEvent) => {
            const keys = keysEvent.target.result;

            if (!keys.length) {
                resolve({});
                return;
            }

            let pending = keys.length;
            keys.forEach(key => {
                store.get(key).onsuccess = (getEvent) => {
                    const value = getEvent.target.result;
                    if (value instanceof Blob) {
                        // Convert Blob to Base64 for JSON compatibility
                        const reader = new FileReader();
                        reader.onload = () => {
                            data[key] = { blob: reader.result, isBlob: true };
                            if (--pending === 0) resolve(data);
                        };
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(value);
                    } else {
                        data[key] = value;
                        if (--pending === 0) resolve(data);
                    }
                };
            });
        };

        transaction.onerror = () => reject(transaction.error);
    });
}

async function validateBackupWallpaper(wallpaper) {
    const type = wallpaper.get(imageTypeKey);
    const slideKeys = [...wallpaper.keys()].filter(key => key.startsWith(wallpaperSlidePrefix));
    const image = wallpaper.get("backgroundImage");
    const timestamp = wallpaper.get(timestampKey);
    const slideshow = wallpaper.get(wallpaperSlideshowKey);
    const invalid = () => new Error(getTranslation("invalidBackup"));

    if (wallpaper.has("imageInfo")) {
        const info = wallpaper.get("imageInfo");
        if (type !== "random" || !isPlainObject(info) || typeof info.author !== "string" ||
            ["url", "downloadUrl", "title"].some(key => key in info && typeof info[key] !== "string")) {
            throw invalid();
        }
    }
    if (type === "slideshow") {
        if (!isWallpaperSlideshow(slideshow) || typeof slideshow.folder !== "string" ||
            typeof slideshow.shuffle !== "boolean" || wallpaper.has("backgroundImage") || wallpaper.has(timestampKey) ||
            slideKeys.length !== slideshow.order.length || new Set(slideshow.order).size !== slideshow.order.length ||
            !slideshow.order.every(index => Number.isInteger(index) && index >= 0 && index < slideKeys.length &&
                wallpaper.has(wallpaperSlidePrefix + index))) {
            throw invalid();
        }
        for (const key of slideKeys) {
            await validateBackupMedia(wallpaper.get(key), false);
        }
    } else {
        if (slideKeys.length || wallpaper.has(wallpaperSlideshowKey)) throw invalid();
        if (wallpaper.has("backgroundImage") || wallpaper.has(imageTypeKey) || wallpaper.has(timestampKey)) {
            if ((type !== "upload" && type !== "random") || typeof timestamp !== "string" ||
                !Number.isFinite(Date.parse(timestamp))) throw invalid();
            await validateBackupMedia(image, type === "upload");
        }
    }
}

async function validateBackupMedia(blob, allowVideo) {
    if (!(blob instanceof Blob) || !blob.size) throw new Error(getTranslation("invalidBackup"));
    if (blob.type.startsWith("video/")) {
        if (!allowVideo || !(await canLoadWallpaperVideo(blob))) throw new Error(getTranslation("invalidBackup"));
        return;
    }

    if (!(await canLoadWallpaperImage(blob))) throw new Error(getTranslation("invalidBackup"));
}

function replaceSettings(entries) {
    localStorage.clear();
    for (const [key, value] of entries) {
        localStorage.setItem(key, value);
    }
}

async function restoreData(backup) {
    if (!isPlainObject(backup) || !isPlainObject(backup.localStorage) || !isPlainObject(backup.indexedDB)) {
        throw new Error(getTranslation("invalidBackup"));
    }
    const settings = Object.entries(backup.localStorage);
    if (settings.some(([, value]) => typeof value !== "string")) {
        throw new Error(getTranslation("invalidBackup"));
    }
    const wallpaper = new Map(Object.entries(backup.indexedDB).map(([key, value]) => [
        key, value?.isBlob ? base64ToBlob(value.blob) : value
    ]));
    await validateBackupWallpaper(wallpaper);

    await queueWallpaperOperation(async () => {
        let previousSettings;
        try {
            await writeWallpaperData(store => {
                store.clear();
                for (const [key, value] of wallpaper) {
                    store.put(value, key);
                }
                // Apply settings while IndexedDB can still abort if localStorage rejects a write.
                previousSettings = Object.entries(localStorage);
                replaceSettings(settings);
                notifyWallpaperChange();
            });
        } catch (error) {
            if (previousSettings) replaceSettings(previousSettings);
            throw error;
        }
    });
}

// Helper: Convert Base64 string to Blob
function base64ToBlob(dataUrl) {
    const parts = typeof dataUrl === "string" && /^data:([^,]*?);base64,([\s\S]*)$/i.exec(dataUrl);
    if (!parts) throw new Error(getTranslation("invalidBackup"));
    const [, mime, data] = parts;
    const binary = atob(data);
    const array = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        array[i] = binary.charCodeAt(i);
    }
    return new Blob([array], { type: mime });
}

// ------------------- Reset Settings ----------------------------
const resetbtn = document.getElementById("resetsettings");

// Clear localStorage and reload the page
resetbtn.addEventListener("click", async () => {
    const confirmationMessage = getTranslation("confirmRestore");

    if (await confirmPrompt(confirmationMessage)) {
        localStorage.clear();
        if (document.body.dataset.bg === "wallpaper") localStorage.setItem("hasWallpaper", "true");
        location.reload();
    }
});
