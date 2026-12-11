/* =========================
   ОКНО ОВЕРЛЕЯ (прозрачный чат поверх всех окон)
   Обычно окно пропускает клики насквозь. В режиме редактирования его
   можно двигать и менять размер; позиция запоминается в overlay-bounds.json.
========================= */

const { BrowserWindow, ipcMain, screen } = require("electron");
const path = require("path");
const { dataPath, readJson, saveJson } = require("./storage");

const ROOT = path.join(__dirname, "..", "..");
const BOUNDS_FILE = dataPath("overlay-bounds.json");
const MIN_WIDTH = 300;
const MIN_HEIGHT = 150;
const DEFAULT_SIZE = { width: 650, height: 420 };

// «screen-saver» — самый высокий уровень «поверх всех» в Windows: на уровне
// «floating» игра, браузер на весь экран или OBS перекрывали оверлей.
// Дополнительно периодически поднимаем окно наверх, если его перекрыли.
const TOP_LEVEL = "screen-saver";
const TOP_CHECK_MS = 1500;
const MAX_PENDING_MESSAGES = 50;

function createOverlayWindow(ctx) {
    let win = null;
    let ready = false;
    let editing = false;
    let pendingMessages = [];
    let topTimer = null;

    const alive = () => Boolean(win && !win.isDestroyed());

    /* ---------- позиция и размер ---------- */

    function loadBounds() {
        const b = readJson(BOUNDS_FILE);
        const valid = b && ["x", "y", "width", "height"].every((k) => typeof b[k] === "number");
        return valid && b.width >= MIN_WIDTH && b.height >= MIN_HEIGHT ? b : null;
    }

    function saveBounds() {
        if (!alive()) return;
        const { x, y, width, height } = win.getBounds();
        saveJson(BOUNDS_FILE, { x, y, width, height });
    }

    /** Возвращает окно на видимый монитор, если оно оказалось за пределами экрана. */
    function clampToDisplay(bounds) {
        const displays = screen.getAllDisplays();
        if (!displays.length) return bounds;
        const intersects = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        const display = displays.find((d) => intersects(bounds, d.workArea)) || screen.getPrimaryDisplay();
        const area = display.workArea;
        const width = Math.max(MIN_WIDTH, Math.min(Number(bounds.width) || DEFAULT_SIZE.width, area.width));
        const height = Math.max(MIN_HEIGHT, Math.min(Number(bounds.height) || DEFAULT_SIZE.height, area.height));
        const x = Math.min(Math.max(Number(bounds.x) || area.x, area.x), area.x + area.width - width);
        const y = Math.min(Math.max(Number(bounds.y) || area.y, area.y), area.y + area.height - height);
        return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
    }

    function keepOnScreen() {
        if (!alive()) return;
        const current = win.getBounds();
        const safe = clampToDisplay(current);
        if (["x", "y", "width", "height"].some((k) => current[k] !== safe[k])) win.setBounds(safe);
        saveBounds();
    }

    /* ---------- поверх всех окон ---------- */

    function applyTopmost() {
        if (!alive()) return;
        const onTop = Boolean(ctx.settings.general.alwaysOnTop);
        win.setAlwaysOnTop(onTop, TOP_LEVEL);
        if (onTop && win.isVisible()) win.moveTop();
    }

    function startTopWatch() {
        stopTopWatch();
        topTimer = setInterval(() => {
            if (!alive()) return stopTopWatch();
            if (ctx.settings.general.alwaysOnTop && win.isVisible()) applyTopmost();
        }, TOP_CHECK_MS);
    }

    function stopTopWatch() {
        clearInterval(topTimer);
        topTimer = null;
    }

    /* ---------- отправка в окно ---------- */

    /** Событие в окно оверлея. Сообщения чата, пришедшие до загрузки, ждут в очереди. */
    function send(channel, payload) {
        if (!alive()) return;
        if (ready) {
            win.webContents.send(channel, payload);
        } else if (channel === "twitch-chat-message") {
            pendingMessages.push(payload);
            if (pendingMessages.length > MAX_PENDING_MESSAGES) pendingMessages.shift();
        }
    }

    function applySettings(settings) {
        if (!alive() || !ready) return;
        win.setOpacity(Math.max(0, Math.min(1, (Number(settings.opacity) || 0) / 100)));
        win.webContents.send("overlay-settings", settings);
    }

    /* ---------- создание ---------- */

    function create() {
        if (alive()) {
            win.show();
            return;
        }

        const area = screen.getPrimaryDisplay().workArea;
        const bounds = clampToDisplay(loadBounds() || { x: area.x + 30, y: area.y + 30, ...DEFAULT_SIZE });
        ready = false;

        win = new BrowserWindow({
            title: "Twitch Overlay — Overlay",
            ...bounds,
            minWidth: MIN_WIDTH,
            minHeight: MIN_HEIGHT,
            frame: false,
            transparent: true,
            backgroundColor: "#00000000",
            hasShadow: false,
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            closable: false,
            skipTaskbar: true,
            focusable: false,
            fullscreenable: false,
            alwaysOnTop: ctx.settings.general.alwaysOnTop,
            webPreferences: {
                preload: path.join(ROOT, "src", "preload", "overlay-preload.js"),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false
            }
        });

        applyTopmost();
        startTopWatch();
        // Если Windows или другое окно сбросили «поверх всех» — возвращаем.
        win.on("always-on-top-changed", (_e, isOnTop) => {
            if (!isOnTop && ctx.settings.general.alwaysOnTop) setImmediate(applyTopmost);
        });
        win.on("show", applyTopmost);
        win.setIgnoreMouseEvents(true);

        const contents = win.webContents;
        contents.on("preload-error", (_e, preloadPath, error) => console.error("ОШИБКА PRELOAD:", preloadPath, error));
        contents.on("did-fail-load", (_e, code, description) => console.error("Overlay не загрузился:", code, description));
        contents.on("console-message", (_e, _level, message) => console.log("OVERLAY:", message));
        contents.on("did-finish-load", () => {
            if (!alive()) return;
            ready = true;
            // Редактирование могли включить, пока окно загружалось.
            if (editing) setInteractive(true);
            applySettings(ctx.settings.overlay);
            contents.send("general-settings", ctx.settings.general);
            contents.send("appearance-settings", ctx.settings.appearance);
            contents.send("overlay-edit-mode", editing);
            const queued = pendingMessages;
            pendingMessages = [];
            for (const message of queued) contents.send("twitch-chat-message", message);
        });

        win.loadFile(path.join(ROOT, "public", "overlay.html")).catch((error) => {
            console.error("Ошибка загрузки Overlay:", error);
        });

        win.on("closed", () => {
            stopTopWatch();
            win = null;
            ready = false;
            editing = false;
            pendingMessages = [];
        });
    }

    function close() {
        editing = false;
        ready = false;
        if (alive()) {
            saveBounds();
            win.destroy();
        }
        win = null;
    }

    function toggleVisible() {
        if (!alive()) return create();
        if (win.isVisible()) win.hide();
        else win.show();
    }

    /* ---------- режим редактирования ---------- */

    function setInteractive(on) {
        win.setIgnoreMouseEvents(!on);
        win.setFocusable(on);
        if (on) win.focus();
    }

    /** Включить или выключить редактирование (окно создаётся, если его нет). */
    function setEditing(on) {
        editing = on;
        if (!alive()) {
            if (on) create();
            return;
        }
        win.show();
        if (on) {
            setInteractive(true);
        } else {
            keepOnScreen();
            setInteractive(false);
            applyTopmost();
        }
        if (ready) win.webContents.send("overlay-edit-mode", on);
    }

    /** Горячая клавиша: скрытое или закрытое окно открыть в редактировании, иначе переключить. */
    function toggleEditing() {
        if (!alive() || !win.isVisible()) setEditing(true);
        else setEditing(!editing);
    }

    function move(deltaX, deltaY) {
        if (!editing || !alive()) return;
        const b = win.getBounds();
        win.setPosition(Math.round(b.x + Number(deltaX)), Math.round(b.y + Number(deltaY)));
        saveBounds();
    }

    /** direction — стороны, за которые тянут: n, s, e, w и их сочетания. */
    function resize(direction, deltaX, deltaY) {
        if (!editing || !alive()) return;
        const b = win.getBounds();
        const dx = Number(deltaX) || 0;
        const dy = Number(deltaY) || 0;
        const dir = String(direction || "");
        let { x, y, width, height } = b;

        if (dir.includes("e")) width = Math.max(MIN_WIDTH, b.width + dx);
        if (dir.includes("s")) height = Math.max(MIN_HEIGHT, b.height + dy);
        if (dir.includes("w")) {
            width = Math.max(MIN_WIDTH, b.width - dx);
            x = b.x + b.width - width;
        }
        if (dir.includes("n")) {
            height = Math.max(MIN_HEIGHT, b.height - dy);
            y = b.y + b.height - height;
        }
        win.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
        saveBounds();
    }

    /* ---------- IPC ---------- */

    ipcMain.on("overlay-open", create);
    ipcMain.on("overlay-close", close);
    ipcMain.on("overlay-edit-toggle", () => setEditing(!editing));
    ipcMain.on("overlay-edit", () => setEditing(true));
    ipcMain.on("overlay-edit-stop", () => setEditing(false));
    ipcMain.on("overlay-move", (_e, dx, dy) => move(dx, dy));
    ipcMain.on("overlay-resize", (_e, direction, dx, dy) => resize(direction, dx, dy));

    return {
        create,
        close,
        send,
        applySettings,
        applyTopmost,
        toggleVisible,
        toggleEditing
    };
}

module.exports = { createOverlayWindow };
