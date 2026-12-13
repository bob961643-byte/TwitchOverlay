/* =========================
   TWITCH OVERLAY — ТОЧКА ВХОДА
   Здесь только сборка программы из частей и порядок запуска/выхода.
   Каждая часть живёт в своём файле в src/main (см. ARCHITECTURE.md):

   storage        — файлы и шифрование
   windows        — главное окно и трей
   settings       — общие настройки, вид чата, профили, оформление
   twitch-auth    — единственный вход в Twitch
   twitch-chat    — чат канала
   overlay-window — прозрачный чат поверх окон
   web-server     — страницы для OBS (127.0.0.1:3000)
   hotkeys, updater, obs, rewards, veado, followers, music, auto-chat

   Части получают общий объект ctx и обращаются друг к другу через него
   в момент вызова, поэтому порядок создания важен только для того,
   что используется сразу при создании.
========================= */

const { app } = require("electron");

// Вторая копия программы только показывает окно первой и закрывается.
if (!app.requestSingleInstanceLock()) {
    app.quit();
    process.exit(0);
}

// Тот же id, что у ярлыка установщика, — иначе Windows не показывает уведомления.
if (process.platform === "win32") app.setAppUserModelId("com.twitchoverlay.app");

const { createWindows } = require("./src/main/windows");
const { createSettings } = require("./src/main/settings");
const { createUpdater } = require("./src/main/updater");
const { createTwitchAuth } = require("./src/main/twitch-auth");
const { createTwitchChat } = require("./src/main/twitch-chat");
const { createOverlayWindow } = require("./src/main/overlay-window");
const { createWebServer } = require("./src/main/web-server");
const { createHotkeys } = require("./src/main/hotkeys");
const { createObs } = require("./src/main/obs");
const { createRewards } = require("./src/main/rewards");
const { createVeado } = require("./src/main/veado");
const { createFollowers } = require("./src/main/followers");
const { createMusic } = require("./src/main/music");
const { createAutoChat } = require("./src/main/auto-chat");
const { createSnow } = require("./src/main/snow");

const ctx = {};

ctx.quit = quit;
ctx.windows = createWindows(ctx);
ctx.settings = createSettings();
ctx.updater = createUpdater(ctx);
ctx.auth = createTwitchAuth(ctx);
ctx.overlay = createOverlayWindow(ctx);
ctx.web = createWebServer(ctx);
ctx.chat = createTwitchChat(ctx);
ctx.hotkeys = createHotkeys(ctx);
ctx.obs = createObs(ctx);
ctx.rewards = createRewards(ctx);
ctx.veado = createVeado(ctx);
ctx.followers = createFollowers(ctx);
ctx.music = createMusic(ctx);
ctx.autoChat = createAutoChat(ctx);
ctx.snow = createSnow(ctx);

/** Событие чата — во все места, где показывается чат. */
ctx.broadcast = (channel, payload) => {
    ctx.windows.send(channel, payload);
    ctx.overlay.send(channel, payload);
    ctx.web.broadcast(channel, payload);
};

/* ---------- связи между частями ---------- */

ctx.settings.on("general", (general) => {
    ctx.windows.send("general-settings", general);
    ctx.overlay.send("general-settings", general);
    ctx.overlay.applyTopmost();
    ctx.autoChat.restart();
});

ctx.settings.on("overlay", (overlay) => {
    ctx.windows.send("overlay-settings", overlay);
    ctx.overlay.applySettings(overlay);
    ctx.web.broadcast("overlay-settings", overlay);
});

ctx.settings.on("appearance", (appearance) => {
    ctx.windows.send("appearance-settings", appearance);
    ctx.overlay.send("appearance-settings", appearance);
});

// Новый вход мог дать другие разрешения: заново подключаем всё, что от него зависит.
ctx.auth.on("login", () => {
    ctx.autoChat.restart();
    ctx.rewards.reset();
    ctx.followers.check();
});

// Перед выходом из аккаунта, пока токен ещё есть.
ctx.auth.on("before-logout", async () => {
    await ctx.chat.disconnect();
    await ctx.rewards.disableAll();
});

ctx.auth.on("logout", () => ctx.rewards.reset());

app.on("second-instance", () => ctx.windows.show());

/* ---------- запуск ---------- */

app.whenReady().then(async () => {
    // Секреты (токены, пароль OBS) можно расшифровать только после app ready.
    ctx.auth.load();
    ctx.obs.load();
    ctx.music.loadYandexToken();
    ctx.settings.applyAutoStart();

    ctx.web.start();
    ctx.music.attach(ctx.web.io);
    ctx.snow.attach(ctx.web.io);

    ctx.windows.create();
    ctx.windows.createTray();
    ctx.hotkeys.registerAll();
    setTimeout(() => ctx.updater.check(), 1500);

    if (await ctx.auth.validate()) ctx.windows.send("twitch-session-restored");
    ctx.auth.startKeepAlive();

    ctx.autoChat.restart();
    ctx.veado.syncServices();
    ctx.followers.start();
    ctx.obs.autoConnect();
});

/* ---------- выход ---------- */

let stopped = false;

/** Останавливает всё, что работает в фоне. Можно вызывать несколько раз. */
function stopEverything() {
    if (stopped) return;
    stopped = true;
    ctx.autoChat.stop();
    ctx.hotkeys.unregisterAll();
    ctx.chat.disconnect();
    ctx.obs.disconnect();
    ctx.rewards.stop();
    ctx.veado.stop();
    ctx.overlay.close();
    ctx.windows.destroy();
}

/** «Закрыть программу» в меню трея. */
function quit() {
    app.isQuitting = true;
    app.quit();
}

// Выключение наград при выходе: none → pending → done.
let rewardsShutdown = "none";

app.on("before-quit", (event) => {
    app.isQuitting = true;
    ctx.rewards.beginShutdown();

    // Сначала выключаем награды программы, чтобы зрители не тратили баллы,
    // пока программа закрыта. При установке обновления не ждём:
    // награды выключатся при следующем запуске.
    if (rewardsShutdown === "pending") {
        event.preventDefault();
        return;
    }
    if (rewardsShutdown === "none" && ctx.rewards.hasEnabled() && !ctx.updater.installing) {
        rewardsShutdown = "pending";
        event.preventDefault();
        ctx.rewards.disableAll().finally(() => {
            rewardsShutdown = "done";
            app.quit();
        });
        return;
    }
    rewardsShutdown = "done";
    stopEverything();
});

app.on("will-quit", () => ctx.hotkeys.unregisterAll());

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
