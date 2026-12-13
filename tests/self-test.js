// Статическая проверка связей программы: каналы IPC, id элементов, пути к файлам.
// Запуск: npm test
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const readDir = (dir) => fs.readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith(".js"))
    .map((f) => read(path.join(dir, f)))
    .join("\n");

// Главный процесс — main.js и все части в src/main.
const main = read("main.js") + "\n" + readDir("src/main");
const preload = read("src/preload/preload.js");
const overlayPreload = read("src/preload/overlay-preload.js");
const indexHtml = read("public/index.html");
const pageScripts = readDir("public/js");
const overlayHtml = read("public/overlay.html");

let failed = false;
function check(ok, message) {
    if (!ok) {
        console.error("FAIL:", message);
        failed = true;
    }
}

/* ---------- IPC: у каждого вызова из окна есть обработчик ---------- */

const on = new Set([...main.matchAll(/ipcMain\.on\(\s*["']([^"']+)["']/g)].map((m) => m[1]));
const handle = new Set([...main.matchAll(/ipcMain\.handle\(\s*["']([^"']+)["']/g)].map((m) => m[1]));
for (const channel of [...preload.matchAll(/ipcRenderer\.(?:send|invoke)\(\s*["']([^"']+)["']/g)].map((m) => m[1])) {
    check(on.has(channel) || handle.has(channel), `Нет обработчика для ${channel}`);
}
for (const channel of [...preload.matchAll(/ipcRenderer\.on\(\s*["']([^"']+)["']/g)].map((m) => m[1])) {
    check(new RegExp(`send\\(\\s*["']${channel}["']`).test(main), `Главный процесс никогда не шлёт ${channel}`);
}
for (const channel of ["general-settings", "overlay-settings", "appearance-settings", "twitch-chat-message", "overlay-edit-mode"]) {
    check(new RegExp(`ipcRenderer\\.on\\(\\s*["']${channel}["']`).test(overlayPreload), `overlay-preload не слушает ${channel}`);
}

/* ---------- окно настроек: id, файлы, API ---------- */

const ids = new Set([...indexHtml.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
for (const id of [...pageScripts.matchAll(/getElementById\(["']([^"']+)["']\)/g)].map((m) => m[1])) {
    check(ids.has(id) || id === "chatHorizontal" || id === "chatVertical", `Нет элемента с id ${id}`);
}
for (const id of [...pageScripts.matchAll(/\bel\(["']([^"']+)["']\)/g)].map((m) => m[1])) {
    check(ids.has(id), `Нет элемента с id ${id}`);
}
for (const src of [...indexHtml.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map((m) => m[1])) {
    check(fs.existsSync(path.join(root, "public", src)), `index.html ссылается на несуществующий файл ${src}`);
}
const apiNames = new Set([...preload.matchAll(/^\s*([A-Za-z]+)\s*:/gm)].map((m) => m[1]));
for (const name of new Set([...pageScripts.matchAll(/(?:electronAPI|\bapi)\??\.([A-Za-z]+)\b/g)].map((m) => m[1]))) {
    check(apiNames.has(name), `Окно вызывает несуществующий electronAPI.${name}`);
}

// Кнопки и переключатели, без которых окно настроек бесполезно.
const controls = [
    "saveButton", "resetAppearanceButton", "createProfileButton", "saveCurrentProfileButton",
    "resetHotkeysButton", "manualCheckUpdatesButton", "twitchLogin", "twitchLogout", "connectChatButton",
    "launchOverlayButton", "editOverlayButton", "closeOverlayButton", "twitchTest"
];
for (const id of controls) check(ids.has(id), `Нет кнопки ${id}`);
const switches = [
    "appearanceEditBorder", "messageBackgroundEnabled", "textShadowEnabled", "showTwitchEmotes", "showBadges",
    "messageEnterEnabled", "messageExitEnabled", "emotesTwitchEnabled", "emotesBttvEnabled", "emotes7tvEnabled",
    "emotesAnimatedEnabled", "emotesUnicodeEnabled", "twitchChatEnabled"
];
for (const id of switches) {
    check(new RegExp(`["']${id}["'][\\s\\S]*addEventListener|${id}\\??\\.addEventListener|chatEnabled\\.addEventListener`).test(pageScripts), `Нет обработчика для ${id}`);
}
check(pageScripts.includes("window.electronAPI?.checkForUpdates?.(true)"), "Кнопка проверки обновлений не подключена");
check(pageScripts.includes("window.electronAPI?.downloadUpdate?.()"), "Подтверждение обновления не подключено");

/* ---------- вход в Twitch — только в одном месте ---------- */

const loginCallers = fs.readdirSync(path.join(root, "public/js")).filter((f) => /\.twitchLogin\b/.test(read(`public/js/${f}`)));
check(loginCallers.length === 1 && loginCallers[0] === "twitch.js", `Вход в Twitch вызывается не только из twitch.js: ${loginCallers.join(", ")}`);
check((main.match(/oauth2\/device/g) || []).length === 1, "Device Code Flow должен быть только в twitch-auth.js");
check(/Вход уже идёт/.test(read("src/main/twitch-auth.js")), "Повторное нажатие «Войти» должно показывать тот же код");
check(!/api\.twitch\.tv\/helix/.test(main), "Запросы к Helix должны идти через auth.helix (src/services/twitch-api.js)");

/* ---------- пути к файлам ---------- */

for (const file of ["src/preload/preload.js", "src/preload/overlay-preload.js", "public/index.html", "public/overlay.html", "assets/tray-icon.png"]) {
    check(fs.existsSync(path.join(root, file)), `Нет файла ${file}`);
}
check(/"src", "preload", "preload\.js"/.test(main) && /"src", "preload", "overlay-preload\.js"/.test(main), "Неверные пути к preload");

/* ---------- ключевые функции ---------- */

for (const field of ["fontSize", "opacity", "maxMessages", "messageDuration", "emoteSize", "badgeSize", "showTwitchEmotes", "showBttvEmotes", "show7tvEmotes", "animatedEmotes", "showUnicodeEmotes", "messageEnterEnabled", "messageExitEnabled"]) {
    check(new RegExp(`\\b${field}\\s*:`).test(main), `Нет настройки чата ${field}`);
}
check(/loadThirdPartyEmotes\(channel\)/.test(main), "BTTV/7TV не загружаются после подключения к чату");
check(/profiles-create/.test(main) && /profiles-rename/.test(main) && /profiles-delete/.test(main), "Неполные обработчики профилей");
check(/function createTray\(/.test(main) && /function quit\(/.test(main), "Нет трея или выхода из программы");
check(/id="obsBrowserSourceUrl"/.test(indexHtml) && /id="copyObsBrowserSourceUrl"/.test(indexHtml), "Нет адреса источника OBS");
check(/toggleMessageBackdrop/.test(main) && /hotkeyToggleMessageBackdrop/.test(indexHtml), "Нет горячей клавиши подложки");
check(/normalizeTwitchColor/.test(main) && /rememberColor/.test(main), "Нет сохранения цвета ников");
check(/useTwitchUsernameColor/.test(main) && /message\.color/.test(overlayHtml), "Оверлей не использует цвет ника");
check(/manualCheckUpdatesButton/.test(indexHtml) && /general-check-updates/.test(main) && /general-download-update/.test(main), "Нет ручной проверки обновлений");
check(/autoUpdater\.autoDownload = false/.test(main) && /update-cancelled/.test(main) && /download-progress/.test(main), "Обновление скачивается без подтверждения");
check(/requestSingleInstanceLock\(\)/.test(main) && /second-instance/.test(main), "Нет защиты от второй копии программы");
check(/thirdPartyEmotes/.test(overlayHtml) && /twitch-gif/.test(overlayHtml), "Оверлей не показывает GIF и сторонние эмодзи");
check(/Сохраняем сразу[\s\S]{0,80}save\(\{[\s\S]{0,400}await validate\(\)/.test(main), "Новый токен должен сохраняться до проверки");
check(/\.corrupt-/.test(main) && /sessionState: state/.test(main), "Нет обработки повреждённого или истёкшего входа");

if (failed) process.exit(1);
console.log("PASS: связи программы");
console.log(`IPC on=${on.size}, handle=${handle.size}, id в окне=${ids.size}`);
