const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
getAppVersion: () => ipcRenderer.invoke("app-get-version"),
    /* =========================
       GENERAL SETTINGS
    ========================= */

    getGeneralSettings: () => {
        return ipcRenderer.invoke(
            "general-get-settings"
        );
    },

    setGeneralSettings: (settings) => {
        ipcRenderer.send(
            "general-set-settings",
            settings
        );
    },

    checkForUpdates: (force = false) => {
        ipcRenderer.send(
            "general-check-updates",
            Boolean(force)
        );
    },

    downloadUpdate: () => {
        ipcRenderer.send("general-download-update");
    },

    onGeneralSettings: (callback) => {
        ipcRenderer.on(
            "general-settings",
            (event, settings) => {
                callback(settings);
            }
        );
    },

    onUpdateCheckResult: (callback) => {
        ipcRenderer.on(
            "update-check-result",
            (event, result) => {
                callback(result);
            }
        );
    },



    /* =========================
       HOTKEYS
    ========================= */
    getHotkeys: () => ipcRenderer.invoke("hotkeys-get-settings"),
    setHotkeys: (settings) => ipcRenderer.send("hotkeys-set-settings", settings),
    startHotkeyRecording: (action) => ipcRenderer.send("hotkeys-start-recording", action),
    cancelHotkeyRecording: () => ipcRenderer.send("hotkeys-cancel-recording"),
    onHotkeys: (callback) => ipcRenderer.on("hotkeys-settings", (event, settings) => callback(settings)),
    onHotkeysSaveResult: (callback) => ipcRenderer.on("hotkeys-save-result", (event, result) => callback(result)),

    /* =========================
       APPEARANCE
    ========================= */
    getAppearanceSettings: () => ipcRenderer.invoke("appearance-get-settings"),
    setAppearanceSettings: (settings) => ipcRenderer.send("appearance-set-settings", settings),
    onAppearanceSettings: (callback) => ipcRenderer.on("appearance-settings", (event, settings) => callback(settings)),

    /* =========================
       PROFILES
    ========================= */
    getProfiles: () => ipcRenderer.invoke("profiles-get"),
    createProfile: (name) => ipcRenderer.send("profiles-create", name),
    selectProfile: (name) => ipcRenderer.send("profiles-select", name),
    updateCurrentProfile: () => ipcRenderer.send("profiles-update-current"),
    renameProfile: (oldName, newName) => ipcRenderer.send("profiles-rename", oldName, newName),
    deleteProfile: (name) => ipcRenderer.send("profiles-delete", name),
    onProfilesResult: (callback) => ipcRenderer.on("profiles-result", (event, result) => callback(result)),

    /* =========================
       ОКНО
    ========================= */

    minimize: () => {
        ipcRenderer.send("window-minimize");
    },

    maximize: () => {
        ipcRenderer.send("window-maximize");
    },

    close: () => {
        ipcRenderer.send("window-close");
    },

    showSettings: () => {
        ipcRenderer.send("window-show");
    },

openOverlay: () => {
    ipcRenderer.send("overlay-open");
},

closeOverlay: () => {
    ipcRenderer.send("overlay-close");
},
editOverlay: () => {
    ipcRenderer.send("overlay-edit-toggle");
},

stopEditingOverlay: () => {
    ipcRenderer.send("overlay-edit-stop");
},

getOverlaySettings: () => {
    return ipcRenderer.invoke("overlay-get-settings");
},

setOverlaySettings: (settings) => {
    ipcRenderer.send("overlay-set-settings", settings);
},

onOverlaySettings: (callback) => {
    ipcRenderer.on(
        "overlay-settings",
        (event, settings) => {
            callback(settings);
        }
    );
},
    /* =========================
       TWITCH LOGIN
    ========================= */

    twitchLogin: () => {
        ipcRenderer.send("twitch-login");
    },


    /* =========================
       TWITCH SESSION
    ========================= */

    getTwitchSessionStatus: () => {
        return ipcRenderer.invoke(
            "twitch-session-status"
        );
    },

    twitchLogout: () => {
        ipcRenderer.send("twitch-logout");
    },

    checkTwitchChannel: (channel) => ipcRenderer.invoke("twitch-check-channel", channel),


    /* =========================
       TWITCH CHAT
    ========================= */

    connectTwitchChat: (channel) => {
        return ipcRenderer.invoke(
            "twitch-connect-chat",
            channel || null
        );
    },

    disconnectTwitchChat: () => {
        return ipcRenderer.invoke(
            "twitch-disconnect-chat"
        );
    },


    /* =========================
       СОБЫТИЯ АВТОРИЗАЦИИ
    ========================= */

    onTwitchLoginStarted: (callback) => {

        ipcRenderer.on(
            "twitch-login-started",
            (event, data) => {
                callback(data);
            }
        );

    },

    onTwitchLoginSuccess: (callback) => {

        ipcRenderer.on(
            "twitch-login-success",
            () => {
                callback();
            }
        );

    },

    onTwitchLoginError: (callback) => {

        ipcRenderer.on(
            "twitch-login-error",
            (event, message) => {
                callback(message);
            }
        );

    },


    /* =========================
       ВОССТАНОВЛЕНИЕ СЕССИИ
    ========================= */

    onTwitchSessionRestored: (callback) => {

        ipcRenderer.on(
            "twitch-session-restored",
            () => {
                callback();
            }
        );

    },

    onTwitchLoggedOut: (callback) => {

        ipcRenderer.on(
            "twitch-logged-out",
            () => {
                callback();
            }
        );

    },


    /* =========================
       СОБЫТИЯ ЧАТА
    ========================= */

    onTwitchChatConnected: (callback) => {

        ipcRenderer.on(
            "twitch-chat-connected",
            (event, data) => {
                callback(data);
            }
        );

    },

    onTwitchChatDisconnected: (callback) => {

        ipcRenderer.on(
            "twitch-chat-disconnected",
            (event, reason) => {
                callback(reason);
            }
        );

    },

    onTwitchChatMessage: (callback) => {

        ipcRenderer.on(
            "twitch-chat-message",
            (event, message) => {
                callback(message);
            }
        );

    },

    /* =========================
       OBS
    ========================= */
    getObsSettings: () => ipcRenderer.invoke("obs-get-settings"),
    setObsSettings: (settings) => ipcRenderer.send("obs-set-settings", settings),
    connectObs: () => ipcRenderer.invoke("obs-connect"),
    disconnectObs: () => ipcRenderer.invoke("obs-disconnect"),
    onObsStatus: (callback) => ipcRenderer.on("obs-status", (event, status) => callback(status)),
    listObsSources: () => ipcRenderer.invoke("obs-list-sources"),

    /* =========================
       VEADOTUBE MINI
    ========================= */
    getVeadoStatus: () => ipcRenderer.invoke("veado-get-status"),
    setVeadoSettings: (settings) => ipcRenderer.invoke("veado-set-settings", settings),
    refreshVeadoStates: () => ipcRenderer.invoke("veado-refresh-states"),
    testVeadoReaction: (state, effect, durationSec, throwItem) => ipcRenderer.invoke("veado-test", { state, effect, durationSec, throwItem }),
    addVeadoThrowItems: () => ipcRenderer.invoke("veado-add-throw-items"),
    removeVeadoThrowItem: (id) => ipcRenderer.invoke("veado-remove-throw-item", id),
    getVeadoRewards: () => ipcRenderer.invoke("veado-get-rewards"),
    createVeadoReward: (title, cost) => ipcRenderer.invoke("veado-create-reward", { title, cost }),
    pickVeadoHandImage: () => ipcRenderer.invoke("veado-pick-hand-image"),
    onVeadoStatus: (callback) => ipcRenderer.on("veado-status", (event, status) => callback(status)),

    /* =========================
       ФОЛЛОВЕРЫ
    ========================= */
    getFollowersStatus: () => ipcRenderer.invoke("followers-get-status"),
    checkFollowers: () => ipcRenderer.invoke("followers-check"),
    setFollowersSettings: (settings) => ipcRenderer.invoke("followers-set-settings", settings),
    clearFollowersHistory: () => ipcRenderer.invoke("followers-clear-history"),
    onFollowersStatus: (callback) => ipcRenderer.on("followers-status", (event, status) => callback(status)),
    onOpenPage: (callback) => ipcRenderer.on("open-page", (event, page) => callback(page)),

    /* =========================
       ЗАКАЗ МУЗЫКИ
    ========================= */
    getMusicState: () => ipcRenderer.invoke("music-get-state"),
    setMusicSettings: (settings) => ipcRenderer.invoke("music-set-settings", settings),
    addMusic: (input) => ipcRenderer.invoke("music-add", input),
    removeMusic: (id, ban) => ipcRenderer.invoke("music-remove", { id, ban }),
    clearMusicQueue: () => ipcRenderer.invoke("music-clear"),
    moveMusic: (id, delta) => ipcRenderer.invoke("music-move", { id, delta }),
    playMusic: (playing) => ipcRenderer.invoke("music-play", playing),
    skipMusic: () => ipcRenderer.invoke("music-skip"),
    setMusicVolume: (volume) => ipcRenderer.invoke("music-volume", volume),
    yandexLogin: () => ipcRenderer.invoke("music-yandex-login"),
    yandexLogout: () => ipcRenderer.invoke("music-yandex-logout"),
    createMusicReward: (title, cost) => ipcRenderer.invoke("music-create-reward", { title, cost }),
    onMusicState: (callback) => ipcRenderer.on("music-state", (event, state) => callback(state)),

    onThirdPartyEmotesLoaded: (callback) => {
        ipcRenderer.on("third-party-emotes-loaded", (event, data) => callback(data));
    }

});