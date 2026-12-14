/* =========================
   OBS WEBSOCKET (obs-settings.json)
   Подключение к OBS нужно для эффектов аватара. Пароль хранится
   зашифрованным и никогда не отправляется обратно в окно настроек.
========================= */

const { ipcMain } = require("electron");
const WebSocket = require("ws");
const { ObsClient } = require("../services/obs-client");
const { AvatarEffects } = require("../services/avatar-effects");
const { dataPath, readJson, saveJson, encryptSecret, decryptSecret } = require("./storage");

const FILE = dataPath("obs-settings.json");

function createObs(ctx) {
    const client = new ObsClient({ WebSocket });
    const effects = new AvatarEffects({ obs: client });

    // Пароль расшифровываем только при подключении (после app ready).
    let settings = { host: "127.0.0.1", port: 4455, autoConnect: false, passwordSecret: "" };

    /** Читает настройки; вызывать после app ready (нужен safeStorage). */
    function load() {
        const raw = readJson(FILE) || {};
        settings = {
            host: String(raw.host || "127.0.0.1").trim() || "127.0.0.1",
            port: Math.max(1, Math.min(65535, Number(raw.port) || 4455)),
            autoConnect: Boolean(raw.autoConnect),
            passwordSecret: String(raw.passwordSecret || "")
        };
        // Старые версии хранили пароль открытым текстом — шифруем.
        if (raw.password && !settings.passwordSecret) {
            settings.passwordSecret = encryptSecret(String(raw.password));
            save();
        }
    }

    function save() {
        saveJson(FILE, settings);
    }

    function publicSettings() {
        return {
            host: settings.host,
            port: settings.port,
            autoConnect: settings.autoConnect,
            hasPassword: Boolean(settings.passwordSecret),
            status: client.getStatus()
        };
    }

    function connect() {
        client.configure({ host: settings.host, port: settings.port, password: decryptSecret(settings.passwordSecret) });
        client.connect();
        return { success: true, status: client.getStatus() };
    }

    client.on("status", () => ctx.windows.send("obs-status", client.getStatus()));

    // Если OBS запустили раньше программы, источники «Браузер» с нашими страницами
    // открылись с ошибкой (сервера ещё не было), а сами OBS их не перезагружает.
    // При первом подключении за запуск программы обновляем такие источники.
    let refreshedOnce = false;
    client.on("connected", () => {
        if (refreshedOnce) return;
        refreshedOnce = true;
        refreshOurSources().catch((error) => console.error("Не удалось обновить источники OBS:", error?.message || error));
    });

    async function refreshOurSources() {
        const { inputs = [] } = await client.request("GetInputList", { inputKind: "browser_source" });
        const ours = /^https?:\/\/(?:127\.0\.0\.1|localhost):3000\//i;
        for (const input of inputs) {
            const { inputSettings = {} } = await client.request("GetInputSettings", { inputName: input.inputName });
            if (inputSettings.is_local_file || !ours.test(String(inputSettings.url || ""))) continue;
            await client.request("PressInputPropertiesButton", { inputName: input.inputName, propertyName: "refreshnocache" });
            console.log(`OBS: обновлён источник «${input.inputName}»`);
        }
    }

    ipcMain.handle("obs-get-settings", publicSettings);
    ipcMain.on("obs-set-settings", (_e, incoming) => {
        if (!incoming || typeof incoming !== "object") return;
        settings.host = String(incoming.host || settings.host).trim() || "127.0.0.1";
        settings.port = Math.max(1, Math.min(65535, Number(incoming.port) || settings.port || 4455));
        if (typeof incoming.autoConnect === "boolean") settings.autoConnect = incoming.autoConnect;
        // Пустое поле пароля — оставить сохранённый; clearPassword — удалить.
        if (incoming.clearPassword) settings.passwordSecret = "";
        else if (typeof incoming.password === "string" && incoming.password) settings.passwordSecret = encryptSecret(incoming.password);
        save();
        ctx.windows.send("obs-status", client.getStatus());
    });
    // Подключение запоминается: при следующем запуске программа подключится сама.
    ipcMain.handle("obs-connect", () => {
        settings.autoConnect = true;
        save();
        return connect();
    });
    ipcMain.handle("obs-disconnect", () => {
        settings.autoConnect = false;
        save();
        client.disconnect();
        return { success: true, status: client.getStatus() };
    });
    ipcMain.handle("obs-list-sources", async () => {
        try {
            return { success: true, ...(await effects.listSources()) };
        } catch (error) {
            return { success: false, error: error?.message || String(error) };
        }
    });

    return {
        client,
        effects,
        load,
        /** Подключиться при запуске, если в прошлый раз были подключены. */
        autoConnect: () => { if (settings.autoConnect) connect(); },
        disconnect: () => client.disconnect(),
        get connected() { return client.connected; }
    };
}

module.exports = { createObs };
