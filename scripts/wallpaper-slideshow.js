/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 */

const wallpaperSlideshowKey = "wallpaperSlideshow";
const wallpaperSlidePrefix = "wallpaperSlide:";
const folderInput = document.getElementById("wallpaperFolderInput");
const folderStatus = document.getElementById("wallpaperFolderStatus");
const slideshowControls = document.getElementById("wallpaperSlideshowControls");
const slideshowInterval = document.getElementById("wallpaperInterval");
const slideshowShuffle = document.getElementById("wallpaperShuffle");
const slideshowIntervals = Array.from(slideshowInterval.options, option => Number(option.value));

let wallpaperSlideshow = null;
let wallpaperSlideTimer;
let displayedSlide;

function deleteWallpaperSlideshow(store) {
    store.delete(wallpaperSlideshowKey);
    store.delete(IDBKeyRange.bound(wallpaperSlidePrefix, `${wallpaperSlidePrefix}\uffff`));
}

function isWallpaperSlideshow(state) {
    return state && Array.isArray(state.order) && state.order.length > 0 &&
        slideshowIntervals.includes(state.minutes) && Number.isFinite(state.startedAt);
}

function notifyWallpaperChange() {
    ++bgOpId;
    localStorage.setItem("wallpaperSyncTimestamp", String(Date.now()));
}

function setWallpaperSlideshow(state) {
    clearTimeout(wallpaperSlideTimer);
    wallpaperSlideshow = state;
    displayedSlide = undefined;
    slideshowControls.disabled = !state;
    folderStatus.hidden = !state;
    if (state) {
        slideshowInterval.value = state.minutes;
        slideshowShuffle.checked = state.shuffle;
    }
    updateWallpaperFolderStatus();
}

function updateWallpaperFolderStatus() {
    const state = wallpaperSlideshow;
    folderStatus.textContent = state
        ? getTranslation("wallpaperFolderStatus")
            .replace(/\{(folder|count)\}/g, (_, key) => key === "folder" ? state.folder : state.order.length)
        : "";
}

// Derive the slide from a shared start time so tabs agree without writing on every switch.
function getWallpaperSlidePosition(state) {
    const duration = state.minutes * 60_000;
    const elapsed = Math.max(0, Date.now() - state.startedAt);
    const index = Math.floor(elapsed / duration) % state.order.length;
    return { slide: state.order[index], delay: duration - elapsed % duration };
}

async function renderWallpaperSlide() {
    clearTimeout(wallpaperSlideTimer);
    const state = wallpaperSlideshow;
    if (!state) return;

    const { slide, delay } = getWallpaperSlidePosition(state);
    if (state.order.length > 1 && !document.hidden) {
        wallpaperSlideTimer = setTimeout(queueWallpaperSlide, delay);
    }
    if (displayedSlide !== slide) {
        const [blob] = await readWallpaperData(wallpaperSlidePrefix + slide);
        if (blob instanceof Blob) {
            setBackground(blob, "slideshow");
            displayedSlide = slide;
        }
    }
}

function queueWallpaperSlide() {
    queueWallpaperOperation(renderWallpaperSlide).catch(error => {
        console.warn("Unable to load slideshow image:", error);
    });
}

function createWallpaperSlideOrder(count, shuffle) {
    const order = Array.from({ length: count }, (_, index) => index);
    if (shuffle) {
        for (let index = order.length - 1; index > 0; index--) {
            const other = Math.floor(Math.random() * (index + 1));
            [order[index], order[other]] = [order[other], order[index]];
        }
    }
    return order;
}

async function importWallpaperFolder(images, folder) {
    const minutes = Number(slideshowInterval.value);
    const shuffle = slideshowShuffle.checked;
    const state = {
        folder, minutes, shuffle,
        order: createWallpaperSlideOrder(images.length, shuffle),
        startedAt: Date.now()
    };
    await writeWallpaperData(store => {
        deleteWallpaperSlideshow(store);
        store.delete("backgroundImage");
        store.delete("imageInfo");
        store.delete(timestampKey);
        images.forEach((image, index) => store.put(image, wallpaperSlidePrefix + index));
        store.put(state, wallpaperSlideshowKey);
        store.put("slideshow", imageTypeKey);
    });
    setWallpaperSlideshow(state);
    notifyWallpaperChange();
    await renderWallpaperSlide();
}

async function updateWallpaperSlideshow(minutes, shuffle) {
    await writeWallpaperData(store => {
        const request = store.get(wallpaperSlideshowKey);
        request.onsuccess = () => {
            const state = request.result;
            if (!isWallpaperSlideshow(state)) return;
            const { slide } = getWallpaperSlidePosition(state);
            const order = shuffle === state.shuffle
                ? state.order
                : createWallpaperSlideOrder(state.order.length, shuffle);
            // Keep the current image when changing settings.
            const startedAt = Date.now() - order.indexOf(slide) * minutes * 60_000;
            store.put({ ...state, minutes, shuffle, order, startedAt }, wallpaperSlideshowKey);
        };
    });
    notifyWallpaperChange();
    await checkAndUpdateImage(false);
}

async function runWallpaperLibraryAction(operation) {
    try {
        await queueWallpaperOperation(operation);
    } catch (error) {
        console.error("Unable to update wallpaper slideshow:", error);
        await queueWallpaperOperation(() => checkAndUpdateImage(false));
        await alertPrompt(getTranslation("wallpaperSaveError"));
    }
}

document.getElementById("wallpaperFolderTrigger").addEventListener("click", () => folderInput.click());
folderInput.addEventListener("change", async () => {
    const files = Array.from(folderInput.files);
    folderInput.value = "";
    if (!files.length) return;

    const candidates = files.filter(file => file.size > 0 && (
        file.type.startsWith("image/") ||
        (!file.type && /\.(avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(file.name))
    ));
    await runWallpaperLibraryAction(() => validateAndImportFolder(candidates));
});

async function validateAndImportFolder(candidates) {
    // Decode one file at a time to bound memory use for large folders.
    const images = [];
    for (const file of candidates) {
        if (await canLoadWallpaperImage(file)) images.push(file);
    }
    if (!images.length) {
        alertPrompt(getTranslation("wallpaperFolderEmpty"));
        return;
    }

    const folder = images[0].webkitRelativePath.split("/")[0];
    const collator = new Intl.Collator(undefined, { numeric: true });
    images.sort((left, right) => collator.compare(left.webkitRelativePath, right.webkitRelativePath));
    await importWallpaperFolder(images, folder);
}

slideshowControls.addEventListener("change", () => {
    const minutes = Number(slideshowInterval.value);
    const shuffle = slideshowShuffle.checked;
    return runWallpaperLibraryAction(() => updateWallpaperSlideshow(minutes, shuffle));
});
document.getElementById("languageSelector").addEventListener("change", updateWallpaperFolderStatus);

document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(wallpaperSlideTimer);
    else if (wallpaperSlideshow) queueWallpaperSlide();
});
window.addEventListener("storage", event => {
    if (event.key !== "wallpaperSyncTimestamp") return;
    ++bgOpId;
    queueWallpaperOperation(() => checkAndUpdateImage(false));
});

queueWallpaperOperation(checkAndUpdateImage);
