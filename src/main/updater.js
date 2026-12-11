/* =========================
   АВТООБНОВЛЕНИЕ
   Проверяем по запросу (и при запуске, если включено в «Общих»).
   Скачивание — только после подтверждения пользователем; после загрузки
   программа закрывается, ставит обновление и запускается заново.
========================= */

const { app, ipcMain } = require("electron");
const { autoUpdater } = require("electron-updater");

function createUpdater(ctx) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;

    let checking = false;
    let downloading = false;
    let installScheduled = false;

    function report(result) {
        ctx.windows.send("update-check-result", { currentVersion: app.getVersion(), ...result });
    }

    autoUpdater.on("update-available", (info) => {
        report({ status: "available", latestVersion: info?.version || null });
    });

    autoUpdater.on("update-not-available", (info) => {
        report({ status: "up-to-date", latestVersion: info?.version || app.getVersion() });
    });

    autoUpdater.on("download-progress", (progress) => {
        report({
            status: "downloading",
            percent: Number.isFinite(progress?.percent) ? progress.percent : null,
            bytesPerSecond: progress?.bytesPerSecond || 0,
            transferred: progress?.transferred || 0,
            total: progress?.total || 0
        });
    });

    autoUpdater.on("update-cancelled", (info) => {
        downloading = false;
        installScheduled = false;
        report({ status: "cancelled", latestVersion: info?.version || null, error: "Загрузка обновления отменена." });
    });

    autoUpdater.on("update-downloaded", (info) => {
        report({ status: "downloaded", latestVersion: info?.version || null });
        downloading = false;
        if (installScheduled) return;
        installScheduled = true;

        // Даём окну показать статус, затем закрываемся и ставим обновление.
        setTimeout(() => {
            try {
                // Настоящий выход: окно не должно уходить в трей.
                app.isQuitting = true;
                autoUpdater.quitAndInstall(false, true);
            } catch (error) {
                installScheduled = false;
                report({ status: "unavailable", error: `Не удалось установить обновление: ${error?.message || error}` });
            }
        }, 1200);
    });

    autoUpdater.on("error", (error) => {
        report({ status: "unavailable", error: error?.message || String(error) });
    });

    async function check(force = false) {
        if (!app.isPackaged) {
            console.log("AutoUpdater: development mode, skipped");
            if (force) report({ status: "unavailable", error: "Проверка обновлений доступна только в установленной версии приложения." });
            return null;
        }
        if (!force && !ctx.settings.general.checkUpdates) return null;
        if (checking) {
            report({ status: "checking", message: "Проверка уже выполняется." });
            return null;
        }

        checking = true;
        report({ status: "checking" });
        try {
            // Результат придёт событиями update-available / update-not-available.
            const result = await autoUpdater.checkForUpdates();
            if (!result) report({ status: "unavailable", error: "Средство обновления недоступно." });
            return result;
        } catch (error) {
            console.error("AutoUpdater: ошибка проверки:", error);
            report({ status: "unavailable", error: error?.message || String(error) });
            return null;
        } finally {
            checking = false;
        }
    }

    async function download() {
        if (!app.isPackaged) {
            report({ status: "unavailable", error: "Скачивание обновления доступно только в установленной версии приложения." });
            return;
        }
        if (downloading || installScheduled) return;
        downloading = true;
        try {
            report({ status: "downloading" });
            await autoUpdater.downloadUpdate();
        } catch (error) {
            downloading = false;
            installScheduled = false;
            console.error("AutoUpdater: ошибка загрузки:", error);
            report({ status: "unavailable", error: `Не удалось скачать обновление: ${error?.message || error}` });
        }
    }

    ipcMain.on("general-check-updates", (_event, force) => check(Boolean(force)));
    ipcMain.on("general-download-update", download);
    ipcMain.handle("app-get-version", () => app.getVersion());

    return {
        check,
        /** Программа закрывается ради установки обновления. */
        get installing() { return installScheduled; }
    };
}

module.exports = { createUpdater };
