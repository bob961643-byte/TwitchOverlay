/* =========================
   ФОЛЛОВЕРЫ (followers.json)
   При каждом запуске сравниваем список фолловеров с прошлым и
   показываем, кто подписался и кто отписался. Логика — в FollowerTracker.
========================= */

const { ipcMain, Notification } = require("electron");
const { FollowerTracker } = require("../services/follower-tracker");
const { dataPath, readJson, saveJson } = require("./storage");

const FILE = dataPath("followers.json");

function createFollowers(ctx) {
    const { auth } = ctx;

    const tracker = new FollowerTracker({
        helix: auth.helix,
        getAuth: auth.getAuth,
        load: () => readJson(FILE),
        save: (data) => saveJson(FILE, data, 0),
        onStatus: (status) => ctx.windows.send("followers-status", status),
        onEvents: notify
    });

    function notify(events) {
        if (!tracker.settings.notify || !Notification.isSupported()) return;
        const names = (list) => {
            const shown = list.slice(0, 3).map((e) => e.name || e.login);
            return list.length > 3 ? `${shown.join(", ")} и ещё ${list.length - 3}` : shown.join(", ");
        };
        const follows = events.filter((e) => e.type === "follow");
        const unfollows = events.filter((e) => e.type === "unfollow");
        const lines = [];
        if (follows.length) lines.push(`Подписались: ${names(follows)}`);
        if (unfollows.length) lines.push(`Отписались: ${names(unfollows)}`);

        const notification = new Notification({ title: "Twitch Overlay — фолловеры", body: lines.join("\n") });
        notification.on("click", () => ctx.windows.showPage("followers"));
        notification.show();
    }

    ipcMain.handle("followers-get-status", () => ({
        ...tracker.getStatus(),
        hasScope: auth.token?.scopes ? auth.hasScope(auth.SCOPES.followersRead) : null,
        loggedIn: auth.loggedIn
    }));
    ipcMain.handle("followers-check", () => tracker.check());
    ipcMain.handle("followers-set-settings", (_e, next) => tracker.setSettings(next || {}));
    ipcMain.handle("followers-clear-history", () => {
        tracker.clearHistory();
        return true;
    });

    return {
        start: () => tracker.start(),
        check: () => tracker.check().catch(() => {})
    };
}

module.exports = { createFollowers };
