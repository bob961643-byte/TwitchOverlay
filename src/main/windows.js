/* =========================
   ГЛАВНОЕ ОКНО И ЗНАЧОК В ТРЕЕ
   Крестик и Alt+F4 прячут окно в трей; выйти из программы можно
   через меню значка («Закрыть программу»).
========================= */

const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");

function createWindows(ctx) {
    let mainWindow = null;
    let tray = null;
    let trayHintShown = false;

    /** Главное окно, если оно открыто. */
    function get() {
        return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    }

    /** Отправить событие в окно настроек (если оно есть). */
    function send(channel, payload) {
        const win = get();
        if (win && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
    }

    function create() {
        mainWindow = new BrowserWindow({
            title: "Twitch Overlay — Настройки",
            width: 1280,
            height: 720,
            minWidth: 900,
            minHeight: 600,
            frame: false,
            backgroundColor: "#0e1016",
            webPreferences: {
                preload: path.join(ROOT, "src", "preload", "preload.js"),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false
            }
        });

        mainWindow.loadFile(path.join(ROOT, "public", "index.html"));

        mainWindow.on("close", (event) => {
            if (app.isQuitting) return;
            if (tray) {
                event.preventDefault();
                hideToTray();
            } else {
                ctx.quit();
            }
        });
        mainWindow.on("closed", () => { mainWindow = null; });
    }

    /** Показать окно настроек (создаёт его, если закрыто). */
    function show() {
        const win = get();
        if (!win) {
            create();
            return;
        }
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        win.moveTop();
    }

    /** Открыть окно на нужной вкладке (id страницы, например "followers"). */
    function showPage(page) {
        show();
        send("open-page", page);
    }

    function createTray() {
        if (tray) return;
        try {
            const iconPath = path.join(ROOT, "assets", "tray-icon.png");
            const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
            tray = new Tray(icon);
            tray.setToolTip("Twitch Overlay");
            tray.setContextMenu(Menu.buildFromTemplate([
                { label: "Открыть настройки", click: show },
                { label: "Показать / скрыть Overlay", click: () => ctx.overlay.toggleVisible() },
                { type: "separator" },
                { label: "Закрыть программу", click: () => ctx.quit() }
            ]));
            tray.on("click", show);
            tray.on("double-click", show);
        } catch (error) {
            console.error("Ошибка создания значка в области уведомлений:", error);
            tray = null;
        }
    }

    function hideToTray() {
        const win = get();
        if (!win) return;
        createTray();
        // Без значка в трее окно просто сворачиваем, чтобы программа не «пропала».
        if (!tray) {
            win.minimize();
            return;
        }
        win.hide();
        if (!trayHintShown && process.platform === "win32") {
            trayHintShown = true;
            try {
                tray.displayBalloon({
                    title: "Twitch Overlay",
                    content: "Программа свёрнута в трей. Закрыть её можно через меню значка."
                });
            } catch {}
        }
    }

    function destroy() {
        if (tray) {
            try { tray.destroy(); } catch {}
            tray = null;
        }
        const win = get();
        if (win) {
            try { win.destroy(); } catch {}
        }
        mainWindow = null;
    }

    ipcMain.on("window-minimize", () => get()?.minimize());
    ipcMain.on("window-maximize", () => {
        const win = get();
        if (!win) return;
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
    });
    ipcMain.on("window-show", show);
    ipcMain.on("window-close", hideToTray);

    return { get, send, create, show, showPage, createTray, destroy };
}

module.exports = { createWindows };
