/* =========================
   НАСТРОЙКИ
   general     — вкладка «Общие» (general-settings.json)
   overlay     — вид чата на экране и в OBS (overlay-settings.json)
   appearance  — оформление окна настроек (appearance-settings.json)
   profiles    — сохранённые наборы настроек чата (profiles.json)

   Модуль только хранит и проверяет значения. Об изменениях сообщает
   событиями, а рассылкой по окнам занимаются подписчики (см. main.js):
     "general"    (settings) — изменились общие настройки
     "overlay"    (settings) — изменились настройки чата
     "appearance" (settings) — изменилось оформление
========================= */

const { app, ipcMain } = require("electron");
const { EventEmitter } = require("events");
const { dataPath, clone, readJson, loadJson, saveJson } = require("./storage");

const FILES = {
    general: dataPath("general-settings.json"),
    overlay: dataPath("overlay-settings.json"),
    appearance: dataPath("appearance-settings.json"),
    profiles: dataPath("profiles.json")
};

const DEFAULT_GENERAL = {
    autoStart: true,
    checkUpdates: true,
    language: "Русский",
    alwaysOnTop: true,
    showMessageTime: true,
    hideEmptyMessages: false,
    autoBackgroundTheme: true,
    backgroundCheckInterval: 1,
    messageFilterEnabled: false,
    messageFilterWords: "",
    autoChatStatus: false,
    messageBackdropEnabled: false
};

const DEFAULT_OVERLAY = {
    fontSize: 20, opacity: 85, maxMessages: 10, messageDuration: 30,
    usernameColor: "#ffffff", usernameStyle: "bold",
    useTwitchUsernameColor: true, readableUsernameColors: true,
    chatHorizontal: "left", chatVertical: "top",
    messageBackgroundEnabled: false, messageBackgroundOpacity: 70,
    messageBorderRadius: 6, messagePadding: 2, messageGap: 5,
    textShadowEnabled: true, emoteSize: 30, gifSize: 64, badgeSize: 20,
    emoteSpacing: 2, showTwitchEmotes: true, showBadges: true,
    showBttvEmotes: true, show7tvEmotes: true, animatedEmotes: true, showUnicodeEmotes: true,
    messageEnterEnabled: true, messageEnterType: "fade", messageEnterDuration: 0.2,
    messageExitEnabled: true, messageExitType: "fade", messageExitDuration: 0.25
};

const DEFAULT_APPEARANCE = {
    primaryColor: "#9147ff",
    textScale: "medium",
    theme: "dark",
    overlayEditBorder: true
};

const MAIN_PROFILE = "Основной профиль";
const LANGUAGES = ["Русский", "English", "Deutsch", "Українська"];
const ANIMATIONS = ["fade", "left", "right", "top", "bottom", "scale", "none"];

/** Число в пределах [min, max]; иначе значение по умолчанию. */
function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function oneOf(value, allowed, fallback) {
    return allowed.includes(value) ? value : fallback;
}

function normalizeGeneral(input) {
    const s = { ...DEFAULT_GENERAL, ...input };
    return {
        autoStart: Boolean(s.autoStart),
        checkUpdates: Boolean(s.checkUpdates),
        language: oneOf(s.language, LANGUAGES, "Русский"),
        alwaysOnTop: Boolean(s.alwaysOnTop),
        showMessageTime: Boolean(s.showMessageTime),
        hideEmptyMessages: Boolean(s.hideEmptyMessages),
        autoBackgroundTheme: Boolean(s.autoBackgroundTheme),
        backgroundCheckInterval: Math.max(0.5, Math.min(60, Number(s.backgroundCheckInterval) || 1)),
        messageFilterEnabled: Boolean(s.messageFilterEnabled),
        messageFilterWords: String(s.messageFilterWords || ""),
        autoChatStatus: Boolean(s.autoChatStatus),
        messageBackdropEnabled: Boolean(s.messageBackdropEnabled)
    };
}

function normalizeOverlay(input) {
    const s = { ...DEFAULT_OVERLAY, ...input };
    const d = DEFAULT_OVERLAY;
    return {
        ...s,
        fontSize: clampNumber(s.fontSize, 10, 100, d.fontSize),
        opacity: clampNumber(s.opacity, 0, 100, d.opacity),
        maxMessages: clampNumber(s.maxMessages, 1, 100, d.maxMessages),
        messageDuration: clampNumber(s.messageDuration, 1, 600, d.messageDuration),
        chatHorizontal: oneOf(s.chatHorizontal, ["left", "center", "right"], "left"),
        chatVertical: oneOf(s.chatVertical, ["top", "center", "bottom"], "top"),
        messageBackgroundEnabled: Boolean(s.messageBackgroundEnabled),
        messageBackgroundOpacity: clampNumber(s.messageBackgroundOpacity, 0, 100, d.messageBackgroundOpacity),
        messageBorderRadius: clampNumber(s.messageBorderRadius, 0, 50, d.messageBorderRadius),
        messagePadding: clampNumber(s.messagePadding, 0, 50, d.messagePadding),
        messageGap: clampNumber(s.messageGap, 0, 50, d.messageGap),
        textShadowEnabled: Boolean(s.textShadowEnabled),
        emoteSize: clampNumber(s.emoteSize, 16, 100, d.emoteSize),
        gifSize: clampNumber(s.gifSize, 20, 160, d.gifSize),
        badgeSize: clampNumber(s.badgeSize, 12, 60, d.badgeSize),
        emoteSpacing: clampNumber(s.emoteSpacing, 0, 20, d.emoteSpacing),
        showTwitchEmotes: Boolean(s.showTwitchEmotes),
        showBadges: Boolean(s.showBadges),
        showBttvEmotes: Boolean(s.showBttvEmotes),
        show7tvEmotes: Boolean(s.show7tvEmotes),
        animatedEmotes: Boolean(s.animatedEmotes),
        showUnicodeEmotes: Boolean(s.showUnicodeEmotes),
        messageEnterEnabled: Boolean(s.messageEnterEnabled),
        messageExitEnabled: Boolean(s.messageExitEnabled),
        messageEnterType: oneOf(s.messageEnterType, ANIMATIONS, "fade"),
        messageExitType: oneOf(s.messageExitType, ANIMATIONS, "fade"),
        messageEnterDuration: Math.max(0.1, Math.min(2, Number(s.messageEnterDuration) || 0.2)),
        messageExitDuration: Math.max(0.1, Math.min(2, Number(s.messageExitDuration) || 0.25)),
        usernameColor: /^#[0-9a-fA-F]{6}$/.test(String(s.usernameColor)) ? s.usernameColor : "#ffffff",
        useTwitchUsernameColor: s.useTwitchUsernameColor !== false,
        readableUsernameColors: s.readableUsernameColors !== false,
        usernameStyle: oneOf(s.usernameStyle, ["normal", "bold", "italic", "bold-italic"], "bold")
    };
}

function normalizeAppearance(input) {
    const s = { ...DEFAULT_APPEARANCE, ...input };
    return {
        primaryColor: /^#[0-9a-fA-F]{6}$/.test(String(s.primaryColor)) ? s.primaryColor : DEFAULT_APPEARANCE.primaryColor,
        textScale: oneOf(s.textScale, ["small", "medium", "large"], "medium"),
        theme: oneOf(s.theme, ["dark", "light", "system"], "dark"),
        overlayEditBorder: Boolean(s.overlayEditBorder)
    };
}

function createSettings() {
    const events = new EventEmitter();

    let overlay = normalizeOverlay(readJson(FILES.overlay) || {});

    const savedGeneral = readJson(FILES.general) || {};
    // Старые версии хранили подложку только в настройках чата.
    if (!("messageBackdropEnabled" in savedGeneral)) {
        savedGeneral.messageBackdropEnabled = overlay.messageBackgroundEnabled === true;
    }
    let general = normalizeGeneral(savedGeneral);

    let appearance = normalizeAppearance(readJson(FILES.appearance) || {});
    saveJson(FILES.appearance, appearance);

    const profiles = loadJson(FILES.profiles, {
        activeProfile: MAIN_PROFILE,
        profiles: { [MAIN_PROFILE]: { ...overlay }, "Игровой профиль": { ...overlay } }
    });
    if (!profiles.profiles || typeof profiles.profiles !== "object") profiles.profiles = {};
    if (!profiles.profiles[MAIN_PROFILE]) profiles.profiles[MAIN_PROFILE] = { ...overlay };
    if (!profiles.profiles["Игровой профиль"]) profiles.profiles["Игровой профиль"] = { ...overlay };
    if (!profiles.profiles[profiles.activeProfile]) profiles.activeProfile = MAIN_PROFILE;
    saveProfiles();

    function saveProfiles() {
        return saveJson(FILES.profiles, profiles);
    }

    function applyAutoStart() {
        try {
            app.setLoginItemSettings({ openAtLogin: general.autoStart, openAsHidden: false });
        } catch (error) {
            console.error("Ошибка настройки автозапуска:", error);
        }
    }

    /* ---------- изменение ---------- */

    function setGeneral(incoming) {
        general = normalizeGeneral({ ...general, ...(incoming || {}) });
        saveJson(FILES.general, general);
        applyAutoStart();
        // Подложка под текст настраивается в «Общих», но хранится в настройках чата.
        if (overlay.messageBackgroundEnabled !== general.messageBackdropEnabled) {
            setOverlay({ messageBackgroundEnabled: general.messageBackdropEnabled });
        }
        events.emit("general", general);
    }

    /** Меняет настройки чата и сохраняет их в активный профиль. */
    function setOverlay(incoming) {
        overlay = normalizeOverlay({ ...overlay, ...(incoming || {}) });
        saveJson(FILES.overlay, overlay);
        profiles.profiles[profiles.activeProfile] = { ...overlay };
        saveProfiles();
        events.emit("overlay", overlay);
    }

    function setAppearance(incoming) {
        appearance = normalizeAppearance({ ...appearance, ...(incoming || {}) });
        saveJson(FILES.appearance, appearance);
        events.emit("appearance", appearance);
    }

    /** Горячая клавиша «Подложка под текст». */
    function toggleBackdrop() {
        setGeneral({ messageBackdropEnabled: !overlay.messageBackgroundEnabled });
    }

    /* ---------- профили ---------- */

    function profilesResult(event, success, error) {
        event.sender.send("profiles-result", { success, error, profiles });
    }

    function validProfileName(name) {
        return name && name.length <= 40;
    }

    function loadProfile(name) {
        overlay = normalizeOverlay(clone(profiles.profiles[name] || {}));
        profiles.activeProfile = name;
        saveJson(FILES.overlay, overlay);
        events.emit("overlay", overlay);
    }

    ipcMain.handle("profiles-get", () => profiles);

    ipcMain.on("profiles-create", (event, name) => {
        const clean = String(name || "").trim();
        if (!validProfileName(clean)) return profilesResult(event, false, "Название профиля должно содержать от 1 до 40 символов.");
        if (profiles.profiles[clean]) return profilesResult(event, false, "Профиль с таким именем уже существует.");
        profiles.profiles[clean] = clone(overlay);
        profiles.activeProfile = clean;
        if (!saveProfiles()) return profilesResult(event, false, "Не удалось сохранить новый профиль.");
        events.emit("overlay", overlay);
        profilesResult(event, true);
    });

    ipcMain.on("profiles-select", (event, name) => {
        const clean = String(name || "").trim();
        if (!profiles.profiles[clean]) return profilesResult(event, false, "Профиль не найден.");
        loadProfile(clean);
        if (!saveProfiles()) return profilesResult(event, false, "Не удалось сохранить выбранный профиль.");
        profilesResult(event, true);
    });

    ipcMain.on("profiles-update-current", (event) => {
        profiles.profiles[profiles.activeProfile || MAIN_PROFILE] = clone(overlay);
        const saved = saveProfiles();
        profilesResult(event, saved, saved ? undefined : "Не удалось сохранить профиль.");
    });

    ipcMain.on("profiles-rename", (event, oldName, newName) => {
        const from = String(oldName || "").trim();
        const to = String(newName || "").trim();
        if (!profiles.profiles[from]) return profilesResult(event, false, "Профиль не найден.");
        if (!validProfileName(to)) return profilesResult(event, false, "Название профиля должно содержать от 1 до 40 символов.");
        if (from !== to && profiles.profiles[to]) return profilesResult(event, false, "Профиль с таким именем уже существует.");
        if (from !== to) {
            profiles.profiles[to] = profiles.profiles[from];
            delete profiles.profiles[from];
            if (profiles.activeProfile === from) profiles.activeProfile = to;
        }
        const saved = saveProfiles();
        profilesResult(event, saved, saved ? undefined : "Не удалось переименовать профиль.");
    });

    ipcMain.on("profiles-delete", (event, name) => {
        const clean = String(name || "").trim();
        if (clean === MAIN_PROFILE) return profilesResult(event, false, "Основной профиль удалить нельзя.");
        if (!profiles.profiles[clean]) return profilesResult(event, false, "Профиль не найден.");
        delete profiles.profiles[clean];
        if (profiles.activeProfile === clean) loadProfile(MAIN_PROFILE);
        const saved = saveProfiles();
        profilesResult(event, saved, saved ? undefined : "Не удалось удалить профиль.");
    });

    /* ---------- IPC настроек ---------- */

    ipcMain.handle("general-get-settings", () => general);
    ipcMain.on("general-set-settings", (_event, incoming) => {
        if (incoming && typeof incoming === "object") setGeneral(incoming);
    });
    ipcMain.handle("overlay-get-settings", () => overlay);
    ipcMain.on("overlay-set-settings", (_event, incoming) => {
        setOverlay(incoming && typeof incoming === "object" ? incoming : {});
    });
    ipcMain.handle("appearance-get-settings", () => appearance);
    ipcMain.on("appearance-set-settings", (_event, incoming) => {
        if (incoming && typeof incoming === "object") setAppearance(incoming);
    });

    return {
        on: (name, listener) => events.on(name, listener),
        get general() { return general; },
        get overlay() { return overlay; },
        get appearance() { return appearance; },
        setGeneral,
        setOverlay,
        toggleBackdrop,
        applyAutoStart
    };
}

module.exports = { createSettings, normalizeOverlay, normalizeGeneral, DEFAULT_OVERLAY };
