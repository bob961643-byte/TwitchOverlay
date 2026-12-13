/* =========================
   ГЛОБАЛЬНЫЕ ГОРЯЧИЕ КЛАВИШИ (hotkeys.json)
   Работают, даже когда окно программы свёрнуто.
========================= */

const { globalShortcut, ipcMain } = require("electron");
const { dataPath, loadJson, saveJson } = require("./storage");

const FILE = dataPath("hotkeys.json");

const DEFAULT_HOTKEYS = {
    toggleOverlay: "CommandOrControl+Shift+O",
    showSettings: "CommandOrControl+Shift+S",
    editOverlay: "CommandOrControl+Shift+M",
    toggleMessageBackdrop: "CommandOrControl+Shift+B",
    toggleSnow: "CommandOrControl+Shift+N"
};

function normalizeAccelerator(value) {
    const key = String(value || "").trim();
    return process.platform === "win32" ? key.replace(/CommandOrControl/gi, "Ctrl") : key;
}

function normalizeHotkeys(settings) {
    const result = { ...DEFAULT_HOTKEYS, ...(settings || {}) };
    for (const action of Object.keys(result)) result[action] = normalizeAccelerator(result[action]);
    return result;
}

function createHotkeys(ctx) {
    let hotkeys = normalizeHotkeys(loadJson(FILE, DEFAULT_HOTKEYS));

    /** Что делает каждая клавиша. */
    const ACTIONS = {
        toggleOverlay: () => ctx.overlay.toggleVisible(),
        showSettings: () => ctx.windows.show(),
        editOverlay: () => ctx.overlay.toggleEditing(),
        // Окно настроек узнает о смене через событие "general-settings".
        toggleMessageBackdrop: () => ctx.settings.toggleBackdrop(),
        toggleSnow: () => ctx.snow.toggle()
    };

    function run(action) {
        ACTIONS[action]?.();
    }

    function bind(action, key) {
        return globalShortcut.register(key, () => run(action));
    }

    /** Регистрирует все клавиши заново. */
    function registerAll() {
        globalShortcut.unregisterAll();
        for (const [action, key] of Object.entries(hotkeys)) {
            if (!key) continue;
            try {
                if (!bind(action, key)) console.error("Не удалось зарегистрировать горячую клавишу:", action, key);
            } catch (error) {
                console.error("Ошибка регистрации горячей клавиши:", action, key, error);
            }
        }
    }

    /**
     * Меняет только изменённые клавиши; остальные продолжают работать.
     * Если новую комбинацию занять не удалось — возвращает старые.
     */
    function applyChanged(requested) {
        const changed = Object.keys(requested).filter((action) => hotkeys[action] !== requested[action]);
        for (const action of changed) {
            if (hotkeys[action]) try { globalShortcut.unregister(hotkeys[action]); } catch {}
        }

        const bound = [];
        let failedKey = null;
        for (const action of changed) {
            const key = requested[action];
            if (!key) continue;
            let ok = false;
            try { ok = bind(action, key); } catch {}
            if (!ok) {
                failedKey = key;
                break;
            }
            bound.push(key);
        }

        if (failedKey) {
            for (const key of bound) try { globalShortcut.unregister(key); } catch {}
            for (const action of changed) {
                if (hotkeys[action]) try { bind(action, hotkeys[action]); } catch {}
            }
        }
        return failedKey;
    }

    function saveAndSync() {
        saveJson(FILE, hotkeys);
        ctx.windows.send("hotkeys-settings", hotkeys);
    }

    ipcMain.handle("hotkeys-get-settings", () => hotkeys);

    // Пока пользователь нажимает новую комбинацию, старая не должна срабатывать.
    ipcMain.on("hotkeys-start-recording", (_e, action) => {
        if (hotkeys[action]) try { globalShortcut.unregister(hotkeys[action]); } catch {}
    });
    ipcMain.on("hotkeys-cancel-recording", () => {
        registerAll();
        saveAndSync();
    });

    ipcMain.on("hotkeys-set-settings", (event, incoming) => {
        if (!incoming || typeof incoming !== "object") return;
        const reply = (result) => event.sender.send("hotkeys-save-result", { ...result, settings: hotkeys });
        const requested = normalizeHotkeys(incoming);

        const keys = Object.values(requested).filter(Boolean).map((k) => k.toLowerCase());
        if (new Set(keys).size !== keys.length) {
            registerAll();
            return reply({ success: false, error: "Одна комбинация назначена нескольким действиям." });
        }

        const failedKey = applyChanged(requested);
        if (failedKey) {
            return reply({ success: false, error: `Не удалось назначить «${failedKey}». Эта глобальная комбинация сейчас недоступна в Windows.` });
        }
        hotkeys = requested;
        saveAndSync();
        reply({ success: true });
    });

    return {
        registerAll,
        unregisterAll: () => { try { globalShortcut.unregisterAll(); } catch {} }
    };
}

module.exports = { createHotkeys };
