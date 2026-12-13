/* =========================
   МОСТ МЕЖДУ ОКНОМ НАСТРОЕК И ПРОГРАММОЙ
   window.electronAPI — всё, что окно настроек может попросить у программы.
   invoke — запрос с ответом (Promise), send — команда без ответа,
   on…  — подписка на события программы.
   Обработчики каналов — в src/main/*.js (ipcMain.handle / ipcMain.on).
========================= */

const { contextBridge, ipcRenderer } = require("electron");

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const send = (channel) => (...args) => ipcRenderer.send(channel, ...args);
const listen = (channel) => (callback) => ipcRenderer.on(channel, (_event, data) => callback(data));

contextBridge.exposeInMainWorld("electronAPI", {
    /* ---------- окно ---------- */
    minimize: send("window-minimize"),
    maximize: send("window-maximize"),
    close: send("window-close"),
    showSettings: send("window-show"),
    onOpenPage: listen("open-page"),

    /* ---------- общие настройки и обновления ---------- */
    getAppVersion: invoke("app-get-version"),
    getGeneralSettings: invoke("general-get-settings"),
    setGeneralSettings: send("general-set-settings"),
    onGeneralSettings: listen("general-settings"),
    checkForUpdates: (force = false) => ipcRenderer.send("general-check-updates", Boolean(force)),
    downloadUpdate: send("general-download-update"),
    onUpdateCheckResult: listen("update-check-result"),

    /* ---------- горячие клавиши ---------- */
    getHotkeys: invoke("hotkeys-get-settings"),
    setHotkeys: send("hotkeys-set-settings"),
    startHotkeyRecording: send("hotkeys-start-recording"),
    cancelHotkeyRecording: send("hotkeys-cancel-recording"),
    onHotkeys: listen("hotkeys-settings"),
    onHotkeysSaveResult: listen("hotkeys-save-result"),

    /* ---------- оформление ---------- */
    getAppearanceSettings: invoke("appearance-get-settings"),
    setAppearanceSettings: send("appearance-set-settings"),
    onAppearanceSettings: listen("appearance-settings"),

    /* ---------- чат на экране и профили ---------- */
    openOverlay: send("overlay-open"),
    closeOverlay: send("overlay-close"),
    editOverlay: send("overlay-edit-toggle"),
    stopEditingOverlay: send("overlay-edit-stop"),
    getOverlaySettings: invoke("overlay-get-settings"),
    setOverlaySettings: send("overlay-set-settings"),
    onOverlaySettings: listen("overlay-settings"),
    getProfiles: invoke("profiles-get"),
    createProfile: send("profiles-create"),
    selectProfile: send("profiles-select"),
    updateCurrentProfile: send("profiles-update-current"),
    renameProfile: send("profiles-rename"),
    deleteProfile: send("profiles-delete"),
    onProfilesResult: listen("profiles-result"),

    /* ---------- Twitch: вход (только вкладка «Twitch») ---------- */
    twitchLogin: send("twitch-login"),
    twitchLogout: send("twitch-logout"),
    getTwitchSessionStatus: invoke("twitch-session-status"),
    onTwitchLoginStarted: listen("twitch-login-started"),
    onTwitchLoginSuccess: listen("twitch-login-success"),
    onTwitchLoginError: listen("twitch-login-error"),
    onTwitchSessionRestored: listen("twitch-session-restored"),
    onTwitchLoggedOut: listen("twitch-logged-out"),

    /* ---------- Twitch: чат ---------- */
    checkTwitchChannel: invoke("twitch-check-channel"),
    connectTwitchChat: (channel) => ipcRenderer.invoke("twitch-connect-chat", channel || null),
    disconnectTwitchChat: invoke("twitch-disconnect-chat"),
    onTwitchChatConnected: listen("twitch-chat-connected"),
    onTwitchChatDisconnected: listen("twitch-chat-disconnected"),
    onTwitchChatMessage: listen("twitch-chat-message"),
    onThirdPartyEmotesLoaded: listen("third-party-emotes-loaded"),

    /* ---------- OBS ---------- */
    getObsSettings: invoke("obs-get-settings"),
    setObsSettings: send("obs-set-settings"),
    connectObs: invoke("obs-connect"),
    disconnectObs: invoke("obs-disconnect"),
    listObsSources: invoke("obs-list-sources"),
    onObsStatus: listen("obs-status"),

    /* ---------- снег для OBS ---------- */
    getSnowSettings: invoke("snow-get-settings"),
    setSnowSettings: invoke("snow-set-settings"),
    onSnowSettings: listen("snow-settings"),

    /* ---------- реакции аватара (veadotube) ---------- */
    getVeadoStatus: invoke("veado-get-status"),
    setVeadoSettings: invoke("veado-set-settings"),
    refreshVeadoStates: invoke("veado-refresh-states"),
    testVeadoReaction: (state, effect, durationSec, throwItem) => ipcRenderer.invoke("veado-test", { state, effect, durationSec, throwItem }),
    addVeadoThrowItems: invoke("veado-add-throw-items"),
    removeVeadoThrowItem: invoke("veado-remove-throw-item"),
    getVeadoRewards: invoke("veado-get-rewards"),
    createVeadoReward: (title, cost) => ipcRenderer.invoke("veado-create-reward", { title, cost }),
    pickVeadoHandImage: invoke("veado-pick-hand-image"),
    onVeadoStatus: listen("veado-status"),

    /* ---------- фолловеры ---------- */
    getFollowersStatus: invoke("followers-get-status"),
    checkFollowers: invoke("followers-check"),
    setFollowersSettings: invoke("followers-set-settings"),
    clearFollowersHistory: invoke("followers-clear-history"),
    onFollowersStatus: listen("followers-status"),

    /* ---------- заказ музыки ---------- */
    getMusicState: invoke("music-get-state"),
    setMusicSettings: invoke("music-set-settings"),
    addMusic: invoke("music-add"),
    removeMusic: (id, ban) => ipcRenderer.invoke("music-remove", { id, ban }),
    clearMusicQueue: invoke("music-clear"),
    moveMusic: (id, delta) => ipcRenderer.invoke("music-move", { id, delta }),
    playMusic: invoke("music-play"),
    skipMusic: invoke("music-skip"),
    setMusicVolume: invoke("music-volume"),
    yandexLogin: invoke("music-yandex-login"),
    yandexLogout: invoke("music-yandex-logout"),
    createMusicReward: (title, cost) => ipcRenderer.invoke("music-create-reward", { title, cost }),
    onMusicState: listen("music-state")
});
