/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 */

// Persistent IndexedDB favicon cache (7-day TTL, stale-while-revalidate)
// and 2-tone solid monochrome adaptive icon mask generator.
const faviconCache = (() => {
    const DB_NAME = "FaviconCacheDB";
    const DB_VERSION = 2;
    const STORE_NAME = "favicons";
    const META_STORE_NAME = "meta";
    const META_GEN_KEY = "generation";
    const CHANNEL_NAME = "mynt-favicon-cache";
    const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
    const RETRY_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours after failed refresh
    const TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000; // Update lastUsedAt at most daily
    const MAX_CACHE_ENTRIES = 200;
    const MAX_FAVICON_BYTES = 512 * 1024;
    const MASK_SIZE = 128;
    const ADAPTIVE_MASK_VERSION = 1;
    const FAVICON_HOST_ORIGINS = [
        "https://s2.googleusercontent.com/*",
        "https://*.gstatic.com/*"
    ];
    const PERM_PROMPTED_KEY = "faviconCachePermPrompted";

    let dbPromise = null;
    let hostPermGranted = false;
    let hostPermChecked = false;
    let permCheckPromise = null;
    let permPromptInflight = null;
    let cacheEpoch = 0;
    let syncedGeneration = 0;
    const broadcastChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL_NAME) : null;

    // In-memory mirrors for zero-latency tab renders & deduplication
    const memoryEntries = new Map(); // hostname -> IDB record
    const sessionUrls = new Map();   // key -> { rawUrl, adaptiveUrl }
    const inflightFetches = new Map(); // hostname -> Promise<entry | null>
    const inflightMaskUpgrades = new Map(); // hostname -> Promise<void>
    const inflightLocalMasks = new Map(); // url -> Promise<string | null>
    const pendingImgUpdates = new Map(); // hostname -> Set<WeakRef<HTMLImageElement>>
    const fallbackHandlers = new WeakMap(); // img -> () => void

    function isPublicHostname(host) {
        if (typeof host !== "string" || !host) return false;
        const h = host.toLowerCase();
        if (h.includes("%") || h.startsWith(".") || h.endsWith(".") || h.includes("..")) return false;
        if (h.includes("[") || h.includes("]") || h.includes(":")) return false;
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return false;
        if (/\.(?:local|localhost|internal|invalid|test|lan|home\.arpa)$/.test(h)) return false;
        const labels = h.split(".");
        if (labels.length < 2) return false;
        const tld = labels[labels.length - 1];
        return tld.length >= 2 && !/^\d+$/.test(tld);
    }

    function isValidImageBlob(blob) {
        return blob instanceof Blob &&
            blob.size > 0 &&
            blob.size <= MAX_FAVICON_BYTES &&
            typeof blob.type === "string" &&
            blob.type.startsWith("image/");
    }

    function getGoogleFaviconUrl(hostname) {
        return `https://s2.googleusercontent.com/s2/favicons?domain_url=https://${hostname}&sz=256`;
    }

    // --------------------- Host Permissions ---------------------

    function getPermApi() {
        return (typeof isFirefox !== "undefined" && isFirefox)
            ? globalThis.browser?.permissions
            : ((typeof isChromiumBased !== "undefined" && isChromiumBased)
                ? globalThis.chrome?.permissions
                : null);
    }

    function checkHostPermission() {
        if (permCheckPromise) return permCheckPromise;

        const permApi = getPermApi();
        if (!permApi?.contains) {
            hostPermGranted = false;
            hostPermChecked = true;
            permCheckPromise = Promise.resolve(false);
            return permCheckPromise;
        }

        permCheckPromise = (async () => {
            try {
                const granted = (typeof isFirefox !== "undefined" && isFirefox)
                    ? Boolean(await permApi.contains({ origins: FAVICON_HOST_ORIGINS }))
                    : await new Promise(resolve => permApi.contains({ origins: FAVICON_HOST_ORIGINS }, result => {
                        resolve(chrome.runtime.lastError ? false : Boolean(result));
                    }));
                hostPermGranted = granted;
            } catch {
                hostPermGranted = false;
            } finally {
                hostPermChecked = true;
            }
            return hostPermGranted;
        })();

        return permCheckPromise;
    }

    function hasCachedHostPermission() {
        return hostPermGranted;
    }

    // Must be called directly inside a user gesture handler (click/change) with no prior await.
    function requestHostPermission(markPrompted = false) {
        if (hostPermGranted) return Promise.resolve(true);
        if (permPromptInflight) return permPromptInflight;
        if (typeof requestOptionalPermission !== "function") {
            return Promise.resolve(false);
        }

        permPromptInflight = requestOptionalPermission({ origins: FAVICON_HOST_ORIGINS })
            .then(granted => {
                hostPermGranted = Boolean(granted);
                hostPermChecked = true;
                permCheckPromise = Promise.resolve(hostPermGranted);
                if (markPrompted) {
                    try {
                        localStorage.setItem(PERM_PROMPTED_KEY, "1");
                    } catch { /* ignore storage errors */ }
                }
                return hostPermGranted;
            })
            .finally(() => {
                permPromptInflight = null;
            });

        return permPromptInflight;
    }

    function shouldPromptOnce() {
        if (hostPermGranted) return false;
        if (typeof isChromiumBased === "undefined" || !isChromiumBased) return false;
        try {
            return localStorage.getItem(PERM_PROMPTED_KEY) !== "1";
        } catch {
            return false;
        }
    }

    // --------------------- IndexedDB Storage ---------------------

    function clearLocalMirror(newGen = null) {
        cacheEpoch++;
        if (typeof newGen === "number" && newGen > syncedGeneration) {
            syncedGeneration = newGen;
        }
        memoryEntries.clear();
        pendingImgUpdates.clear();
        for (const key of [...sessionUrls.keys()]) {
            deferRevokeSessionUrls(key);
        }
    }

    if (broadcastChannel) {
        broadcastChannel.onmessage = event => {
            const msg = event.data;
            if (msg?.type === "cleared") {
                const msgGen = typeof msg.generation === "number" ? msg.generation : null;
                if (msgGen === null || msgGen > syncedGeneration) {
                    clearLocalMirror(msgGen);
                }
            }
        };
    }

    function openDB() {
        if (dbPromise) return dbPromise;
        if (typeof indexedDB === "undefined") {
            dbPromise = Promise.resolve(null);
            return dbPromise;
        }

        dbPromise = new Promise(resolve => {
            try {
                const request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = event => {
                    const db = event.target.result;
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        db.createObjectStore(STORE_NAME, { keyPath: "hostname" });
                    }
                    if (!db.objectStoreNames.contains(META_STORE_NAME)) {
                        db.createObjectStore(META_STORE_NAME, { keyPath: "key" });
                    }
                };
                request.onsuccess = event => {
                    const db = event.target.result;
                    db.onversionchange = () => {
                        db.close();
                        dbPromise = null;
                    };
                    resolve(db);
                };
                request.onerror = () => {
                    dbPromise = null;
                    resolve(null);
                };
            } catch {
                dbPromise = null;
                resolve(null);
            }
        });

        return dbPromise;
    }

    async function preloadAllFromDB() {
        const epoch = cacheEpoch;
        const db = await openDB();
        if (!db || epoch !== cacheEpoch) return;

        return new Promise(resolve => {
            try {
                const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
                const stores = hasMeta ? [STORE_NAME, META_STORE_NAME] : [STORE_NAME];
                const tx = db.transaction(stores, "readonly");
                const allReq = tx.objectStore(STORE_NAME).getAll();
                const genReq = hasMeta ? tx.objectStore(META_STORE_NAME).get(META_GEN_KEY) : null;
                tx.oncomplete = () => {
                    if (epoch !== cacheEpoch) {
                        resolve();
                        return;
                    }
                    const dbGen = typeof genReq?.result?.value === "number" ? genReq.result.value : 0;
                    if (dbGen < syncedGeneration) {
                        resolve();
                        return;
                    }
                    syncedGeneration = dbGen;
                    for (const entry of allReq.result || []) {
                        if (!entry?.hostname || !isValidImageBlob(entry.blob)) continue;
                        if (entry.adaptiveBlob != null && !isValidImageBlob(entry.adaptiveBlob)) {
                            entry.adaptiveBlob = null;
                            entry.adaptiveVersion = 0;
                        }
                        memoryEntries.set(entry.hostname, entry);
                    }
                    resolve();
                };
                tx.onerror = () => resolve();
                tx.onabort = () => resolve();
            } catch {
                resolve();
            }
        });
    }

    async function putEntry(entry, expectedEpoch = cacheEpoch, expectedGen = syncedGeneration) {
        if (expectedEpoch !== cacheEpoch || expectedGen !== syncedGeneration) return "stale";
        const db = await openDB();
        if (expectedEpoch !== cacheEpoch || expectedGen !== syncedGeneration) return "stale";
        if (!db) return "error";

        return new Promise(resolve => {
            try {
                const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
                const stores = hasMeta ? [STORE_NAME, META_STORE_NAME] : [STORE_NAME];
                const tx = db.transaction(stores, "readwrite");
                const favStore = tx.objectStore(STORE_NAME);
                let written = false;
                let stale = false;
                const prunedHosts = [];

                const writeAndPrune = () => {
                    if (expectedEpoch !== cacheEpoch || expectedGen !== syncedGeneration) {
                        stale = true;
                        return;
                    }
                    favStore.put(entry);
                    written = true;

                    const countReq = favStore.count();
                    countReq.onsuccess = () => {
                        if (countReq.result <= MAX_CACHE_ENTRIES) return;
                        const allReq = favStore.getAll();
                        allReq.onsuccess = () => {
                            const records = allReq.result || [];
                            const excess = records.length - MAX_CACHE_ENTRIES;
                            if (excess <= 0) return;
                            records.sort((a, b) => (a.lastUsedAt || a.fetchedAt || 0) - (b.lastUsedAt || b.fetchedAt || 0));
                            for (const item of records.slice(0, excess)) {
                                favStore.delete(item.hostname);
                                prunedHosts.push(item.hostname);
                            }
                        };
                    };
                };

                if (hasMeta) {
                    const genReq = tx.objectStore(META_STORE_NAME).get(META_GEN_KEY);
                    genReq.onsuccess = () => {
                        const dbGen = typeof genReq.result?.value === "number" ? genReq.result.value : 0;
                        if (dbGen !== expectedGen) {
                            stale = true;
                            if (dbGen > syncedGeneration) clearLocalMirror(dbGen);
                            return;
                        }
                        writeAndPrune();
                    };
                } else {
                    writeAndPrune();
                }

                tx.oncomplete = () => {
                    if (written && expectedEpoch === cacheEpoch && expectedGen === syncedGeneration) {
                        memoryEntries.set(entry.hostname, entry);
                        for (const host of prunedHosts) {
                            memoryEntries.delete(host);
                            deferRevokeSessionUrls(host);
                        }
                        resolve("stored");
                    } else if (stale || expectedEpoch !== cacheEpoch || expectedGen !== syncedGeneration) {
                        resolve("stale");
                    } else {
                        resolve("error");
                    }
                };
                tx.onerror = () => resolve("error");
                tx.onabort = () => resolve("error");
            } catch {
                resolve("error");
            }
        });
    }

    async function invalidateCacheEntry(hostname) {
        memoryEntries.delete(hostname);
        deferRevokeSessionUrls(hostname);
        const db = await openDB();
        if (!db) return;

        return new Promise(resolve => {
            try {
                const tx = db.transaction(STORE_NAME, "readwrite");
                tx.objectStore(STORE_NAME).delete(hostname);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch {
                resolve();
            }
        });
    }

    async function clearFaviconCache() {
        clearLocalMirror();
        if (typeof indexedDB === "undefined") return;
        const db = await openDB();
        if (!db) {
            throw new Error("Failed to open favicon cache database");
        }

        const nextGen = await new Promise((resolve, reject) => {
            let updatedGen = syncedGeneration + 1;
            try {
                const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
                const stores = hasMeta ? [STORE_NAME, META_STORE_NAME] : [STORE_NAME];
                const tx = db.transaction(stores, "readwrite");
                const favStore = tx.objectStore(STORE_NAME);

                if (hasMeta) {
                    const metaStore = tx.objectStore(META_STORE_NAME);
                    const genReq = metaStore.get(META_GEN_KEY);
                    genReq.onsuccess = () => {
                        const currentGen = typeof genReq.result?.value === "number" ? genReq.result.value : 0;
                        updatedGen = Math.max(currentGen, syncedGeneration) + 1;
                        metaStore.put({ key: META_GEN_KEY, value: updatedGen });
                        favStore.clear();
                    };
                    genReq.onerror = () => reject(genReq.error || new Error("Failed to read favicon cache generation"));
                } else {
                    favStore.clear();
                }

                tx.oncomplete = () => resolve(updatedGen);
                tx.onerror = () => reject(tx.error || new Error("Failed to clear favicon cache"));
                tx.onabort = () => reject(tx.error || new Error("Favicon cache clear transaction aborted"));
            } catch (err) {
                reject(err);
            }
        });

        syncedGeneration = Math.max(syncedGeneration, nextGen);
        if (broadcastChannel) {
            try {
                broadcastChannel.postMessage({ type: "cleared", generation: nextGen });
            } catch { /* ignore channel errors */ }
        }
    }

    function deferRevokeSessionUrls(key, delayMs = 1000) {
        const existing = sessionUrls.get(key);
        if (!existing) return;
        sessionUrls.delete(key);
        setTimeout(() => {
            if (existing.rawUrl) URL.revokeObjectURL(existing.rawUrl);
            if (existing.adaptiveUrl) URL.revokeObjectURL(existing.adaptiveUrl);
        }, delayMs);
    }

    function getOrCreateSessionUrls(hostname, entry, forceRecreate = false) {
        if (!forceRecreate && sessionUrls.has(hostname)) {
            return sessionUrls.get(hostname);
        }
        const rawUrl = entry.blob ? URL.createObjectURL(entry.blob) : null;
        const adaptiveUrl = entry.adaptiveBlob ? URL.createObjectURL(entry.adaptiveBlob) : null;
        const urls = { rawUrl, adaptiveUrl };
        sessionUrls.set(hostname, urls);
        return urls;
    }

    // --------------------- Binarizer Math & Image Decode ---------------------

    function smoothstep(edge0, edge1, x) {
        if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
        const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
    }

    function colorDist(r1, g1, b1, r2, g2, b2) {
        const dr = r1 - r2;
        const dg = g1 - g2;
        const db = b1 - b2;
        const rMean = (r1 + r2) * 0.5;
        return Math.sqrt(((2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db) / 9);
    }

    function quantileFromHist(hist, total, q) {
        if (total <= 0) return 0;
        const target = Math.min(total - 1, Math.floor(total * q));
        let acc = 0;
        for (let i = 0; i < hist.length; i++) {
            acc += hist[i];
            if (acc > target) return i;
        }
        return hist.length - 1;
    }

    function otsuThreshold(values) {
        const hist = new Uint32Array(256);
        const total = values.length;
        if (total === 0) return { threshold: 128, meanBg: 0, meanFg: 0 };

        let sumAll = 0;
        for (let i = 0; i < total; i++) {
            const v = Math.max(0, Math.min(255, Math.round(values[i])));
            hist[v]++;
            sumAll += v;
        }

        let wB = 0, sumB = 0, maxVar = -1, bestT = 128, bestMeanB = 0, bestMeanF = 0;
        for (let t = 0; t < 256; t++) {
            wB += hist[t];
            if (wB === 0) continue;
            const wF = total - wB;
            if (wF === 0) break;
            sumB += t * hist[t];
            const mB = sumB / wB;
            const mF = (sumAll - sumB) / wF;
            const betweenVar = wB * wF * (mB - mF) ** 2;
            if (betweenVar > maxVar) {
                maxVar = betweenVar;
                bestT = t;
                bestMeanB = mB;
                bestMeanF = mF;
            }
        }
        return { threshold: bestT, meanBg: bestMeanB, meanFg: bestMeanF };
    }

    function fitLinearPlane(samples) {
        let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = 0;
        const rhs = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

        for (const s of samples) {
            const x = s.nx, y = s.ny;
            s00 += 1; s01 += x; s02 += y;
            s11 += x * x; s12 += x * y; s22 += y * y;
            const cols = [s.r, s.g, s.b];
            for (let c = 0; c < 3; c++) {
                rhs[c][0] += cols[c];
                rhs[c][1] += cols[c] * x;
                rhs[c][2] += cols[c] * y;
            }
        }

        const det =
            s00 * (s11 * s22 - s12 * s12) -
            s01 * (s01 * s22 - s12 * s02) +
            s02 * (s01 * s12 - s11 * s02);
        if (Math.abs(det) < 1e-6) return null;

        const inv = [
            [(s11 * s22 - s12 * s12) / det, (s02 * s12 - s01 * s22) / det, (s01 * s12 - s02 * s11) / det],
            [(s02 * s12 - s01 * s22) / det, (s00 * s22 - s02 * s02) / det, (s02 * s01 - s00 * s12) / det],
            [(s01 * s12 - s02 * s11) / det, (s02 * s01 - s00 * s12) / det, (s00 * s11 - s01 * s01) / det]
        ];

        return [0, 1, 2].map(c => [
            inv[0][0] * rhs[c][0] + inv[0][1] * rhs[c][1] + inv[0][2] * rhs[c][2],
            inv[1][0] * rhs[c][0] + inv[1][1] * rhs[c][1] + inv[1][2] * rhs[c][2],
            inv[2][0] * rhs[c][0] + inv[2][1] * rhs[c][1] + inv[2][2] * rhs[c][2]
        ]);
    }

    // Ensure SVGs carry explicit numeric width/height matching viewBox so Gecko doesn't rasterize them at 300x150.
    async function normalizeSvgBlob(blob) {
        try {
            const text = await blob.text();
            const doc = new DOMParser().parseFromString(text, "image/svg+xml");
            const svg = doc.documentElement;
            if (!svg || svg.localName !== "svg" || doc.querySelector("parsererror")) {
                return blob;
            }

            const rawW = svg.getAttribute("width");
            const rawH = svg.getAttribute("height");
            const numPxRe = /^\d+(?:\.\d+)?(?:px)?$/i;
            const hasPxW = Boolean(rawW && numPxRe.test(rawW.trim()) && parseFloat(rawW) > 0);
            const hasPxH = Boolean(rawH && numPxRe.test(rawH.trim()) && parseFloat(rawH) > 0);
            const vb = svg.getAttribute("viewBox");

            if (hasPxW && hasPxH && (!vb || Math.max(parseFloat(rawW), parseFloat(rawH)) >= MASK_SIZE)) {
                return blob;
            }

            let w = MASK_SIZE;
            let h = MASK_SIZE;
            if (vb) {
                const parts = vb.trim().split(/[\s,]+/).map(Number);
                if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
                    const scale = MASK_SIZE / Math.max(parts[2], parts[3]);
                    w = Math.max(1, Math.round(parts[2] * scale));
                    h = Math.max(1, Math.round(parts[3] * scale));
                }
            }

            svg.setAttribute("width", String(w));
            svg.setAttribute("height", String(h));
            const serialized = new XMLSerializer().serializeToString(svg);
            return new Blob([serialized], { type: "image/svg+xml" });
        } catch {
            return blob;
        }
    }

    async function decodeBlobToSource(blob) {
        const isSvg = typeof blob.type === "string" && blob.type.startsWith("image/svg");
        if (!isSvg && typeof createImageBitmap === "function") {
            try {
                const bitmap = await createImageBitmap(blob);
                return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
            } catch {
                // Fall back to HTMLImageElement
            }
        }

        const renderBlob = isSvg ? await normalizeSvgBlob(blob) : blob;
        const objUrl = URL.createObjectURL(renderBlob);
        try {
            const img = await new Promise((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = reject;
                el.src = objUrl;
            });
            return {
                source: img,
                width: img.naturalWidth || MASK_SIZE,
                height: img.naturalHeight || MASK_SIZE,
                cleanup: () => URL.revokeObjectURL(objUrl)
            };
        } catch (err) {
            URL.revokeObjectURL(objUrl);
            throw err;
        }
    }

    function canvasToPngBlob(canvas) {
        return new Promise(resolve => {
            canvas.toBlob(blob => resolve(blob || null), "image/png");
        });
    }

    // --------------------- 2-Tone Solid Adaptive Mask Binarizer ---------------------

    function detectIconGeometry(alpha, size) {
        let minX = size, maxX = -1, minY = size, maxY = -1;
        let opaqueCount = 0;

        for (let y = 0; y < size; y++) {
            const row = y * size;
            for (let x = 0; x < size; x++) {
                if (alpha[row + x] >= 0.5) {
                    opaqueCount++;
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (opaqueCount < 16) return null;

        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const fillRatio = opaqueCount / (bw * bh);
        const aspect = Math.min(bw, bh) / Math.max(bw, bh);
        const hasAlpha = opaqueCount < size * size * 0.99;

        const isOpaqueAt = (px, py) => {
            const x = Math.max(0, Math.min(size - 1, Math.round(px)));
            const y = Math.max(0, Math.min(size - 1, Math.round(py)));
            return alpha[y * size + x] >= 0.5;
        };

        const insetX = bw * 0.12;
        const insetY = bh * 0.12;
        const all4InsetOpaque =
            isOpaqueAt(minX + insetX, minY + insetY) &&
            isOpaqueAt(maxX - insetX, minY + insetY) &&
            isOpaqueAt(minX + insetX, maxY - insetY) &&
            isOpaqueAt(maxX - insetX, maxY - insetY);
        const isSquareBadge = all4InsetOpaque && fillRatio >= 0.78 && aspect >= 0.80;

        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const maxStep = Math.ceil(Math.hypot(bw, bh) * 0.6);
        const NUM_RAYS = 72;
        const rayRadii = new Float32Array(NUM_RAYS);

        for (let k = 0; k < NUM_RAYS; k++) {
            const theta = (k / NUM_RAYS) * Math.PI * 2;
            const dx = Math.cos(theta), dy = Math.sin(theta);
            let lastOpaque = 0;
            for (let r = 1; r <= maxStep; r++) {
                const px = Math.round(cx + dx * r);
                const py = Math.round(cy + dy * r);
                if (px < 0 || px >= size || py < 0 || py >= size) break;
                if (alpha[py * size + px] >= 0.5) lastOpaque = r;
            }
            rayRadii[k] = lastOpaque;
        }

        const sortedRadii = [...rayRadii].sort((a, b) => a - b);
        const loIdx = Math.floor(NUM_RAYS * 0.10);
        const hiIdx = Math.floor(NUM_RAYS * 0.85);
        const p10 = sortedRadii[loIdx];
        const p85 = sortedRadii[hiIdx];
        let trimSum = 0;
        for (let k = loIdx; k < hiIdx; k++) trimSum += sortedRadii[k];
        const trimCount = Math.max(1, hiIdx - loIdx);
        const trimMean = trimSum / trimCount;
        let trimVar = 0;
        for (let k = loIdx; k < hiIdx; k++) trimVar += (sortedRadii[k] - trimMean) ** 2;
        const trimCv = trimMean > 0 ? Math.sqrt(trimVar / trimCount) / trimMean : 1;
        // Handles both pure circles and circular speech-bubble badges (e.g. Reddit)
        const isCircleBadge = aspect >= 0.85 && fillRatio >= 0.72 && trimCv < 0.085 && (p85 > 0 && p10 / p85 >= 0.78);

        return {
            minX, maxX, minY, maxY, bw, bh, cx, cy,
            opaqueCount, fillRatio, aspect, hasAlpha,
            isSquareBadge, isCircleBadge, trimCv
        };
    }

    // Suppress uniform opaque corner mats on full-bleed rounded badges (e.g. line.me, duckduckgo, stripe, perplexity).
    function suppressUniformCornerMat(rgba, alpha, geom, size, bfsQueue) {
        if (!geom.isSquareBadge || geom.fillRatio < 0.94 || geom.bw < 24 || geom.bh < 24) {
            return null;
        }

        const { minX, maxX, minY, maxY, bw, bh, cx, cy } = geom;
        const samplePatch = (x0, y0, pw, ph) => {
            const rs = [], gs = [], bs = [];
            for (let py = y0; py < y0 + ph; py++) {
                if (py < 0 || py >= size) continue;
                for (let px = x0; px < x0 + pw; px++) {
                    if (px < 0 || px >= size) continue;
                    const idx = py * size + px;
                    if (alpha[idx] < 0.75) continue;
                    rs.push(rgba[idx * 4]);
                    gs.push(rgba[idx * 4 + 1]);
                    bs.push(rgba[idx * 4 + 2]);
                }
            }
            if (rs.length < 4) return null;
            rs.sort((a, b) => a - b);
            gs.sort((a, b) => a - b);
            bs.sort((a, b) => a - b);
            const m = rs.length >> 1;
            const mr = rs[m], mg = gs[m], mb = bs[m];
            let sp = 0;
            for (let i = 0; i < rs.length; i++) sp += colorDist(rs[i], gs[i], bs[i], mr, mg, mb);
            return { r: mr, g: mg, b: mb, spread: sp / rs.length };
        };

        const cornerPatches = [
            samplePatch(minX, minY, 4, 4),
            samplePatch(maxX - 3, minY, 4, 4),
            samplePatch(minX, maxY - 3, 4, 4),
            samplePatch(maxX - 3, maxY - 3, 4, 4)
        ];
        if (!cornerPatches.every(Boolean)) return null;

        const cMed = {
            r: cornerPatches.map(p => p.r).sort((a, b) => a - b)[1],
            g: cornerPatches.map(p => p.g).sort((a, b) => a - b)[1],
            b: cornerPatches.map(p => p.b).sort((a, b) => a - b)[1]
        };
        if (!cornerPatches.every(p => colorDist(p.r, p.g, p.b, cMed.r, cMed.g, cMed.b) <= 25)) {
            return null;
        }

        const edgeInsetX = Math.max(4, Math.round(bw * 0.08));
        const edgeInsetY = Math.max(4, Math.round(bh * 0.08));
        const midPatches = [
            samplePatch(Math.round(cx) - 2, minY + edgeInsetY - 2, 5, 5),
            samplePatch(Math.round(cx) - 2, maxY - edgeInsetY - 2, 5, 5),
            samplePatch(minX + edgeInsetX - 2, Math.round(cy) - 2, 5, 5),
            samplePatch(maxX - edgeInsetX - 2, Math.round(cy) - 2, 5, 5)
        ].filter(p => p && p.spread <= 25);

        const outerPatches = [
            samplePatch(Math.round(cx) - 2, minY + 1, 4, 4),
            samplePatch(Math.round(cx) - 2, maxY - 4, 4, 4),
            samplePatch(minX + 1, Math.round(cy) - 2, 4, 4),
            samplePatch(maxX - 4, Math.round(cy) - 2, 4, 4)
        ].filter(Boolean);
        const all4OuterDiffer = outerPatches.length === 4 &&
            outerPatches.every(p => colorDist(p.r, p.g, p.b, cMed.r, cMed.g, cMed.b) > 25);

        let bestCluster = [];
        for (const anchor of midPatches) {
            const cluster = midPatches.filter(p => colorDist(p.r, p.g, p.b, anchor.r, anchor.g, anchor.b) <= 25);
            if (cluster.length > bestCluster.length) bestCluster = cluster;
        }
        if (bestCluster.length < (all4OuterDiffer ? 3 : 4)) return null;

        const midColor = {
            r: Math.round(bestCluster.reduce((s, p) => s + p.r, 0) / bestCluster.length),
            g: Math.round(bestCluster.reduce((s, p) => s + p.g, 0) / bestCluster.length),
            b: Math.round(bestCluster.reduce((s, p) => s + p.b, 0) / bestCluster.length)
        };
        if (colorDist(cMed.r, cMed.g, cMed.b, midColor.r, midColor.g, midColor.b) <= 25) return null;

        const maxCornerDist = 0.34 * size;
        const visited = new Uint8Array(size * size);
        const suppressed = new Uint8Array(size * size);
        const seeds = [[minX, minY], [maxX, minY], [minX, maxY], [maxX, maxY]];

        for (const [sx, sy] of seeds) {
            const sIdx = sy * size + sx;
            if (visited[sIdx] || alpha[sIdx] <= 0) continue;
            visited[sIdx] = 1;
            let qHead = 0, qTail = 0;
            bfsQueue[qTail++] = sIdx;
            while (qHead < qTail) {
                const cur = bfsQueue[qHead++];
                const px = cur % size;
                const py = (cur / size) | 0;
                if (Math.hypot(px - sx, py - sy) > maxCornerDist) continue;
                const r = rgba[cur * 4], g = rgba[cur * 4 + 1], b = rgba[cur * 4 + 2];
                const dCorner = colorDist(r, g, b, cMed.r, cMed.g, cMed.b);
                const dMid = colorDist(r, g, b, midColor.r, midColor.g, midColor.b);
                if (dCorner > 72 && dCorner >= dMid) continue;
                if (dMid <= 28) continue;
                suppressed[cur] = 1;
                alpha[cur] = 0;
                if (px > minX && !visited[cur - 1] && alpha[cur - 1] > 0) { visited[cur - 1] = 1; bfsQueue[qTail++] = cur - 1; }
                if (px < maxX && !visited[cur + 1] && alpha[cur + 1] > 0) { visited[cur + 1] = 1; bfsQueue[qTail++] = cur + 1; }
                if (py > minY && !visited[cur - size] && alpha[cur - size] > 0) { visited[cur - size] = 1; bfsQueue[qTail++] = cur - size; }
                if (py < maxY && !visited[cur + size] && alpha[cur + size] > 0) { visited[cur + size] = 1; bfsQueue[qTail++] = cur + size; }
            }
        }

        // Clear 3px anti-aliased transition fringe where the corner mat met the rounded badge edge
        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                if (!suppressed[y * size + x]) continue;
                for (let dy = -3; dy <= 3; dy++) {
                    const ny = y + dy;
                    if (ny < minY || ny > maxY) continue;
                    for (let dx = -3; dx <= 3; dx++) {
                        const nx = x + dx;
                        if (nx >= minX && nx <= maxX) alpha[ny * size + nx] = 0;
                    }
                }
            }
        }

        let opaqueCount = 0;
        for (let i = 0; i < alpha.length; i++) {
            if (alpha[i] >= 0.5) opaqueCount++;
        }
        geom.opaqueCount = opaqueCount;
        geom.fillRatio = opaqueCount / (bw * bh);
        return midColor;
    }

    function analyzeBadgeRim(rgba, alpha, geom, iw, ih, cornerMidColor, size) {
        const { minX, maxX, minY, maxY, bw, bh, cx, cy } = geom;
        const rimDist = Math.max(3, Math.min(8, Math.ceil(size / Math.max(1, Math.min(iw, ih)))));

        const collectRimSamples = relaxed => {
            const samples = [];
            const minA = relaxed ? 0.75 : 0.9;
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) {
                    const idx = y * size + x;
                    if (alpha[idx] < minA) continue;
                    if (!relaxed && (
                        (x > 0 && alpha[idx - 1] < 0.85) ||
                        (x < size - 1 && alpha[idx + 1] < 0.85) ||
                        (y > 0 && alpha[idx - size] < 0.85) ||
                        (y < size - 1 && alpha[idx + size] < 0.85)
                    )) continue;

                    let nearEdge = false;
                    if (!relaxed) {
                        nearEdge =
                            x - rimDist < 0 || x + rimDist >= size || y - rimDist < 0 || y + rimDist >= size ||
                            alpha[idx - rimDist] < 0.25 || alpha[idx + rimDist] < 0.25 ||
                            alpha[idx - rimDist * size] < 0.25 || alpha[idx + rimDist * size] < 0.25;
                    } else {
                        for (let d = 1; d <= rimDist; d++) {
                            if (
                                x - d < 0 || x + d >= size || y - d < 0 || y + d >= size ||
                                alpha[idx - d] < 0.5 || alpha[idx + d] < 0.5 ||
                                alpha[idx - d * size] < 0.5 || alpha[idx + d * size] < 0.5
                            ) {
                                nearEdge = true;
                                break;
                            }
                        }
                    }
                    if (nearEdge) {
                        samples.push({
                            r: rgba[idx * 4],
                            g: rgba[idx * 4 + 1],
                            b: rgba[idx * 4 + 2],
                            nx: (x - cx) / (bw * 0.5),
                            ny: (y - cy) / (bh * 0.5)
                        });
                    }
                }
            }
            return samples;
        };

        let rimSamples = collectRimSamples(false);
        if (rimSamples.length < 32) {
            const relaxed = collectRimSamples(true);
            if (relaxed.length > rimSamples.length) rimSamples = relaxed;
        }
        if (rimSamples.length < 16) return null;

        const histR = new Uint32Array(256);
        const histG = new Uint32Array(256);
        const histB = new Uint32Array(256);
        for (const s of rimSamples) {
            histR[s.r]++;
            histG[s.g]++;
            histB[s.b]++;
        }
        let medR = quantileFromHist(histR, rimSamples.length, 0.5);
        let medG = quantileFromHist(histG, rimSamples.length, 0.5);
        let medB = quantileFromHist(histB, rimSamples.length, 0.5);

        if (cornerMidColor && colorDist(medR, medG, medB, cornerMidColor.r, cornerMidColor.g, cornerMidColor.b) > 25) {
            medR = cornerMidColor.r;
            medG = cornerMidColor.g;
            medB = cornerMidColor.b;
        }

        let rimSpreadSum = 0;
        for (const s of rimSamples) rimSpreadSum += colorDist(s.r, s.g, s.b, medR, medG, medB);
        const rimSpread = rimSpreadSum / rimSamples.length;

        let usePlane = false;
        let planeCoeffs = null;
        let planeErrAvg = Infinity;
        if (rimSpread >= 28) {
            planeCoeffs = fitLinearPlane(rimSamples);
            if (planeCoeffs) {
                let planeErr = 0;
                for (const s of rimSamples) {
                    const pr = planeCoeffs[0][0] + planeCoeffs[0][1] * s.nx + planeCoeffs[0][2] * s.ny;
                    const pg = planeCoeffs[1][0] + planeCoeffs[1][1] * s.nx + planeCoeffs[1][2] * s.ny;
                    const pb = planeCoeffs[2][0] + planeCoeffs[2][1] * s.nx + planeCoeffs[2][2] * s.ny;
                    planeErr += colorDist(s.r, s.g, s.b, pr, pg, pb);
                }
                planeErrAvg = planeErr / rimSamples.length;
                if (planeErrAvg < 34) usePlane = true;
            }
        }

        // Detect piecewise-constant multi-color rims (e.g. Chrome, OneDrive, Calendar) without rejecting smooth gradients
        let isPiecewiseMultiColor = false;
        if (rimSpread >= 45) {
            if (planeErrAvg >= 34) {
                isPiecewiseMultiColor = true;
            } else {
                const NUM_SECTORS = 24;
                const bins = Array.from({ length: NUM_SECTORS }, () => []);
                for (const s of rimSamples) {
                    let ang = Math.atan2(s.ny, s.nx);
                    if (ang < 0) ang += Math.PI * 2;
                    bins[Math.min(NUM_SECTORS - 1, Math.floor((ang / (Math.PI * 2)) * NUM_SECTORS))].push(s);
                }
                const secStats = [];
                for (const bin of bins) {
                    if (bin.length < 2) continue;
                    let sr = 0, sg = 0, sb = 0;
                    for (const s of bin) { sr += s.r; sg += s.g; sb += s.b; }
                    sr /= bin.length; sg /= bin.length; sb /= bin.length;
                    let sp = 0;
                    for (const s of bin) sp += colorDist(s.r, s.g, s.b, sr, sg, sb);
                    secStats.push({ r: sr, g: sg, b: sb, sp: sp / bin.length });
                }
                if (secStats.length >= 6) {
                    const steps = [];
                    let sharpJumps = 0;
                    for (let k = 0; k < secStats.length; k++) {
                        const a = secStats[k], b = secStats[(k + 1) % secStats.length];
                        const step = colorDist(a.r, a.g, a.b, b.r, b.g, b.b);
                        steps.push(step);
                        if (step > 55 && a.sp < 25 && b.sp < 25) sharpJumps++;
                    }
                    steps.sort((a, b) => a - b);
                    if (sharpJumps >= 2 && steps[steps.length >> 1] <= 12) {
                        isPiecewiseMultiColor = true;
                    }
                }
            }
        }

        return isPiecewiseMultiColor ? null : { medR, medG, medB, rimSpread, usePlane, planeCoeffs };
    }

    // Punch out strictly enclosed dark interior details while keeping dark strokes touching the exterior solid.
    function punchEnclosedDarkDetails({
        luma, maskAlpha, regionMap, regionCutoff, bgCutoff,
        minX, maxX, minY, maxY, size, lumMax, fadeLow, fadeHigh,
        minRatio, maxRatio, denomCount, bfsQueue
    }) {
        const total = size * size;
        const isDark = new Uint8Array(total);
        for (let y = minY; y <= maxY; y++) {
            const row = y * size;
            for (let x = minX; x <= maxX; x++) {
                const idx = row + x;
                if (regionMap[idx] >= regionCutoff && luma[idx] <= lumMax) {
                    isDark[idx] = 1;
                }
            }
        }

        const touchesBg = new Uint8Array(total);
        let qHead = 0, qTail = 0;
        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                const idx = y * size + x;
                if (!isDark[idx]) continue;
                let nearBg = false;
                for (let dy = -2; dy <= 2 && !nearBg; dy++) {
                    const ny = y + dy;
                    for (let dx = -2; dx <= 2; dx++) {
                        const nx = x + dx;
                        if (nx < 0 || nx >= size || ny < 0 || ny >= size || regionMap[ny * size + nx] < bgCutoff) {
                            nearBg = true;
                            break;
                        }
                    }
                }
                if (nearBg) {
                    touchesBg[idx] = 1;
                    bfsQueue[qTail++] = idx;
                }
            }
        }

        while (qHead < qTail) {
            const cur = bfsQueue[qHead++];
            const cx0 = cur % size;
            const cy0 = (cur / size) | 0;
            if (cx0 > 0 && isDark[cur - 1] && !touchesBg[cur - 1]) { touchesBg[cur - 1] = 1; bfsQueue[qTail++] = cur - 1; }
            if (cx0 < size - 1 && isDark[cur + 1] && !touchesBg[cur + 1]) { touchesBg[cur + 1] = 1; bfsQueue[qTail++] = cur + 1; }
            if (cy0 > 0 && isDark[cur - size] && !touchesBg[cur - size]) { touchesBg[cur - size] = 1; bfsQueue[qTail++] = cur - size; }
            if (cy0 < size - 1 && isDark[cur + size] && !touchesBg[cur + size]) { touchesBg[cur + size] = 1; bfsQueue[qTail++] = cur + size; }
        }

        if (minRatio > 0 || maxRatio < 1) {
            let enclosedCount = 0;
            for (let i = 0; i < total; i++) {
                if (isDark[i] && !touchesBg[i]) enclosedCount++;
            }
            const ratio = enclosedCount / Math.max(1, denomCount);
            if (ratio < minRatio || ratio > maxRatio) return;
        }

        for (let i = 0; i < total; i++) {
            if (isDark[i] && !touchesBg[i]) {
                maskAlpha[i] *= smoothstep(fadeLow, fadeHigh, luma[i]);
            }
        }
    }

    function isNoisyFullBleedSquare(rgba, alpha, maskAlpha, geom, size) {
        const { minX, maxX, minY, maxY } = geom;
        let fgPix = 0, isoPix = 0, edgeTransitions = 0, lapCount = 0;
        const lapHist = new Uint32Array(512);

        for (let y = minY + 2; y <= maxY - 2; y++) {
            for (let x = minX + 2; x <= maxX - 2; x++) {
                const idx = y * size + x;
                if (alpha[idx] >= 0.9) {
                    const lr = Math.abs(2 * rgba[idx * 4] - rgba[(idx - 1) * 4] - rgba[(idx + 1) * 4]);
                    const lg = Math.abs(2 * rgba[idx * 4 + 1] - rgba[(idx - 1) * 4 + 1] - rgba[(idx + 1) * 4 + 1]);
                    const lb = Math.abs(2 * rgba[idx * 4 + 2] - rgba[(idx - 1) * 4 + 2] - rgba[(idx + 1) * 4 + 2]);
                    lapHist[Math.min(511, Math.round((lr + lg + lb) / 3))]++;
                    lapCount++;
                }
                if (maskAlpha[idx] >= 0.5) {
                    fgPix++;
                    let nb8 = 0;
                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            if ((dx || dy) && maskAlpha[(y + dy) * size + (x + dx)] >= 0.5) nb8++;
                        }
                    }
                    if (nb8 <= 3) isoPix++;
                    if (maskAlpha[idx - 1] < 0.5) edgeTransitions++;
                    if (maskAlpha[idx + 1] < 0.5) edgeTransitions++;
                    if (maskAlpha[idx - size] < 0.5) edgeTransitions++;
                    if (maskAlpha[idx + size] < 0.5) edgeTransitions++;
                }
            }
        }

        const medLap = quantileFromHist(lapHist, lapCount, 0.5);
        const isoRatio = isoPix / Math.max(1, fgPix);
        const perimRatio = edgeTransitions / Math.max(1, fgPix);
        return medLap >= 10 || (isoRatio >= 0.14 && perimRatio >= 0.75);
    }

    // Detects mascot badges whose main silhouette shares the rim color and gets erased (e.g. Duolingo owl head).
    function hasErasedInteriorContour(rgba, alpha, maskAlpha, geom, size, bfsQueue) {
        const { minX, maxX, minY, maxY, bw, bh } = geom;
        const visited = new Uint8Array(size * size);
        let compCount = 0;
        let fgMinY = size, fgMaxY = -1, fgMinX = size, fgMaxX = -1;

        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                const idx = y * size + x;
                if (maskAlpha[idx] < 0.5) continue;
                if (x < fgMinX) fgMinX = x;
                if (x > fgMaxX) fgMaxX = x;
                if (y < fgMinY) fgMinY = y;
                if (y > fgMaxY) fgMaxY = y;
                if (visited[idx]) continue;

                visited[idx] = 1;
                let qHead = 0, qTail = 0;
                bfsQueue[qTail++] = idx;
                while (qHead < qTail) {
                    const cur = bfsQueue[qHead++];
                    const cx0 = cur % size;
                    const cy0 = (cur / size) | 0;
                    for (let dy = -1; dy <= 1; dy++) {
                        const ny = cy0 + dy;
                        if (ny < 0 || ny >= size) continue;
                        for (let dx = -1; dx <= 1; dx++) {
                            if (!dx && !dy) continue;
                            const nx = cx0 + dx;
                            if (nx < 0 || nx >= size) continue;
                            const nb = ny * size + nx;
                            if (!visited[nb] && maskAlpha[nb] >= 0.5) {
                                visited[nb] = 1;
                                bfsQueue[qTail++] = nb;
                            }
                        }
                    }
                }
                if (qTail >= 20) compCount++;
            }
        }

        const fgSpanX = fgMaxX >= fgMinX ? (fgMaxX - fgMinX + 1) / bw : 0;
        const fgSpanY = fgMaxY >= fgMinY ? (fgMaxY - fgMinY + 1) / bh : 0;
        if (compCount < 3 || fgSpanX < 0.65 || fgSpanY > 0.58) return false;

        let erasedEdgeCount = 0, erasedCount = 0;
        const ix0 = Math.round(minX + bw * 0.15), ix1 = Math.round(maxX - bw * 0.15);
        const iy0 = Math.round(minY + bh * 0.12), iy1 = Math.round(maxY - bh * 0.12);
        for (let y = iy0; y <= iy1; y++) {
            for (let x = ix0; x <= ix1; x++) {
                const idx = y * size + x;
                if (alpha[idx] < 0.9 || maskAlpha[idx] >= 0.3) continue;
                erasedCount++;
                const gx = colorDist(
                    rgba[(idx + 1) * 4], rgba[(idx + 1) * 4 + 1], rgba[(idx + 1) * 4 + 2],
                    rgba[(idx - 1) * 4], rgba[(idx - 1) * 4 + 1], rgba[(idx - 1) * 4 + 2]
                );
                const gy = colorDist(
                    rgba[(idx + size) * 4], rgba[(idx + size) * 4 + 1], rgba[(idx + size) * 4 + 2],
                    rgba[(idx - size) * 4], rgba[(idx - size) * 4 + 1], rgba[(idx - size) * 4 + 2]
                );
                if (Math.hypot(gx, gy) >= 18) erasedEdgeCount++;
            }
        }
        return erasedCount > 100 && erasedEdgeCount / erasedCount >= 0.04;
    }

    function extractBadgeMask(rgba, alpha, luma, maskAlpha, geom, rimInfo, size, bfsQueue) {
        const { minX, maxX, minY, maxY, bw, bh, cx, cy, fillRatio, isSquareBadge, isCircleBadge, hasAlpha, trimCv } = geom;
        const { medR, medG, medB, rimSpread, usePlane, planeCoeffs } = rimInfo;
        const distMap = new Float32Array(size * size);
        const opaqueDists = [];
        let maxOpaqueDist = 0;

        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                const idx = y * size + x;
                if (alpha[idx] < 0.75) continue;
                const r = rgba[idx * 4], g = rgba[idx * 4 + 1], b = rgba[idx * 4 + 2];
                let d;
                if (usePlane) {
                    const nx = (x - cx) / (bw * 0.5);
                    const ny = (y - cy) / (bh * 0.5);
                    d = colorDist(
                        r, g, b,
                        planeCoeffs[0][0] + planeCoeffs[0][1] * nx + planeCoeffs[0][2] * ny,
                        planeCoeffs[1][0] + planeCoeffs[1][1] * nx + planeCoeffs[1][2] * ny,
                        planeCoeffs[2][0] + planeCoeffs[2][1] * nx + planeCoeffs[2][2] * ny
                    );
                } else {
                    d = colorDist(r, g, b, medR, medG, medB);
                }
                distMap[idx] = d;
                opaqueDists.push(d);
                if (d > maxOpaqueDist) maxOpaqueDist = d;
            }
        }

        const { threshold, meanBg, meanFg } = otsuThreshold(opaqueDists);
        const finalT = Math.max(threshold, usePlane ? 42 : 34);
        let fgCount = 0;
        for (let i = 0; i < opaqueDists.length; i++) {
            if (opaqueDists[i] >= finalT) fgCount++;
        }
        const fgRatio = fgCount / Math.max(1, opaqueDists.length);
        const contrastGap = meanFg - meanBg;

        // Reject blank uniform full-bleed tiles
        if (fillRatio >= 0.92 && (contrastGap < 28 || maxOpaqueDist < 24)) {
            return { rejected: true };
        }

        const maxFgRatio = (rimSpread < 25 && contrastGap >= 45) ? 0.90 : 0.78;
        if (contrastGap < 34 || fgRatio < 0.025 || fgRatio > maxFgRatio) {
            return { succeeded: false };
        }

        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                const idx = y * size + x;
                if (alpha[idx] < 0.75) continue;
                maskAlpha[idx] = smoothstep(finalT - 12, finalT + 12, distMap[idx]);
            }
        }

        // Reject photographic / noisy full-bleed squares
        if (isSquareBadge && fillRatio >= 0.92 && isNoisyFullBleedSquare(rgba, alpha, maskAlpha, geom, size)) {
            return { rejected: true };
        }

        // Preserve shaped transparent badges with tiny interior glyphs (e.g. Messenger)
        if (isCircleBadge && !isSquareBadge && hasAlpha && fillRatio < 0.80 && trimCv >= 0.035 && fgRatio < 0.12) {
            for (let i = 0; i < maskAlpha.length; i++) {
                maskAlpha[i] = smoothstep(0.18, 0.58, alpha[i]) * (1 - maskAlpha[i]);
            }
            return { succeeded: true, shapedBadgePreserved: true, distMap };
        }

        if (hasErasedInteriorContour(rgba, alpha, maskAlpha, geom, size, bfsQueue)) {
            let recovered = false;
            // On uniform-rim badges, re-threshold near rim spread to recover subtle-tint mascot heads (e.g. Duolingo)
            if (!usePlane && rimSpread < 15) {
                const lowT = Math.max(11, Math.min(16, rimSpread * 1.5 + 8));
                let lowFgCount = 0;
                for (let i = 0; i < opaqueDists.length; i++) {
                    if (opaqueDists[i] >= lowT) lowFgCount++;
                }
                const lowFgRatio = lowFgCount / Math.max(1, opaqueDists.length);
                if (lowFgRatio >= 0.15 && lowFgRatio <= 0.78) {
                    maskAlpha.fill(0);
                    for (let y = minY; y <= maxY; y++) {
                        for (let x = minX; x <= maxX; x++) {
                            const idx = y * size + x;
                            if (alpha[idx] < 0.75) continue;
                            maskAlpha[idx] = smoothstep(lowT - 4, lowT + 4, distMap[idx]);
                        }
                    }
                    recovered = true;
                }
            }
            if (!recovered) {
                maskAlpha.fill(0);
                return { succeeded: false };
            }
        }

        // Punch out enclosed dark interior details inside bright foreground glyphs (e.g. Reddit Snoo, Duolingo, HuggingFace)
        if (!usePlane) {
            const fgLumHist = new Uint32Array(256);
            let fgLumCount = 0;
            for (let i = 0; i < maskAlpha.length; i++) {
                if (maskAlpha[i] >= 0.7) {
                    fgLumHist[luma[i]]++;
                    fgLumCount++;
                }
            }
            if (fgLumCount > 40 && quantileFromHist(fgLumHist, fgLumCount, 0.5) >= 165) {
                punchEnclosedDarkDetails({
                    luma, maskAlpha, regionMap: maskAlpha, regionCutoff: 0.5, bgCutoff: 0.3,
                    minX, maxX, minY, maxY, size, lumMax: 94, fadeLow: 78, fadeHigh: 95,
                    minRatio: 0, maxRatio: 1, denomCount: fgLumCount, bfsQueue
                });
            }
        }

        return { succeeded: true, shapedBadgePreserved: false, distMap };
    }

    function extractSilhouetteMask(rgba, alpha, luma, maskAlpha, geom, iw, ih, size, bfsQueue) {
        const { minX, maxX, minY, maxY, opaqueCount } = geom;

        // Tighten alpha ramp when a large solid core has a broad semi-transparent drop-shadow apron
        let core90 = 0, halo = 0;
        for (let i = 0; i < alpha.length; i++) {
            const a = alpha[i];
            if (a >= 0.9) core90++;
            else if (a > 0.05 && a < 0.72) halo++;
        }
        const hasDropShadowApron = Math.min(iw, ih) >= 64 && core90 >= 500 && halo >= core90 * 0.45;
        const aLow = hasDropShadowApron ? 0.64 : 0.18;
        const aHigh = hasDropShadowApron ? 0.88 : 0.58;
        for (let i = 0; i < alpha.length; i++) {
            maskAlpha[i] = smoothstep(aLow, aHigh, alpha[i]);
        }

        // Punch out compact high-contrast near-white interior features (e.g. Keep filament, Twitch/Reddit white interiors)
        const margin = 3;
        const lumHist = new Uint32Array(256);
        const chromaHist = new Uint32Array(256);
        let interiorCount = 0;
        let whiteCandidates = 0;

        for (let y = minY + margin; y <= maxY - margin; y++) {
            for (let x = minX + margin; x <= maxX - margin; x++) {
                const idx = y * size + x;
                if (
                    alpha[idx] < 0.9 ||
                    alpha[idx - margin] < 0.85 || alpha[idx + margin] < 0.85 ||
                    alpha[idx - margin * size] < 0.85 || alpha[idx + margin * size] < 0.85
                ) continue;
                const r = rgba[idx * 4], g = rgba[idx * 4 + 1], b = rgba[idx * 4 + 2];
                const lum = luma[idx];
                const chroma = Math.max(r, g, b) - Math.min(r, g, b);
                lumHist[lum]++;
                chromaHist[chroma]++;
                interiorCount++;
                if (lum >= 235 && chroma <= 32) whiteCandidates++;
            }
        }

        if (interiorCount > 20 && whiteCandidates > 0) {
            const medL = quantileFromHist(lumHist, interiorCount, 0.5);
            const medC = quantileFromHist(chromaHist, interiorCount, 0.5);
            const cutoutRatio = whiteCandidates / opaqueCount;
            if ((medL < 225 || medC > 45) && cutoutRatio >= 0.008 && cutoutRatio <= 0.48) {
                for (let y = minY + margin; y <= maxY - margin; y++) {
                    for (let x = minX + margin; x <= maxX - margin; x++) {
                        const idx = y * size + x;
                        if (
                            maskAlpha[idx] <= 0 ||
                            alpha[idx - margin] < 0.85 || alpha[idx + margin] < 0.85 ||
                            alpha[idx - margin * size] < 0.85 || alpha[idx + margin * size] < 0.85
                        ) continue;
                        const r = rgba[idx * 4], g = rgba[idx * 4 + 1], b = rgba[idx * 4 + 2];
                        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
                        const whiteScore = smoothstep(225, 245, luma[idx]) * (1 - smoothstep(20, 48, chroma));
                        if (whiteScore > 0) maskAlpha[idx] *= (1 - whiteScore);
                    }
                }
            }
        }

        // Punch out strictly enclosed compact dark interior glyphs on solid light regions (e.g. Google Translate "文")
        punchEnclosedDarkDetails({
            luma, maskAlpha, regionMap: maskAlpha, regionCutoff: 0.5, bgCutoff: 0.3,
            minX, maxX, minY, maxY, size, lumMax: 90, fadeLow: 78, fadeHigh: 95,
            minRatio: 0.005, maxRatio: 0.35, denomCount: opaqueCount, bfsQueue
        });
    }

    // Carve ~1.5-2px separating grooves along genuine interior perceptual color/luminance boundaries.
    function carveInteriorSeams(rgba, alpha, luma, maskAlpha, badgeDistMap, badgeSucceeded, iw, ih, size) {
        const gradMap = new Float32Array(size * size);
        const gradHist = new Uint32Array(724); // 0.5-unit bins covering [0, 361.5]
        let gradCount = 0;
        let maxG = 0;
        const fgMargin = badgeSucceeded
            ? Math.min(5, Math.max(2, Math.ceil(size / Math.max(1, Math.min(iw, ih))) + 1))
            : 2;

        for (let y = fgMargin; y < size - fgMargin; y++) {
            for (let x = fgMargin; x < size - fgMargin; x++) {
                const idx = y * size + x;
                if (maskAlpha[idx] < 0.85) continue;
                if (
                    alpha[idx - 2] < 0.9 || alpha[idx + 2] < 0.9 ||
                    alpha[idx - 2 * size] < 0.9 || alpha[idx + 2 * size] < 0.9
                ) continue;
                if (
                    maskAlpha[idx - fgMargin] < 0.85 || maskAlpha[idx + fgMargin] < 0.85 ||
                    maskAlpha[idx - fgMargin * size] < 0.85 || maskAlpha[idx + fgMargin * size] < 0.85
                ) continue;

                const gx = colorDist(
                    rgba[(idx + 1) * 4], rgba[(idx + 1) * 4 + 1], rgba[(idx + 1) * 4 + 2],
                    rgba[(idx - 1) * 4], rgba[(idx - 1) * 4 + 1], rgba[(idx - 1) * 4 + 2]
                );
                const gy = colorDist(
                    rgba[(idx + size) * 4], rgba[(idx + size) * 4 + 1], rgba[(idx + size) * 4 + 2],
                    rgba[(idx - size) * 4], rgba[(idx - size) * 4 + 1], rgba[(idx - size) * 4 + 2]
                );
                const lg = Math.hypot(luma[idx + 1] - luma[idx - 1], luma[idx + size] - luma[idx - size]);
                let g = Math.max(Math.hypot(gx, gy), lg);

                if (badgeSucceeded && badgeDistMap) {
                    const dg = Math.hypot(
                        badgeDistMap[idx + 1] - badgeDistMap[idx - 1],
                        badgeDistMap[idx + size] - badgeDistMap[idx - size]
                    );
                    if (dg >= g * 0.65) g = 0;
                }

                gradMap[idx] = g;
                gradHist[Math.min(723, Math.round(g * 2))]++;
                gradCount++;
                if (g > maxG) maxG = g;
            }
        }

        if (gradCount < 64) return;

        const p50 = quantileFromHist(gradHist, gradCount, 0.50) * 0.5;
        const p75 = quantileFromHist(gradHist, gradCount, 0.75) * 0.5;
        const p85 = quantileFromHist(gradHist, gradCount, 0.85) * 0.5;

        let carveT = Math.max(28, Math.min(48, Math.max(p75 * 2.5, p85 * 1.5)));
        let rampWidth = 14;
        // Support flat-face low-contrast isometric seams (e.g. pypi.org) without carving shaded face textures
        if (maxG < 30 && maxG >= 10 && p50 <= 1.5) {
            const lowCandidateT = Math.max(7.5, p75 + 4.5);
            const startBin = Math.min(723, Math.ceil(lowCandidateT * 2));
            let highCount = 0;
            for (let b = startBin; b < gradHist.length; b++) highCount += gradHist[b];
            if (highCount / gradCount <= 0.22) {
                carveT = lowCandidateT;
                rampWidth = 6;
            }
        }

        if (maxG < carveT) return;

        for (let y = 2; y < size - 2; y++) {
            for (let x = 2; x < size - 2; x++) {
                const idx = y * size + x;
                const g = gradMap[idx];
                if (g < carveT) continue;
                let coherent = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if ((dx || dy) && gradMap[(y + dy) * size + (x + dx)] >= carveT * 0.65) coherent++;
                    }
                }
                if (coherent >= 2) {
                    const groove = smoothstep(carveT - 2, carveT + rampWidth, g);
                    maskAlpha[idx] *= (1 - 0.92 * groove);
                }
            }
        }
    }

    function renderNormalizedMaskCanvas(maskAlpha, size) {
        const tmp = document.createElement("canvas");
        tmp.width = size;
        tmp.height = size;
        const tctx = tmp.getContext("2d");
        const outImg = tctx.createImageData(size, size);

        let mMinX = size, mMaxX = -1, mMinY = size, mMaxY = -1;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const a = Math.max(0, Math.min(255, Math.round(maskAlpha[idx] * 255)));
                outImg.data[idx * 4] = 255;
                outImg.data[idx * 4 + 1] = 255;
                outImg.data[idx * 4 + 2] = 255;
                outImg.data[idx * 4 + 3] = a;
                if (a >= 90) {
                    if (x < mMinX) mMinX = x;
                    if (x > mMaxX) mMaxX = x;
                    if (y < mMinY) mMinY = y;
                    if (y > mMaxY) mMaxY = y;
                }
            }
        }
        tctx.putImageData(outImg, 0, 0);
        if (mMaxX < mMinX) return null;

        const out = document.createElement("canvas");
        out.width = size;
        out.height = size;
        const octx = out.getContext("2d");
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = "high";

        const mbw = mMaxX - mMinX + 1;
        const mbh = mMaxY - mMinY + 1;
        const scale = Math.min((size * 0.88) / mbw, (size * 0.88) / mbh, 1.35);
        const nw = mbw * scale;
        const nh = mbh * scale;
        octx.drawImage(tmp, mMinX, mMinY, mbw, mbh, (size - nw) / 2, (size - nh) / 2, nw, nh);
        return canvasToPngBlob(out);
    }

    async function generateAdaptiveMask(blob) {
        let decoded;
        try {
            decoded = await decodeBlobToSource(blob);
        } catch {
            return null;
        }
        return generateAdaptiveMaskFromSource(decoded);
    }

    async function generateAdaptiveMaskFromSource(decoded) {
        const SIZE = MASK_SIZE;
        const canvas = document.createElement("canvas");
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const iw = decoded.width || SIZE;
        const ih = decoded.height || SIZE;
        try {
            if (!ctx) return null;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            const scale = Math.min(SIZE / iw, SIZE / ih);
            const dw = iw * scale;
            const dh = ih * scale;
            ctx.drawImage(decoded.source, (SIZE - dw) / 2, (SIZE - dh) / 2, dw, dh);
        } finally {
            decoded.cleanup();
        }

        const rgba = ctx.getImageData(0, 0, SIZE, SIZE).data;
        const totalPixels = SIZE * SIZE;
        const alpha = new Float32Array(totalPixels);
        const luma = new Uint8Array(totalPixels);
        for (let i = 0; i < totalPixels; i++) {
            alpha[i] = rgba[i * 4 + 3] / 255;
            luma[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
        }

        const geom = detectIconGeometry(alpha, SIZE);
        if (!geom) return null;

        const bfsQueue = new Int32Array(totalPixels);
        const cornerMidColor = suppressUniformCornerMat(rgba, alpha, geom, SIZE, bfsQueue);
        const maskAlpha = new Float32Array(totalPixels);
        let badgeSucceeded = false;
        let shapedBadgePreserved = false;
        let badgeDistMap = null;

        if (geom.isSquareBadge || geom.isCircleBadge) {
            const rimInfo = analyzeBadgeRim(rgba, alpha, geom, iw, ih, cornerMidColor, SIZE);
            if (rimInfo) {
                const badgeRes = extractBadgeMask(rgba, alpha, luma, maskAlpha, geom, rimInfo, SIZE, bfsQueue);
                if (badgeRes.rejected) return null;
                if (badgeRes.succeeded) {
                    badgeSucceeded = true;
                    shapedBadgePreserved = badgeRes.shapedBadgePreserved;
                    badgeDistMap = badgeRes.distMap;
                }
            }
        }

        if (!badgeSucceeded) {
            extractSilhouetteMask(rgba, alpha, luma, maskAlpha, geom, iw, ih, SIZE, bfsQueue);
        }

        if (!shapedBadgePreserved) {
            carveInteriorSeams(rgba, alpha, luma, maskAlpha, badgeDistMap, badgeSucceeded, iw, ih, SIZE);
        }

        return renderNormalizedMaskCanvas(maskAlpha, SIZE);
    }

    // --------------------- Fetch & Stale-While-Revalidate ---------------------

    function isAdaptiveContainer(container) {
        return Boolean(container && (
            container.classList.contains("shortcutLogoContainer") ||
            container.classList.contains("customToolIcon")
        ));
    }

    function applyAdaptiveMaskToContainer(img, adaptiveUrl) {
        const apply = () => {
            if (img.getAttribute("data-icon-type") !== "default") return;
            const container = img.parentElement;
            if (!isAdaptiveContainer(container)) return;
            if (adaptiveUrl) {
                container.style.setProperty("--adaptive-mask", `url("${adaptiveUrl}")`);
                container.setAttribute("data-adaptive-ready", "true");
            } else {
                container.removeAttribute("data-adaptive-ready");
                container.style.removeProperty("--adaptive-mask");
            }
        };

        if (img.parentElement) apply();
        else queueMicrotask(apply);
    }

    function clearAdaptiveMaskFromContainer(img) {
        const container = img.parentElement;
        if (!isAdaptiveContainer(container)) return;
        container.removeAttribute("data-adaptive-ready");
        container.style.removeProperty("--adaptive-mask");
    }

    function registerPendingImg(hostname, img) {
        if (typeof WeakRef !== "function") return;
        let set = pendingImgUpdates.get(hostname);
        if (!set) {
            set = new Set();
            pendingImgUpdates.set(hostname, set);
        }
        set.add(new WeakRef(img));
    }

    function updateHostImgs(hostname, rawUrl, adaptiveUrl) {
        const targets = new Set();
        document.querySelectorAll(`img[data-favicon-host="${CSS.escape(hostname)}"]`).forEach(el => targets.add(el));
        const pending = pendingImgUpdates.get(hostname);
        if (pending) {
            for (const ref of pending) {
                const el = ref.deref();
                if (!el) {
                    pending.delete(ref);
                    continue;
                }
                targets.add(el);
                if (el.isConnected) pending.delete(ref);
            }
            if (pending.size === 0) pendingImgUpdates.delete(hostname);
        }

        for (const el of targets) {
            if (el.dataset.faviconHost !== hostname || el.getAttribute("data-icon-type") !== "default") continue;
            if (rawUrl) el.src = rawUrl;
            applyAdaptiveMaskToContainer(el, adaptiveUrl);
        }
    }

    async function fetchAndStoreFavicon(hostname, existingEntry = null) {
        if (inflightFetches.has(hostname)) {
            return inflightFetches.get(hostname);
        }

        const epoch = cacheEpoch;
        const gen = syncedGeneration;
        const task = (async () => {
            try {
                const response = await fetch(getGoogleFaviconUrl(hostname), { referrerPolicy: "no-referrer" });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);

                const blob = await response.blob();
                if (!isValidImageBlob(blob)) throw new Error("Invalid favicon response");

                const decoded = await decodeBlobToSource(blob);
                const adaptiveBlob = await generateAdaptiveMaskFromSource(decoded);
                if (epoch !== cacheEpoch || gen !== syncedGeneration) return null;

                const now = Date.now();
                const entry = {
                    hostname,
                    blob,
                    adaptiveBlob: adaptiveBlob || null,
                    adaptiveVersion: ADAPTIVE_MASK_VERSION,
                    fetchedAt: now,
                    expiresAt: now + CACHE_TTL_MS,
                    lastUsedAt: now,
                    lastFailedAt: 0
                };

                const writeStatus = await putEntry(entry, epoch, gen);
                if (writeStatus === "stale" || epoch !== cacheEpoch || gen !== syncedGeneration) return null;
                if (writeStatus === "error") {
                    memoryEntries.set(hostname, entry);
                }

                const oldUrls = sessionUrls.get(hostname);
                const newUrls = getOrCreateSessionUrls(hostname, entry, true);
                updateHostImgs(hostname, newUrls.rawUrl, newUrls.adaptiveUrl);

                if (oldUrls) {
                    setTimeout(() => {
                        if (oldUrls.rawUrl && oldUrls.rawUrl !== newUrls.rawUrl) URL.revokeObjectURL(oldUrls.rawUrl);
                        if (oldUrls.adaptiveUrl && oldUrls.adaptiveUrl !== newUrls.adaptiveUrl) URL.revokeObjectURL(oldUrls.adaptiveUrl);
                    }, 1000);
                }
                return entry;
            } catch {
                if (existingEntry && epoch === cacheEpoch && gen === syncedGeneration) {
                    await putEntry({ ...existingEntry, lastFailedAt: Date.now() }, epoch, gen);
                }
                return null;
            } finally {
                inflightFetches.delete(hostname);
            }
        })();

        inflightFetches.set(hostname, task);
        return task;
    }

    async function ensureUpToDateMask(hostname, entry) {
        if (entry.adaptiveVersion === ADAPTIVE_MASK_VERSION) return;
        if (inflightMaskUpgrades.has(hostname)) {
            return inflightMaskUpgrades.get(hostname);
        }

        const epoch = cacheEpoch;
        const gen = syncedGeneration;
        const task = (async () => {
            try {
                const adaptiveBlob = await generateAdaptiveMask(entry.blob);
                if (epoch !== cacheEpoch || gen !== syncedGeneration) return;

                const updated = {
                    ...entry,
                    adaptiveBlob: adaptiveBlob || null,
                    adaptiveVersion: ADAPTIVE_MASK_VERSION
                };
                const writeStatus = await putEntry(updated, epoch, gen);
                if (writeStatus === "stale" || epoch !== cacheEpoch || gen !== syncedGeneration) return;
                if (writeStatus === "error") {
                    memoryEntries.set(hostname, updated);
                }

                const existingUrls = sessionUrls.get(hostname);
                const oldAdaptiveUrl = existingUrls?.adaptiveUrl || null;
                const newAdaptiveUrl = updated.adaptiveBlob ? URL.createObjectURL(updated.adaptiveBlob) : null;
                const rawUrl = existingUrls?.rawUrl || (updated.blob ? URL.createObjectURL(updated.blob) : null);
                sessionUrls.set(hostname, { rawUrl, adaptiveUrl: newAdaptiveUrl });
                updateHostImgs(hostname, null, newAdaptiveUrl);

                if (oldAdaptiveUrl && oldAdaptiveUrl !== newAdaptiveUrl) {
                    setTimeout(() => URL.revokeObjectURL(oldAdaptiveUrl), 1000);
                }
            } finally {
                inflightMaskUpgrades.delete(hostname);
            }
        })();

        inflightMaskUpgrades.set(hostname, task);
        return task;
    }

    function applyEntryToImg(img, hostname, entry, onFallback) {
        if (typeof onFallback === "function") {
            fallbackHandlers.set(img, onFallback);
        }
        const fallback = typeof onFallback === "function" ? onFallback : fallbackHandlers.get(img);
        const epoch = cacheEpoch;
        const gen = syncedGeneration;

        const urls = getOrCreateSessionUrls(hostname, entry);
        if (urls.rawUrl) {
            img.addEventListener("error", () => {
                if (img.getAttribute("data-icon-type") !== "default") return;
                if (img.dataset.faviconHost !== hostname) return;
                if (memoryEntries.get(hostname)?.blob === entry.blob) {
                    invalidateCacheEntry(hostname);
                }
                clearAdaptiveMaskFromContainer(img);
                delete img.dataset.faviconHost;
                fallback?.();
            }, { once: true });
            img.src = urls.rawUrl;
        }
        applyAdaptiveMaskToContainer(img, urls.adaptiveUrl);

        const now = Date.now();
        if (entry.adaptiveVersion !== ADAPTIVE_MASK_VERSION) {
            registerPendingImg(hostname, img);
            ensureUpToDateMask(hostname, entry);
        }
        if (now - (entry.lastUsedAt || 0) >= TOUCH_INTERVAL_MS) {
            putEntry({ ...entry, lastUsedAt: now }, epoch, gen);
        }

        const isExpired = now >= (entry.expiresAt || 0);
        const cooldownElapsed = now - (entry.lastFailedAt || 0) >= RETRY_COOLDOWN_MS;
        if (isExpired && cooldownElapsed && navigator.onLine !== false) {
            if (hostPermGranted) {
                registerPendingImg(hostname, img);
                fetchAndStoreFavicon(hostname, entry);
            } else if (!hostPermChecked) {
                checkHostPermission().then(granted => {
                    if (granted) {
                        registerPendingImg(hostname, img);
                        fetchAndStoreFavicon(hostname, entry);
                    }
                });
            }
        }
    }

    // Eagerly kick off DB preload & permission check as soon as script loads
    const preloadPromise = Promise.all([preloadAllFromDB(), checkHostPermission()]);

    const permApi = getPermApi();
    if (permApi?.onAdded?.addListener) {
        permApi.onAdded.addListener(() => {
            const wasGranted = hostPermGranted;
            permCheckPromise = null;
            checkHostPermission().then(granted => {
                if (!wasGranted && granted) upgradeRenderedIcons();
            });
        });
    }
    if (permApi?.onRemoved?.addListener) {
        permApi.onRemoved.addListener(() => {
            permCheckPromise = null;
            checkHostPermission();
        });
    }

    function attachFavicon(img, hostname, onFallback) {
        if (typeof onFallback === "function") {
            fallbackHandlers.set(img, onFallback);
        }
        const normalizedHost = String(hostname || "").trim().toLowerCase();

        const triggerFallback = () => {
            clearAdaptiveMaskFromContainer(img);
            delete img.dataset.faviconHost;
            (typeof onFallback === "function" ? onFallback : fallbackHandlers.get(img))?.();
        };

        if (!isPublicHostname(normalizedHost)) {
            triggerFallback();
            return;
        }

        img.dataset.faviconHost = normalizedHost;

        const cachedSync = memoryEntries.get(normalizedHost);
        if (cachedSync) {
            applyEntryToImg(img, normalizedHost, cachedSync, onFallback);
            return;
        }

        preloadPromise.then(async () => {
            if (img.getAttribute("data-icon-type") !== "default") return;

            const cached = memoryEntries.get(normalizedHost);
            if (cached) {
                applyEntryToImg(img, normalizedHost, cached, onFallback);
                return;
            }

            if (hostPermGranted) {
                registerPendingImg(normalizedHost, img);
                const entry = await fetchAndStoreFavicon(normalizedHost);
                if (img.getAttribute("data-icon-type") !== "default") return;
                if (entry) applyEntryToImg(img, normalizedHost, entry, onFallback);
                else triggerFallback();
            } else {
                // Fallback when optional host permission is not granted yet: direct <img> load
                img.addEventListener("error", triggerFallback, { once: true });
                img.src = getGoogleFaviconUrl(normalizedHost);
            }
        });
    }

    // Processes same-origin bundled icons (e.g. ./svgs/github-shortcut.svg) into crisp adaptive masks
    function attachLocalAdaptiveIcon(img, localUrl) {
        const key = `local:${localUrl}`;
        const existing = sessionUrls.get(key);
        if (existing?.adaptiveUrl) {
            applyAdaptiveMaskToContainer(img, existing.adaptiveUrl);
            return;
        }

        let maskPromise = inflightLocalMasks.get(localUrl);
        if (!maskPromise) {
            maskPromise = (async () => {
                try {
                    const res = await fetch(localUrl);
                    if (!res.ok) return null;
                    const blob = await res.blob();
                    const maskBlob = await generateAdaptiveMask(blob);
                    if (!maskBlob) return null;
                    const adaptiveUrl = URL.createObjectURL(maskBlob);
                    sessionUrls.set(key, { rawUrl: null, adaptiveUrl });
                    return adaptiveUrl;
                } catch {
                    return null;
                } finally {
                    inflightLocalMasks.delete(localUrl);
                }
            })();
            inflightLocalMasks.set(localUrl, maskPromise);
        }

        maskPromise.then(adaptiveUrl => {
            if (adaptiveUrl) applyAdaptiveMaskToContainer(img, adaptiveUrl);
        });
    }

    // Upgrades all currently rendered favicons after the user grants host permission mid-session
    async function upgradeRenderedIcons() {
        await preloadPromise;
        if (!hostPermGranted) return;

        const imgs = document.querySelectorAll('img[data-icon-type="default"][data-favicon-host]');
        const seenUncached = new Set();
        imgs.forEach(img => {
            const host = img.dataset.faviconHost;
            if (!host || !isPublicHostname(host)) return;

            const cached = memoryEntries.get(host);
            if (cached) {
                applyEntryToImg(img, host, cached);
            } else {
                registerPendingImg(host, img);
                if (!seenUncached.has(host)) {
                    seenUncached.add(host);
                    fetchAndStoreFavicon(host);
                }
            }
        });
    }

    // Expose cleanup helper for backup-restore.js Reset Settings
    globalThis.clearFaviconCache = clearFaviconCache;

    return {
        isPublicHostname,
        attachFavicon,
        attachLocalAdaptiveIcon,
        hasCachedHostPermission,
        checkHostPermission,
        requestHostPermission,
        shouldPromptOnce,
        upgradeRenderedIcons,
        clearFaviconCache,
        generateAdaptiveMask
    };
})();
