/* =========================
   СНЕГ ДЛЯ OBS (snow-settings.json)
   Страница public/snow.html — источник «Браузер» в OBS.
   Настройки уходят на страницу через socket.io событием "snow-settings".
========================= */

const { ipcMain } = require("electron");
const { dataPath, loadJson, saveJson } = require("./storage");

const FILE = dataPath("snow-settings.json");

const DEFAULT_SNOW = {
    enabled: true,
    amount: 40, // 1…300 — сколько снежинок (100 — обычный снегопад, 300 — метель)
    size: 50, // 1…100
    speed: 40, // 1…200
    wind: 10, // -200…200, минус — влево
    opacity: 85, // 10…100
    style: "soft" // soft — пушистые точки, crystal — снежинки-кристаллы
};

const clamp = (value, min, max, fallback) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function normalizeSnow(raw = {}) {
    const s = { ...DEFAULT_SNOW, ...raw };
    return {
        enabled: s.enabled !== false,
        amount: clamp(s.amount, 1, 300, DEFAULT_SNOW.amount),
        size: clamp(s.size, 1, 100, DEFAULT_SNOW.size),
        speed: clamp(s.speed, 1, 200, DEFAULT_SNOW.speed),
        wind: clamp(s.wind, -200, 200, DEFAULT_SNOW.wind),
        opacity: clamp(s.opacity, 10, 100, DEFAULT_SNOW.opacity),
        style: s.style === "crystal" ? "crystal" : "soft"
    };
}

function createSnow(ctx) {
    let settings = normalizeSnow(loadJson(FILE, DEFAULT_SNOW));

    function publish() {
        ctx.web.broadcast("snow-settings", settings);
        ctx.windows.send("snow-settings", settings);
    }

    function set(patch) {
        settings = normalizeSnow({ ...settings, ...(patch || {}) });
        saveJson(FILE, settings);
        publish();
        return settings;
    }

    /** Новая страница снега сразу получает настройки. */
    function attach(io) {
        io?.on("connection", (socket) => socket.emit("snow-settings", settings));
    }

    ipcMain.handle("snow-get-settings", () => ({ settings, url: ctx.web.url("snow.html"), defaults: DEFAULT_SNOW }));
    ipcMain.handle("snow-set-settings", (_e, patch) => set(patch));

    return {
        attach,
        toggle: () => set({ enabled: !settings.enabled }),
        get settings() { return settings; }
    };
}

module.exports = { createSnow, normalizeSnow, DEFAULT_SNOW };
