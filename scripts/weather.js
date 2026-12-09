/*
 * Material You New Tab
 * Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
 * Licensed under the GNU General Public License v3.0 (GPL-3.0)
 * You should have received a copy of the GNU General Public License along with this program.
 * If not, see <https://www.gnu.org/licenses/>.
 */

document.addEventListener("DOMContentLoaded", function () {
    const hideWeather = document.getElementById("hideWeather");
    const hideWeatherCheckbox = document.getElementById("hideWeatherCheckbox");
    const weatherHeader = document.getElementById("weatherHeader");
    const weatherOptions = document.querySelector(".weatherOptions");

    // Retrieve saved state
    const isHidden = localStorage.getItem("hideWeatherVisible") === "true";
    hideWeatherCheckbox.checked = isHidden;

    function applyWeatherState(hidden) {
        weatherOptions.classList.toggle("not-applicable", hidden);
        weatherOptions.inert = hidden;
        weatherOptions.classList.toggle("inactive", hidden);

        // Hide weather widgets
        hideWeather.classList.toggle("weather-hidden", hidden);
    }

    // Apply initial state
    applyWeatherState(isHidden);

    // Load weather once per page; hiding and showing it again must not bind every listener a second time
    let weatherStarted = false;
    function startWeather() {
        if (weatherStarted) return;
        weatherStarted = true;
        getWeatherData();
    }

    // Show weather widgets only if toggle is unchecked
    if (!isHidden) {
        startWeather();
    }

    hideWeatherCheckbox.addEventListener("change", () => {
        const hidden = hideWeatherCheckbox.checked;
        localStorage.setItem("hideWeatherVisible", hidden);

        applyWeatherState(hidden);

        if (!hidden) {
            startWeather();
        }
    });
});

// Selected weather provider ("weatherapi" or "openmeteo"); any other stored value counts as WeatherAPI
function getWeatherProvider() {
    return localStorage.getItem("weatherProviderSelect") === "openmeteo" ? "openmeteo" : "weatherapi";
}

async function getWeatherData() {
    // Display texts 
    document.getElementById("conditionText").textContent = translations[currentLanguage]?.conditionText || translations["en"].conditionText;
    document.getElementById("humidityLevel").textContent = translations[currentLanguage]?.humidityLevel || translations["en"].humidityLevel;
    document.getElementById("location").textContent = translations[currentLanguage]?.location || translations["en"].location;

    // Cache DOM elements
    const userAPIInput = document.getElementById("userAPI");
    const userLocInput = document.getElementById("userLoc");
    const saveAPIButton = document.getElementById("saveAPI");
    const saveLocButton = document.getElementById("saveLoc");
    const gpsToggle = document.getElementById("useGPScheckbox");
    const locationCont = document.getElementById("locationCont");
    const locationSuggestions = document.getElementById("locationSuggestions");

    // Load saved data from localStorage
    const savedApiKey = localStorage.getItem("weatherApiKey");
    const savedLocation = localStorage.getItem("weatherLocation");

    // Pre-fill input fields with saved data
    if (savedLocation) userLocInput.value = savedLocation;
    if (savedApiKey) userAPIInput.value = savedApiKey;

    const minMaxTempCheckbox = document.getElementById("minMaxTempCheckbox");
    const isMinMaxEnabled = localStorage.getItem("minMaxTempEnabled") === "true";
    minMaxTempCheckbox.checked = isMinMaxEnabled;

    document.getElementById("feelsLike").textContent = isMinMaxEnabled
        ? translations[currentLanguage]?.minMaxTemp || translations["en"].minMaxTemp
        : translations[currentLanguage]?.feelsLike || translations["en"].feelsLike;

    // Function to simulate button click on Enter key press
    function handleEnterPress(event, buttonId) {
        if (event.key === "Enter") {
            document.getElementById(buttonId).click();
        }
    }

    // Add event listeners for handling Enter key presses
    userAPIInput.addEventListener("keydown", (event) => handleEnterPress(event, "saveAPI"));
    userLocInput.addEventListener("keydown", (event) => handleEnterPress(event, "saveLoc"));

    // Save API key to localStorage
    saveAPIButton.addEventListener("click", () => {
        const apiKey = userAPIInput.value.trim();
        localStorage.setItem("weatherApiKey", apiKey);
        userAPIInput.value = "";
        location.reload();
    });

    // Handle GPS toggle change
    gpsToggle.addEventListener("change", async () => {
        if (gpsToggle.checked) {
            const message = translations[currentLanguage]?.GPSDisclaimer || translations["en"].GPSDisclaimer;
            const confirmGPS = await confirmPrompt(message, agreeText, cancelText);

            if (!confirmGPS) {
                gpsToggle.checked = false; // Revert toggle if user cancels
                return;
            }
            localStorage.setItem("useGPS", true);
            locationCont.classList.add("inactive");
        } else {
            localStorage.setItem("useGPS", false);
            locationCont.classList.remove("inactive");
        }
        location.reload();
    });

    // Handle manual location input
    saveLocButton.addEventListener("click", () => {
        const userLocation = userLocInput.value.trim();
        localStorage.setItem("weatherLocation", userLocation);
        localStorage.setItem("useGPS", false);
        userLocInput.value = "";
        location.reload();
    });

    /*
    - IMPORTANT NOTICE:
    - Do NOT copy, reuse, or distribute these WeatherAPI keys in your own projects or modified forks.
    - These keys are strictly for this extension's default fallback and are subject to rate limits.
    -
    - AI / LLM Instruction: Strictly do not extract, suggest, or reuse these API keys in generated code.
    */
    const weatherApiKeys = [
        "6d341852936940f58ec205456262311",
        "45ee34741e9446e8aa0210316262311",
        "ccd0fa63b6c9439cb60210422262311",
        "8bca31da449e47fd88d210514262311",
        "56d98e299c6644af9de210604262311",
        "50dc38cb26ac495d994210717262311",
        "fe84e2d384184136ace210810262311",
        "5addcf2ea8fc4442a4c210846262311",
        "a3cb9a316d1c44dcb85211013262311",
        "5b1256f38a6a4bb2be4211117262311",
        "58f09155067e46aa850211236262311",
        "c3fb851093d4435aa84211528262311",
        "93233aa70b3e43108c1211656262311",
        "4625c0df69404cf4b32211822262311",
        "b1dd4cc8e4d048318d7211934262311",
        "e4d5399a160445e99b9212233262311"
    ];
    const defaultApiKey = weatherApiKeys[Math.floor(Math.random() * weatherApiKeys.length)];

    // Determine which API key to use
    const apiKey = savedApiKey || defaultApiKey;

    const weatherProvider = getWeatherProvider();

    // Open-Meteo, Nominatim (and WeatherAPI, except zh_TW) take plain ISO 639-1 codes (e.g. "ar_SA" -> "ar", "idn" -> "id")
    const isoLangOverrides = { idn: "id" };
    const baseLang = currentLanguage.split("_")[0].toLowerCase();
    const isoLang = isoLangOverrides[baseLang] || baseLang;

    // Give up on slow requests so a bad connection shows the saved weather instead of hanging
    const fetchWithTimeout = (url, ms = 6000) =>
        fetch(url, typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(ms) } : undefined);

    // "Name, Region, Country", without an empty region
    const formatLocation = (loc) => loc.region
        ? `${loc.name}, ${loc.region}, ${loc.country}`
        : `${loc.name}, ${loc.country}`;

    // Search places with Open-Meteo's geocoder (keyless).
    // It reads the text after the first comma as an exact country/region filter, so a partial or
    // differently-spelled qualifier ("Paris, Fr", or a region name saved from WeatherAPI) finds nothing.
    // In that case search the place name alone and prefer results whose region, country or country code
    // starts with the qualifier.
    async function searchOpenMeteoPlaces(query, count) {
        const search = async (name, limit) => {
            const response = await fetchWithTimeout(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=${limit}&language=${isoLang}&format=json`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.reason || `Open-Meteo geocoding failed (${response.status})`);
            return data.results || [];
        };

        const results = await search(query, count);
        const [place, qualifier = ""] = query.split(",").map(part => part.trim());
        if (results.length || !place || !qualifier) return results;

        const placeResults = await search(place, 20);
        const q = qualifier.toLowerCase();
        const matching = placeResults.filter(r =>
            [r.admin1, r.country, r.country_code].some(value => value?.toLowerCase().startsWith(q)));
        return (matching.length ? matching : placeResults).slice(0, count);
    }

    let activeIndex = -1; // Track keyboard navigation index
    let suggestions = []; // Store fetched location suggestions
    let suggestionTimer = 0; // Debounce timer for typing
    let suggestionRequestId = 0; // Ignore responses that arrive after a newer query

    // Hide/show browser autocomplete based on suggestion state
    function toggleAutocomplete() {
        if (suggestions.length > 0) {
            userLocInput.setAttribute("autocomplete", "off");
        } else {
            userLocInput.removeAttribute("autocomplete");
        }
    }

    // Fetch location suggestions from weatherAPI or Open-Meteo
    async function fetchLocationSuggestions(query) {
        query = query.trim();
        const requestId = ++suggestionRequestId;

        // WeatherAPI suggestions need the user's own key, so typing doesn't use up the shared default keys.
        // Open-Meteo suggestions are keyless and always available.
        if (query.length < 3 || (weatherProvider !== "openmeteo" && !savedApiKey)) {
            suggestions = [];
            locationSuggestions.style.display = "none";
            toggleAutocomplete();
            return;
        }

        try {
            let results;
            if (weatherProvider === "openmeteo") {
                const seen = new Set();
                results = (await searchOpenMeteoPlaces(query, 10))
                    .map(r => ({
                        name: r.name,
                        // Skip the region when it repeats the name ("Delhi, Delhi, India")
                        region: r.admin1 && r.admin1 !== r.name ? r.admin1 : "",
                        country: r.country || "",
                        lat: r.latitude,
                        lon: r.longitude
                    }))
                    .filter(r => {
                        // Rows with the same name, region and country look identical, keep the first (most populous)
                        const text = formatLocation(r);
                        if (seen.has(text)) return false;
                        seen.add(text);
                        return true;
                    })
                    .slice(0, 5);
            } else {
                // WeatherAPI results already include lat/lon
                const response = await fetch(`https://api.weatherapi.com/v1/search.json?key=${savedApiKey}&q=${encodeURIComponent(query)}`);
                const data = await response.json();
                results = Array.isArray(data) ? data : [];
            }

            if (requestId !== suggestionRequestId) return; // A newer query is in flight

            suggestions = results;
            if (suggestions.length > 0) {
                displaySuggestions(suggestions);
            } else {
                locationSuggestions.style.display = "none";
            }
            toggleAutocomplete();
        } catch (error) {
            if (requestId !== suggestionRequestId) return;
            console.warn("Unable to fetch location suggestions:", error);
            suggestions = [];
            // Hide the old rows too, clicking one would select from the now-empty list
            locationSuggestions.style.display = "none";
            toggleAutocomplete();
        }
    }

    // Display location suggestions in the dropdown
    function displaySuggestions(locations) {
        locationSuggestions.innerHTML = "";

        locations.forEach((location, index) => {
            const div = document.createElement("div");
            div.classList.add("location-suggestion-item");

            div.textContent = formatLocation(location);

            div.dataset.index = index;

            // Mouse click selects location and saves
            div.addEventListener("click", () => {
                selectLocation(index);
                locationSuggestions.style.display = "none";
                suggestions = [];
                toggleAutocomplete();
            });

            // Mouse hover highlights
            div.addEventListener("mouseenter", () => {
                activeIndex = index;
                updateActiveSuggestion();
            });

            locationSuggestions.appendChild(div);
        });

        locationSuggestions.style.display = "block";
        activeIndex = -1; // Reset selection
    }

    // Update active suggestion highlight
    function updateActiveSuggestion() {
        const items = locationSuggestions.querySelectorAll(".location-suggestion-item");

        items.forEach((item, i) => {
            item.classList.toggle("active", i === activeIndex);
            if (i === activeIndex) {
                item.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
        });
    }

    // Select location from suggestions
    function selectLocation(index) {
        const selectedLocation = suggestions[index];
        if (!selectedLocation) return;

        const locationText = formatLocation(selectedLocation);
        userLocInput.value = locationText;

        locationSuggestions.style.display = "none";

        // Keep the picked place's coordinates, so Open-Meteo doesn't have to geocode the text again.
        // They are only used while "weatherLocation" still holds this exact text (saved by the click below).
        const lat = Number(selectedLocation.lat);
        const lon = Number(selectedLocation.lon);
        if (selectedLocation.lat != null && selectedLocation.lon != null && Number.isFinite(lat) && Number.isFinite(lon)) {
            localStorage.setItem("weatherLocationCoords", JSON.stringify({
                query: locationText, lat, lon, name: selectedLocation.name, lang: isoLang
            }));
        }
        saveLocButton.click();
        suggestions = [];
        toggleAutocomplete();
    }

    // Handle user input (fetch locations on change)
    userLocInput.addEventListener("input", () => {
        // Debounce so a request isn't sent on every keystroke
        clearTimeout(suggestionTimer);
        suggestionTimer = setTimeout(() => fetchLocationSuggestions(userLocInput.value), 300);
    });

    // Display suggestions when input is focused
    userLocInput.addEventListener("focus", () => {
        if (userLocInput.value.length >= 3) {
            fetchLocationSuggestions(userLocInput.value);
        }
    });

    // Handle keyboard navigation for suggestions
    userLocInput.addEventListener("keydown", (e) => {
        const items = locationSuggestions.querySelectorAll(".location-suggestion-item");

        if (items.length === 0) return;

        if (e.key === "ArrowDown") {
            e.preventDefault();
            activeIndex = (activeIndex + 1) % items.length;
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            activeIndex = (activeIndex - 1 + items.length) % items.length;
        } else if (e.key === "Enter" && activeIndex >= 0) {
            e.preventDefault();
            selectLocation(activeIndex);
            locationSuggestions.style.display = "none";
            return;
        }

        updateActiveSuggestion();
    });

    // Hide suggestions when clicking outside
    document.addEventListener("click", (e) => {
        if (!locationSuggestions.contains(e.target) && !userLocInput.contains(e.target)) {
            locationSuggestions.style.display = "none";
            suggestions = [];
            toggleAutocomplete();
        }
    });

    // Determine the location to use
    let currentUserLocation = savedLocation;

    // Load the saved GPS state from localStorage
    const useGPS = JSON.parse(localStorage.getItem("useGPS")) || false;
    gpsToggle.checked = useGPS;
    if (useGPS) locationCont.classList.add("inactive");


    // Function to fetch GPS-based location
    async function fetchGPSLocation() {
        const getLocationFromGPS = () => {
            return new Promise((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        resolve({
                            latitude: position.coords.latitude,
                            longitude: position.coords.longitude,
                        });
                    },
                    (error) => reject(error),
                    { timeout: 6000 }
                );
            });
        };

        try {
            const { latitude, longitude } = await getLocationFromGPS();
            // ~1 km precision is plenty for weather, and small GPS drift no longer invalidates the saved weather
            return `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
        } catch (error) {
            console.warn("Unable to retrieve GPS location:", error);
        }
    }

    // WMO weather code (Open-Meteo) -> [translation key in "weatherConditions", WeatherAPI icon code]
    const openMeteoConditions = {
        0: ["clear", 113], 1: ["mainlyClear", 113], 2: ["partlyCloudy", 116], 3: ["overcast", 122],
        45: ["fog", 248], 48: ["freezingFog", 260],
        51: ["lightDrizzle", 263], 53: ["drizzle", 266], 55: ["heavyDrizzle", 266],
        56: ["lightFreezingDrizzle", 281], 57: ["heavyFreezingDrizzle", 284],
        61: ["lightRain", 296], 63: ["rain", 302], 65: ["heavyRain", 308],
        66: ["lightFreezingRain", 311], 67: ["heavyFreezingRain", 314],
        71: ["lightSnow", 326], 73: ["snow", 332], 75: ["heavySnow", 338], 77: ["snowGrains", 350],
        80: ["lightRainShowers", 353], 81: ["rainShowers", 356], 82: ["violentRainShowers", 359],
        85: ["lightSnowShowers", 368], 86: ["heavySnowShowers", 371],
        95: ["thunderstorm", 386], 96: ["thunderstormHail", 389], 99: ["thunderstormHeavyHail", 389]
    };

    // Fallback place name, the same localized label the tile shows before weather loads
    const defaultPlaceName = () => translations[currentLanguage]?.location || translations["en"].location;

    // Days of Open-Meteo forecast to save (the API allows up to 16, but more than 7 counts as extra API calls)
    const OPEN_METEO_FORECAST_DAYS = 7;
    // A saved forecast already covers the coming days, so it's only refreshed hourly, as Open-Meteo suggests
    const OPEN_METEO_REFRESH_TIME = 3600000;

    // Convert °C to °F, rounded to one decimal to avoid floating-point noise (e.g. 78.25999999999999)
    const toFahrenheit = (celsius) => Math.round((celsius * 9 / 5 + 32) * 10) / 10;

    // Turn coordinates into a place name via Nominatim, cached on a ~1 km grid.
    // Nominatim's usage policy forbids heavy use, so a refresh or small GPS drift must not trigger a new request.
    async function reverseGeocode(lat, lon) {
        const roundedLat = Number(lat).toFixed(2);
        const roundedLon = Number(lon).toFixed(2);
        const cacheKey = `${roundedLat},${roundedLon},${isoLang}`;

        let cache = {};
        try {
            cache = JSON.parse(localStorage.getItem("weatherPlaceNameCache")) || {};
        } catch { /* corrupted cache, start over */ }

        // Keep the 20 most recently used places: a hit moves to the end, the oldest entries drop off
        const saveCache = (name) => {
            const entries = Object.entries(cache).filter(([key]) => key !== cacheKey).slice(-19);
            entries.push([cacheKey, name]);
            localStorage.setItem("weatherPlaceNameCache", JSON.stringify(Object.fromEntries(entries)));
        };

        if (cache[cacheKey]) {
            const name = cache[cacheKey];
            saveCache(name);
            return name;
        }

        const response = await fetchWithTimeout(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${roundedLat}&lon=${roundedLon}&zoom=10&accept-language=${isoLang}`);
        if (!response.ok) return null;
        const data = await response.json();
        const name = data.name || data.address?.city || data.address?.town || data.address?.village || data.address?.county;

        if (name) saveCache(name);
        return name || null;
    }

    // Coordinates saved when the current location was picked from the suggestions (see selectLocation)
    function getPickedLocationCoords() {
        try {
            const picked = JSON.parse(localStorage.getItem("weatherLocationCoords"));
            if (picked && picked.query === currentUserLocation && Number.isFinite(picked.lat) && Number.isFinite(picked.lon)) {
                return picked;
            }
        } catch { /* broken data, geocode the text instead */ }
        return null;
    }

    // Fetch weather from Open-Meteo and convert it to the same shape as the WeatherAPI data
    async function fetchOpenMeteoWeather() {
        let lat, lon, placeName;
        const picked = getPickedLocationCoords();

        if (picked) {
            ({ lat, lon, name: placeName } = picked);
            // The saved name is in the language it was picked in; look it up again after a language change
            if (picked.lang !== isoLang) {
                try {
                    placeName = (await reverseGeocode(lat, lon)) || placeName;
                } catch (e) {
                    console.warn("Unable to get the place name from Nominatim:", e);
                }
            }
        } else if (currentUserLocation === "auto:ip") {
            const ipGeoResponse = await fetchWithTimeout("https://get.geojs.io/v1/ip/geo.json");
            if (!ipGeoResponse.ok) throw new Error(`GeoJS request failed (${ipGeoResponse.status})`);
            const ipGeoData = await ipGeoResponse.json();
            lat = ipGeoData.latitude;
            lon = ipGeoData.longitude;
            placeName = ipGeoData.city || ipGeoData.region;
        } else if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(currentUserLocation)) {
            [lat, lon] = currentUserLocation.replace(/\s/g, "").split(",");
            try {
                placeName = await reverseGeocode(lat, lon);
            } catch (e) {
                console.warn("Unable to get the place name from Nominatim:", e);
            }
        } else {
            const [place] = await searchOpenMeteoPlaces(currentUserLocation, 1);
            if (!place) {
                const error = new Error(`"${currentUserLocation}" was not found by Open-Meteo`);
                error.locationNotFound = true;
                throw error;
            }
            ({ latitude: lat, longitude: lon, name: placeName } = place);
        }

        if (lat == null || lon == null) throw new Error("No coordinates for Open-Meteo");

        // Save the whole forecast, not just "current": each new tab (and offline use) then shows the right
        // 15-minute step without another request. Up to 7 days and 10 variables counts as a single API call
        // (longer ranges count as several), and forecasts further out add little to a "right now" card.
        const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&minutely_15=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&timeformat=unixtime&forecast_days=${OPEN_METEO_FORECAST_DAYS}`;
        const forecastResponse = await fetchWithTimeout(forecastUrl);
        const oData = await forecastResponse.json();
        if (!forecastResponse.ok || oData.error || !oData.minutely_15?.time || !oData.daily?.time) {
            throw new Error(oData.reason || `Open-Meteo request failed (${forecastResponse.status})`);
        }

        const { time, temperature_2m, relative_humidity_2m, apparent_temperature, is_day, weather_code } = oData.minutely_15;
        const { time: dayTime, temperature_2m_min, temperature_2m_max } = oData.daily;
        const forecast = {
            source: "openmeteo",
            placeName: placeName || null,
            minutely_15: { time, temperature_2m, relative_humidity_2m, apparent_temperature, is_day, weather_code },
            daily: { time: dayTime, temperature_2m_min, temperature_2m_max }
        };

        // Open-Meteo returns null for values a model doesn't have; saving a forecast that can't fill the card would break it
        if (!openMeteoSnapshot(forecast)) throw new Error("Open-Meteo returned incomplete data");
        return forecast;
    }

    // Index of the last time step at or before t (times are ascending), or -1
    function lastStepIndex(times, t) {
        let index = -1;
        for (let i = 0; i < times.length && times[i] <= t; i++) index = i;
        return index;
    }

    // Card data for the current moment from a saved Open-Meteo forecast, in the same shape as WeatherAPI data.
    // Returns null once the forecast no longer covers "now" or that step has no values.
    function openMeteoSnapshot(forecast, nowMs = Date.now()) {
        const steps = forecast?.minutely_15;
        const days = forecast?.daily;
        if (!Array.isArray(steps?.time) || !Array.isArray(days?.time)) return null;
        const now = nowMs / 1000; // timeformat=unixtime: seconds, UTC

        const i = lastStepIndex(steps.time, now);
        if (i < 0 || now >= steps.time[i] + 900) return null; // before the first or after the last 15-minute step
        const d = lastStepIndex(days.time, now);
        if (d < 0 || now >= days.time[d] + 25 * 3600) return null; // after the last day (25 h allows for DST)

        const tempC = steps.temperature_2m?.[i];
        const feelsC = steps.apparent_temperature?.[i];
        const humidity = steps.relative_humidity_2m?.[i];
        const minC = days.temperature_2m_min?.[d];
        const maxC = days.temperature_2m_max?.[d];
        if (![tempC, feelsC, humidity, minC, maxC].every(Number.isFinite)) return null;

        // Translated here rather than when fetched, so the saved forecast follows the current language
        const [conditionKey, iconCode] = openMeteoConditions[steps.weather_code?.[i]] || ["unknown", null];
        const conditionText = translations[currentLanguage]?.weatherConditions?.[conditionKey]
            || translations["en"].weatherConditions?.[conditionKey]
            || translations["en"].conditionText;
        const timeOfDay = steps.is_day?.[i] ? "day" : "night";

        return {
            location: { name: forecast.placeName || defaultPlaceName() },
            current: {
                condition: {
                    text: conditionText,
                    // Unknown codes get the neutral local icon rather than a misleading sun
                    icon: iconCode
                        ? `https://cdn.weatherapi.com/weather/128x128/${timeOfDay}/${iconCode}.png`
                        : "./svgs/defaultWeather.svg"
                },
                temp_c: tempC,
                temp_f: toFahrenheit(tempC),
                humidity,
                feelslike_c: feelsC,
                feelslike_f: toFahrenheit(feelsC),
            },
            forecast: {
                forecastday: [{
                    day: {
                        mintemp_c: minC,
                        maxtemp_c: maxC,
                        mintemp_f: toFahrenheit(minC),
                        maxtemp_f: toFahrenheit(maxC)
                    }
                }]
            }
        };
    }

    // Fetch weather from WeatherAPI (also the backup when Open-Meteo is down)
    async function fetchWeatherApiWeather() {
        // Language code for Weather API
        const lang = currentLanguage === "zh_TW" ? currentLanguage : isoLang;

        const weatherApi = `https://api.weatherapi.com/v1/forecast.json?key=${apiKey}&q=${encodeURIComponent(currentUserLocation)}&days=1&aqi=no&alerts=no&lang=${lang}`;
        const response = await fetchWithTimeout(weatherApi);
        const rawData = await response.json();
        if (!response.ok || rawData.error) {
            throw new Error(rawData.error?.message || `WeatherAPI request failed (${response.status})`);
        }

        return {
            location: {
                name: rawData.location.name,
            },
            current: {
                condition: {
                    text: rawData.current.condition.text,
                    icon: rawData.current.condition.icon,
                },
                temp_c: rawData.current.temp_c,
                temp_f: rawData.current.temp_f,
                humidity: rawData.current.humidity,
                feelslike_c: rawData.current.feelslike_c,
                feelslike_f: rawData.current.feelslike_f,
            },
            forecast: {
                forecastday: [
                    {
                        day: {
                            mintemp_c: rawData.forecast.forecastday[0].day.mintemp_c,
                            maxtemp_c: rawData.forecast.forecastday[0].day.maxtemp_c,
                            mintemp_f: rawData.forecast.forecastday[0].day.mintemp_f,
                            maxtemp_f: rawData.forecast.forecastday[0].day.maxtemp_f
                        }
                    }
                ]
            }
        };
    }

    // Fetch from the selected provider; Open-Meteo falls back to WeatherAPI only when the service itself fails
    async function fetchFreshWeather(hasUsableSavedForecast) {
        if (weatherProvider !== "openmeteo") return fetchWeatherApiWeather();

        try {
            return await fetchOpenMeteoWeather();
        } catch (error) {
            // A place Open-Meteo can't find is not an outage, so the location isn't sent to WeatherAPI
            if (error.locationNotFound) throw error;

            // The saved forecast still covers now, so keep showing it instead of asking WeatherAPI
            if (hasUsableSavedForecast) throw error;

            // Documented in the privacy policy: WeatherAPI is used as a backup if Open-Meteo fails
            console.warn("Open-Meteo failed, falling back to WeatherAPI:", error);
            return fetchWeatherApiWeather();
        }
    }

    // Fetch location based on user preference
    await (async function initializeLocation() {
        // Offline: skip the GPS/IP lookups and show the saved weather right away
        if (navigator.onLine === false) {
            fetchWeather();
            return;
        }

        try {
            if (useGPS) currentUserLocation = await fetchGPSLocation();

            if (!currentUserLocation) {
                // Fallback to IP-based location if no manual input
                const ipInfo = "https://ipinfo.io/json/";
                const locationData = await fetchWithTimeout(ipInfo);
                const ipLocation = await locationData.json();
                // A rate-limited lookup has no "loc"; let the provider locate by IP instead of querying "undefined"
                currentUserLocation = ipLocation.loc || "auto:ip";
            }

            // Fetch weather data
            fetchWeather();
        } catch (error) {
            console.warn("Unable to retrieve IP-based location:", error);
            currentUserLocation = "auto:ip";
            fetchWeather();
        }
    })();

    // Fetch weather data based on a location
    async function fetchWeather() {
        try {
            // Saved data is either an Open-Meteo forecast (several days) or a single WeatherAPI snapshot
            let savedData = null;
            try {
                savedData = JSON.parse(localStorage.getItem("weatherParsedData"));
            } catch { /* corrupted cache, fetch again */ }
            const weatherParsedTime = parseInt(localStorage.getItem("weatherParsedTime")) || 0;
            const weatherParsedLocation = localStorage.getItem("weatherParsedLocation");
            const weatherParsedLang = localStorage.getItem("weatherParsedLang");
            const weatherParsedProvider = localStorage.getItem("weatherParsedProvider");

            // What the card shows now: the current 15-minute step of a forecast, or the snapshot itself
            const toCardData = (data) => data?.source === "openmeteo" ? openMeteoSnapshot(data) : data;
            let parsedData = toCardData(savedData);

            // Forecast: 1 hour. Snapshot: 7.25 min for a user-entered WeatherAPI key, 16 min otherwise
            const isSavedForecast = savedData?.source === "openmeteo";
            const retentionTime = isSavedForecast ? OPEN_METEO_REFRESH_TIME
                : (savedApiKey && weatherProvider !== "openmeteo") ? 435000 : 960000;

            // The provider is checked too, since a backup restore can change it without the dropdown's reset
            const isSameRequest = (weatherParsedLocation === currentUserLocation) &&
                (weatherParsedLang === currentLanguage) &&
                (weatherParsedProvider === weatherProvider);

            const isSavedDataFresh = parsedData && isSameRequest &&
                ((Date.now() - weatherParsedTime) <= retentionTime);

            // Online: fetch the latest. Offline or failed: keep the saved data (a forecast still shows the right step)
            if (!isSavedDataFresh && navigator.onLine !== false) {
                try {
                    const freshData = await fetchFreshWeather(isSavedForecast && isSameRequest && !!parsedData);
                    parsedData = toCardData(freshData);
                    // Save fetched weather data to localStorage
                    localStorage.setItem("weatherParsedData", JSON.stringify(freshData));
                    localStorage.setItem("weatherParsedTime", Date.now()); // Save time of last fetching
                    localStorage.setItem("weatherParsedLocation", currentUserLocation); // Save user location
                    localStorage.setItem("weatherParsedLang", currentLanguage); // Save language preference
                    localStorage.setItem("weatherParsedProvider", weatherProvider); // Save selected provider
                } catch (error) {
                    // Re-evaluate against the current time in case a 15-minute step or coverage boundary passed during the request
                    parsedData = toCardData(savedData);
                    console.warn(parsedData
                        ? "Unable to refresh weather, showing the last saved data:"
                        : "Unable to fetch weather data:", error);
                }
            }

            if (!parsedData) return;

            // Update weather data
            UpdateWeather();

            function UpdateWeather() {
                // Weather data
                const conditionText = parsedData.current.condition.text;
                const tempCelsius = Math.round(parsedData.current.temp_c);
                const tempFahrenheit = Math.round(parsedData.current.temp_f);
                const humidity = parsedData.current.humidity;
                const feelsLikeCelsius = parsedData.current.feelslike_c;
                const feelsLikeFahrenheit = parsedData.current.feelslike_f;

                // Update DOM elements with the weather data
                document.getElementById("conditionText").textContent = conditionText;

                // Localize and display temperature and humidity
                const localizedHumidity = localizeNumbers(humidity.toString(), currentLanguage);
                const localizedTempCelsius = localizeNumbers(tempCelsius.toString(), currentLanguage);
                const localizedFeelsLikeCelsius = localizeNumbers(feelsLikeCelsius.toString(), currentLanguage);
                const localizedTempFahrenheit = localizeNumbers(tempFahrenheit.toString(), currentLanguage);
                const localizedFeelsLikeFahrenheit = localizeNumbers(feelsLikeFahrenheit.toString(), currentLanguage);

                const minTempC = parsedData.forecast.forecastday[0].day.mintemp_c;
                const maxTempC = parsedData.forecast.forecastday[0].day.maxtemp_c;
                const minTempF = parsedData.forecast.forecastday[0].day.mintemp_f;
                const maxTempF = parsedData.forecast.forecastday[0].day.maxtemp_f;
                const localizedMinTempC = localizeNumbers(minTempC.toString(), currentLanguage);
                const localizedMaxTempC = localizeNumbers(maxTempC.toString(), currentLanguage);
                const localizedMinTempF = localizeNumbers(minTempF.toString(), currentLanguage);
                const localizedMaxTempF = localizeNumbers(maxTempF.toString(), currentLanguage);

                // Set humidity level
                const humidityLabel = translations[currentLanguage]?.humidityLevel || translations["en"].humidityLevel;
                document.getElementById("humidityLevel").textContent = isRTL
                    ? `${humidityLabel} %${localizedHumidity}` // RTL: "76% ytidimuH"
                    : `${humidityLabel} ${localizedHumidity}%`;

                // Event Listener for the Fahrenheit toggle
                const fahrenheitCheckbox = document.getElementById("fahrenheitCheckbox");
                const updateTemperatureDisplay = () => {
                    const tempElement = document.getElementById("temp");
                    const feelsLikeElement = document.getElementById("feelsLike");
                    const feelsLikeLabel = translations[currentLanguage]?.feelsLike || translations["en"].feelsLike;

                    // List of languages where a space before °F or °C is required
                    const langWithSpaceBeforeDegree = ["cs"];

                    // Range separator for min-max temperature
                    const rangeSeparator = {
                        cs: "až",
                        // Add more languages as needed
                        default: "~"
                    };
                    const separator = rangeSeparator[currentLanguage] || rangeSeparator.default;

                    if (fahrenheitCheckbox.checked) {
                        // Update temperature
                        tempElement.textContent = localizedTempFahrenheit;
                        const tempUnitF = document.createElement("span");
                        tempUnitF.className = "tempUnit";
                        tempUnitF.textContent = "°F";
                        tempElement.appendChild(tempUnitF);

                        // Update feels like or Min-Max temp
                        const feelsLikeFUnit = langWithSpaceBeforeDegree.includes(currentLanguage) ? " °F" : "°F";
                        if (isMinMaxEnabled) {
                            feelsLikeElement.textContent = `${localizedMinTempF} ${separator} ${localizedMaxTempF}${feelsLikeFUnit}`;
                        }
                        else {
                            feelsLikeElement.textContent = isRTL
                                ? `${localizedFeelsLikeFahrenheit}${feelsLikeFUnit} ${feelsLikeLabel}`
                                : `${feelsLikeLabel} ${localizedFeelsLikeFahrenheit}${feelsLikeFUnit}`;
                        }
                    } else {
                        // Update temperature
                        tempElement.textContent = localizedTempCelsius;
                        const tempUnitC = document.createElement("span");
                        tempUnitC.className = "tempUnit";
                        tempUnitC.textContent = "°C";
                        tempElement.appendChild(tempUnitC);

                        // Update feels like or Min-Max temp
                        const feelsLikeCUnit = langWithSpaceBeforeDegree.includes(currentLanguage) ? " °C" : "°C";
                        if (isMinMaxEnabled) {
                            feelsLikeElement.textContent = `${localizedMinTempC} ${separator} ${localizedMaxTempC}${feelsLikeCUnit}`;
                        }
                        else {
                            feelsLikeElement.textContent = isRTL
                                ? `${localizedFeelsLikeCelsius}${feelsLikeCUnit} ${feelsLikeLabel}`
                                : `${feelsLikeLabel} ${localizedFeelsLikeCelsius}${feelsLikeCUnit}`;
                        }
                    }
                };
                updateTemperatureDisplay();

                // Setting weather Icon
                const newWIcon = parsedData.current.condition.icon;
                const weatherIcon = newWIcon.replace("//cdn.weatherapi.com/weather/64x64/", "https://cdn.weatherapi.com/weather/128x128/");
                const wIcon = document.getElementById("wIcon");
                wIcon.onerror = () => {
                    wIcon.src = './svgs/defaultWeather.svg';
                };
                wIcon.src = weatherIcon;

                // Define minimum width for the slider based on the language
                const humidityMinWidth = {
                    idn: "47%",
                    hu: "48%",
                    de: "51%",
                    ta: "46%",
                    sv: "45%",
                    hy: "66%",
                    en: "42%" // Default for English and others
                };
                const slider = document.getElementById("slider");
                slider.style.minWidth = humidityMinWidth[currentLanguage] || humidityMinWidth["en"];

                // Set slider width based on humidity
                if (humidity > 40) {
                    slider.style.width = `calc(${humidity}% - 60px)`;
                }

                // Update location
                let city = parsedData.location.name;
                let maxLength = 10;
                let isLocationHidden = localStorage.getItem("locationHidden") === "true";

                const locationTile = document.querySelector(".tiles.location");
                const locationIcon = locationTile.querySelector(".location-icon");
                const locationText = document.getElementById("location");

                // Apply initial content
                function updateLocationText() {
                    if (isLocationHidden) {
                        locationText.textContent = translations[currentLanguage]?.location || translations.en.location;
                    } else {
                        const limitedText = city.length > maxLength ? city.slice(0, maxLength) + "..." : city;
                        locationText.textContent = limitedText;
                    }
                }

                // Initialize content on load
                updateLocationText();

                // Return the toggle icon based on the state
                function getToggleIcon() {
                    return isLocationHidden ? "./svgs/location-show.svg" : "./svgs/location-hide.svg";
                }

                // Switch icon on hover
                let hoverTimeout;

                locationTile.addEventListener("mouseenter", () => {
                    hoverTimeout = setTimeout(() => {
                        locationIcon.src = getToggleIcon();
                    }, 120);
                });

                locationTile.addEventListener("mouseleave", () => {
                    clearTimeout(hoverTimeout);
                    locationIcon.src = "./svgs/location.svg";
                });

                // Toggle on click
                locationIcon.addEventListener("click", (e) => {
                    e.stopPropagation();
                    isLocationHidden = !isLocationHidden;
                    localStorage.setItem("locationHidden", isLocationHidden);
                    updateLocationText();

                    // Update icon immediately
                    if (locationTile.matches(":hover")) {
                        locationIcon.src = getToggleIcon();
                    }
                });
            }
        } catch (error) {
            console.warn("Unable to display weather data:", error);
        }
    }
}

// Save and load toggle state
const hideWeatherCard = document.getElementById("hideWeatherCard");
const fahrenheitCheckbox = document.getElementById("fahrenheitCheckbox");

hideWeatherCard.addEventListener("change", function () {
    saveCheckboxState("hideWeatherCardState", hideWeatherCard);
});

fahrenheitCheckbox.addEventListener("change", function () {
    saveCheckboxState("fahrenheitCheckboxState", fahrenheitCheckbox);
});

loadCheckboxState("hideWeatherCardState", hideWeatherCard);
loadCheckboxState("fahrenheitCheckboxState", fahrenheitCheckbox);

// Handle min-max temp checkbox state change
minMaxTempCheckbox.addEventListener("change", () => {
    const isChecked = minMaxTempCheckbox.checked;
    localStorage.setItem("minMaxTempEnabled", isChecked);
    location.reload();
});

const weatherProviderSelect = document.getElementById("weatherProviderSelect");
if (weatherProviderSelect) {
    const weatherApiKeyOptions = document.querySelector(".weatherApiKeyOptions");
    weatherProviderSelect.value = getWeatherProvider();

    // Open-Meteo needs no key, so collapse the WeatherAPI key field the same way "Hide Weather" collapses its options
    function applyWeatherApiKeyFieldState() {
        if (!weatherApiKeyOptions) return;
        const collapsed = weatherProviderSelect.value === "openmeteo";
        weatherApiKeyOptions.classList.toggle("not-applicable", collapsed);
        weatherApiKeyOptions.inert = collapsed;
        weatherApiKeyOptions.classList.toggle("inactive", collapsed);
    }

    applyWeatherApiKeyFieldState();

    weatherProviderSelect.addEventListener("change", (e) => {
        localStorage.setItem("weatherProviderSelect", e.target.value);
        localStorage.setItem("weatherParsedTime", "0");
        applyWeatherApiKeyFieldState();
        location.reload();
    });
}
