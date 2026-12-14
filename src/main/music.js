/* =========================
   ЗАКАЗ МУЗЫКИ ЗА БАЛЛЫ (music.json, music-auth.json)
   Очередь и проверки — в MusicRequests. Здесь:
   - плеер: страница music.html. Играет ровно одна открытая страница —
     в OBS (источник «Браузер») или в скрытом окне программы, как выбрано;
     остальные страницы только показывают виджет «Сейчас играет»;
   - вход в Яндекс Музыку (токен хранится зашифрованным);
   - награда заказа включена, только пока заказ может сыграть.
========================= */

const { BrowserWindow, ipcMain, shell } = require("electron");
const crypto = require("crypto");
const { YandexMusic } = require("../services/yandex-music");
const { MusicRequests, soundcloudUrl } = require("../services/music-requests");
const { dataPath, readJson, saveJson, encryptSecret, decryptSecret } = require("./storage");

const FILE = dataPath("music.json");
const AUTH_FILE = dataPath("music-auth.json");
const REWARD_PROMPT = "Ссылка на YouTube, SoundCloud или Яндекс Музыку, либо «исполнитель — название»";

const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Название ролика: сначала oEmbed, а если YouTube его не отдаёт (бывает 403
// для некоторых сетей) — со страницы самого ролика.
async function youtubeInfo(videoId) {
    const cover = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    try {
        const q = new URLSearchParams({ url: `https://www.youtube.com/watch?v=${videoId}`, format: "json" });
        const response = await fetch(`https://www.youtube.com/oembed?${q}`, { signal: AbortSignal.timeout(8000) });
        if (response.ok) {
            const data = await response.json();
            if (data.title) return { title: String(data.title), artist: String(data.author_name || ""), cover };
        }
    } catch { /* пробуем страницу */ }
    return youtubePageInfo(videoId, cover);
}

async function youtubePageInfo(videoId, cover) {
    const response = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=ru`, {
        headers: { "User-Agent": BROWSER_UA, "Accept-Language": "ru,en;q=0.8" },
        signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) return null;
    const html = await response.text();
    const start = html.indexOf('"videoDetails":');
    if (start < 0) return null;
    const details = html.slice(start, start + 30000);
    const field = (name) => {
        const m = new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)"`).exec(details);
        if (!m) return "";
        try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
    };
    const title = field("title");
    return title ? { title, artist: field("author"), cover } : null;
}

// Трек SoundCloud по ссылке: короткую ссылку on.soundcloud.com раскрываем,
// потом oEmbed — из него название, обложка и id трека (для плеера).
async function soundcloudInfo(url) {
    if (url.startsWith("https://on.soundcloud.com/")) {
        const response = await fetch(url, { redirect: "follow", headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(8000) });
        url = soundcloudUrl(response.url);
        if (!url || url.startsWith("https://on.soundcloud.com/")) return null;
    }
    const q = new URLSearchParams({ url, format: "json" });
    const response = await fetch("https://soundcloud.com/oembed?" + q, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = await response.json();
    const src = decodeURIComponent((/src="([^"]+)"/.exec(String(data.html || "")) || [])[1] || "");
    const trackId = (/api\.soundcloud\.com\/tracks\/(\d+)/.exec(src) || [])[1] || "";
    if (!trackId) return { notTrack: true };
    const artist = String(data.author_name || "");
    let title = String(data.title || "");
    if (artist && title.endsWith(" by " + artist)) title = title.slice(0, -(" by " + artist).length);
    const thumb = String(data.thumbnail_url || "");
    return { trackId, url, title, artist, cover: /^https:\/\/[a-z0-9-]+\.sndcdn\.com\//.test(thumb) ? thumb : "" };
}

function createMusic(ctx) {
    const { rewards } = ctx;
    const yandex = new YandexMusic();
    const music = new MusicRequests({
        yandex,
        youtubeInfo,
        soundcloudInfo,
        closeRedemption: (item, status) => rewards.updateRedemption(item.rewardId, item.redemptionId, status),
        load: () => readJson(FILE),
        save: (data) => saveJson(FILE, data, 0)
    });

    const clients = new Map(); // socket.id → { socket, host: "obs"|"app", since }
    let playerSocket = null;
    let playerWindow = null;
    let loginWindow = null;

    /* ---------- состояние для окна настроек ---------- */

    function state() {
        const s = music.settings;
        return {
            ...music.getState(),
            widgetUrl: ctx.web.url("music.html"),
            rewardManageable: rewards.isManageable(s.rewardId),
            rewardEnabled: rewards.isEnabled(s.rewardId),
            eventSubState: rewards.eventSubStatus.state,
            twitchLoggedIn: ctx.auth.loggedIn,
            manageScope: rewards.canManage
        };
    }

    function sendState() {
        ctx.windows.send("music-state", state());
    }

    music.on("error-message", (message) => console.error("Музыка:", message));
    rewards.on("status", sendState);

    /* ---------- награда ---------- */

    function rewardWanted() {
        const s = music.settings;
        return Boolean(s.enabled && s.rewardId && music.playerReady && (s.youtube || s.soundcloud || (s.yandex && yandex.connected)));
    }

    rewards.register({
        needsEventSub: () => music.settings.enabled && Boolean(music.settings.rewardId),
        applyWanted(wanted, ready) {
            const id = music.settings.rewardId;
            if (id && wanted.has(id)) wanted.set(id, ready && rewardWanted());
        },
        onRedemption(r) {
            music.handleRedemption(r).catch((e) => console.error("Заказ музыки:", e));
        }
    });

    /* ---------- плеер ---------- */

    /** Плеер — самая ранняя подключённая страница там, где выбрано играть. */
    function choosePlayer() {
        const want = music.settings.output;
        const candidates = [...clients.values()].filter((c) => c.host === want).sort((a, b) => a.since - b.since);
        const next = candidates[0]?.socket || null;
        if (next !== playerSocket) {
            playerSocket = next;
            for (const c of clients.values()) c.socket.emit("role", { player: c.socket === next });
        }
        music.setPlayerReady(Boolean(next) && music.settings.enabled);
        rewards.schedule();
    }

    /** Подключить страницы music.html (socket.io, пространство /music). */
    function attach(io) {
        const ns = io.of("/music");
        ns.on("connection", (socket) => {
            const host = socket.handshake.query?.host === "app" ? "app" : "obs";
            clients.set(socket.id, { socket, host, since: Date.now() });
            socket.emit("role", { player: false });
            socket.emit("widget", music.getWidgetState());
            socket.on("player-event", (event = {}) => {
                if (socket !== playerSocket) return;
                music.playerEvent(String(event.type || ""), event).catch((e) => console.error("Музыка:", e));
            });
            socket.on("disconnect", () => {
                clients.delete(socket.id);
                choosePlayer();
            });
            choosePlayer();
        });
        music.on("command", (cmd) => playerSocket?.emit("command", cmd));
        music.on("state", () => {
            ns.emit("widget", music.getWidgetState());
            sendState();
        });
        music.on("progress", (p) => ns.emit("progress", p));
        syncPlayerWindow();
    }

    /** Скрытое окно-плеер, если музыка играет в программе. */
    function syncPlayerWindow() {
        const want = music.settings.enabled && music.settings.output === "app" && ctx.web.running;
        if (want && !playerWindow) {
            playerWindow = new BrowserWindow({
                show: false,
                width: 820,
                height: 200,
                skipTaskbar: true,
                webPreferences: {
                    backgroundThrottling: false,
                    autoplayPolicy: "no-user-gesture-required",
                    contextIsolation: true,
                    nodeIntegration: false,
                    sandbox: true
                }
            });
            playerWindow.loadURL(`${ctx.web.url("music.html")}?host=app`);
            playerWindow.on("closed", () => { playerWindow = null; });
        } else if (!want && playerWindow) {
            playerWindow.destroy();
            playerWindow = null;
        }
    }

    function settingsChanged() {
        choosePlayer();
        syncPlayerWindow();
        rewards.syncConnection();
    }

    /* ---------- Яндекс Музыка ---------- */

    /** Токен читаем после app ready: раньше safeStorage недоступен. */
    function loadYandexToken() {
        const saved = readJson(AUTH_FILE);
        const token = decryptSecret(saved?.token);
        if (token) yandex.setToken(token, saved?.login || "");
    }

    function yandexLogin() {
        if (loginWindow) {
            loginWindow.focus();
            return Promise.resolve({ success: false, error: "Окно входа уже открыто" });
        }
        const expectedState = crypto.randomBytes(16).toString("hex");
        return new Promise((resolve) => {
            let done = false;
            const win = new BrowserWindow({
                width: 520,
                height: 720,
                parent: ctx.windows.get() || undefined,
                title: "Вход в Яндекс Музыку",
                autoHideMenuBar: true,
                webPreferences: { partition: "yandex-login", contextIsolation: true, nodeIntegration: false, sandbox: true }
            });
            loginWindow = win;

            const finish = (result) => {
                if (done) return;
                done = true;
                loginWindow = null;
                if (!win.isDestroyed()) win.destroy();
                resolve(result);
                sendState();
            };

            const check = async (address) => {
                let token;
                try {
                    token = YandexMusic.parseRedirect(address, expectedState);
                } catch (error) {
                    return finish({ success: false, error: error.message });
                }
                if (!token || done) return;
                win.hide();
                try {
                    const login = await yandex.validate(token);
                    yandex.setToken(token, login);
                    saveJson(AUTH_FILE, { token: encryptSecret(token), login }, 0);
                    rewards.schedule();
                    finish({ success: true, login });
                } catch (error) {
                    finish({ success: false, error: error.message });
                }
            };

            // Токен приходит во фрагменте адреса music.yandex.ru/#access_token=…
            for (const name of ["will-redirect", "will-navigate", "did-navigate", "did-navigate-in-page", "did-redirect-navigation"]) {
                win.webContents.on(name, (...args) => {
                    const address = typeof args[1] === "string" ? args[1] : args[0]?.url;
                    if (address) check(address);
                });
            }
            // Ссылки «в новом окне» со страницы входа — в обычном браузере.
            win.webContents.setWindowOpenHandler(({ url }) => {
                if (/^https:\/\//.test(url)) shell.openExternal(url);
                return { action: "deny" };
            });
            win.on("closed", () => finish({ success: false, error: "Вход отменён" }));
            win.loadURL(YandexMusic.authUrl(expectedState));
        });
    }

    /* ---------- IPC ---------- */

    ipcMain.handle("music-get-state", state);
    ipcMain.handle("music-set-settings", (_e, next) => {
        const result = music.setSettings(next || {});
        settingsChanged();
        return result;
    });
    ipcMain.handle("music-add", async (_e, input) => {
        const r = await music.addOwn(String(input || ""));
        return { success: r.ok, error: r.reason };
    });
    ipcMain.handle("music-remove", (_e, { id, ban } = {}) => music.remove(String(id || ""), { ban }));
    ipcMain.handle("music-clear", () => music.clearQueue());
    ipcMain.handle("music-move", (_e, { id, delta } = {}) => music.move(String(id || ""), Number(delta) || 0));
    ipcMain.handle("music-play", (_e, playing) => music.setPlaying(Boolean(playing)));
    ipcMain.handle("music-skip", () => music.skip());
    ipcMain.handle("music-volume", (_e, volume) => music.setVolume(volume));
    ipcMain.handle("music-yandex-login", yandexLogin);
    ipcMain.handle("music-yandex-logout", () => {
        yandex.setToken("");
        saveJson(AUTH_FILE, {}, 0);
        rewards.schedule();
        sendState();
        return true;
    });
    ipcMain.handle("music-create-reward", async (_e, { title, cost } = {}) => {
        const result = await rewards.createReward({ title, cost, userInput: true, keepInQueue: true, prompt: REWARD_PROMPT });
        if (result.success) {
            music.setSettings({ rewardId: result.reward.id, rewardTitle: result.reward.title });
            settingsChanged();
        }
        return result;
    });

    return { attach, loadYandexToken };
}

module.exports = { createMusic };
