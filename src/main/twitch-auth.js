/* =========================
   ВХОД В TWITCH — ЕДИНСТВЕННОЕ МЕСТО
   Вся программа (чат, награды, фолловеры, музыка) работает от одного
   входа. Здесь хранится токен, проверяется и обновляется, и только здесь
   запускается вход (Device Code Flow: код на странице twitch.tv/activate).

   Повторное нажатие «Войти», пока вход не закончен, не начинает новый,
   а снова показывает тот же код.

   Токен живёт ~4 часа, потом его обновляют ключом обновления (refresh token).
   Twitch принимает каждый ключ обновления ОДИН раз и выдаёт новый, поэтому
   обновление и проверка всегда идут в одном экземпляре: одновременные
   запросы ждут уже идущий, а не шлют старый ключ второй раз (иначе Twitch
   отказывает, и вход «слетает»). Пока программа открыта, токен проверяется
   и обновляется заранее, в фоне.

   События (auth.on):
     "login"  — вход выполнен или восстановлен после сбоя сети
     "logout" — пользователь вышел
========================= */

const { ipcMain, shell } = require("electron");
const { EventEmitter } = require("events");
const fs = require("fs");
const { safeStorage } = require("electron");
const { dataPath } = require("./storage");
const { createHelix } = require("../services/twitch-api");

const CLIENT_ID = "4u1wcqhcjw7ydzd933olj4yiouic7i";
const TOKEN_FILE = dataPath("twitch-token.dat");
const LOGIN_TIMEOUT_MS = 15 * 60 * 1000;
const REFRESH_AHEAD_MS = 10 * 60 * 1000;   // обновлять токен, если до конца меньше 10 минут
const CHECK_EVERY_MS = 30 * 60 * 1000;     // фоновая проверка (Twitch просит проверять хотя бы раз в час)
const RETRY_OFFLINE_MS = 60 * 1000;        // повтор, если Twitch был недоступен

/** Разрешения, которые просит программа, и зачем. */
const SCOPES = {
    chatRead: "chat:read",                         // читать чат
    chatEdit: "chat:edit",                         // подключение к чату от своего имени
    redemptionsRead: "channel:read:redemptions",   // покупки наград за баллы (EventSub)
    redemptionsManage: "channel:manage:redemptions", // создавать и включать/выключать свои награды
    followersRead: "moderator:read:followers"      // список фолловеров
};

function createTwitchAuth(ctx) {
    const events = new EventEmitter();

    let token = null;          // { accessToken, refreshToken, expiresIn, tokenType, username, userId, scopes }
    let state = "missing";     // missing | loaded | valid | unavailable | invalid
    let pendingLogin = null;   // { userCode, verificationUri, expiresIn } пока идёт вход
    let refreshing = null;     // идущее обновление (Promise)
    let validating = null;     // идущая проверка (Promise)
    let keepAliveTimer = null;

    /* ---------- файл токена ---------- */

    function save(next) {
        try {
            if (!next?.accessToken) throw new Error("Некорректные данные Twitch-сессии");
            const json = JSON.stringify(next);
            // Без safeStorage (редкие системы) храним как есть.
            const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, "utf8");
            fs.writeFileSync(TOKEN_FILE, data, { mode: 0o600 });
            token = next;
            if (state !== "valid") state = "loaded";
            return true;
        } catch (error) {
            console.error("Ошибка сохранения Twitch-сессии:", error?.message || error);
            return false;
        }
    }

    function load() {
        try {
            if (!fs.existsSync(TOKEN_FILE)) {
                token = null;
                state = "missing";
                return;
            }
            const data = fs.readFileSync(TOKEN_FILE);
            const text = data.toString("utf8").trim();
            // Старые версии писали токен открытым текстом — перешифруем.
            const plain = text.startsWith("{");
            const json = plain || !safeStorage.isEncryptionAvailable() ? text : safeStorage.decryptString(data);
            const parsed = JSON.parse(json);
            if (!parsed?.accessToken) throw new Error("Файл Twitch-сессии не содержит accessToken");
            token = parsed;
            state = "loaded";
            if (plain && safeStorage.isEncryptionAvailable()) save(parsed);
        } catch (error) {
            console.error("Не удалось восстановить Twitch-сессию:", error?.message || error);
            token = null;
            state = "invalid";
            // Повреждённый файл откладываем для диагностики, чтобы не читать его снова.
            try {
                if (fs.existsSync(TOKEN_FILE)) fs.renameSync(TOKEN_FILE, `${TOKEN_FILE}.corrupt-${Date.now()}`);
            } catch {}
        }
    }

    function remove() {
        try {
            if (fs.existsSync(TOKEN_FILE)) fs.unlinkSync(TOKEN_FILE);
        } catch (error) {
            console.error("Ошибка удаления Twitch-сессии:", error?.message || error);
        }
        token = null;
        state = "missing";
    }

    /* ---------- проверка и обновление ---------- */

    async function postToken(params) {
        const response = await fetch("https://id.twitch.tv/oauth2/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ client_id: CLIENT_ID, ...params })
        });
        return { response, data: await response.json().catch(() => ({})) };
    }

    const expiresAtFrom = (seconds) => (Number(seconds) > 0 ? Date.now() + Number(seconds) * 1000 : null);

    /** Обновить токен. Одновременные вызовы получают результат одного запроса. */
    function refresh() {
        if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null; });
        return refreshing;
    }

    async function doRefresh() {
        const used = token?.refreshToken;
        if (!used) return false;
        try {
            const { response, data } = await postToken({ grant_type: "refresh_token", refresh_token: used });
            if (!response.ok || !data.access_token) {
                console.error("Не удалось обновить Twitch token:", data?.message || response.status);
                // Пока шёл запрос, мог появиться новый вход — его не трогаем.
                if (token?.refreshToken !== used) return Boolean(token?.accessToken);
                state = response.status === 400 || response.status === 401 ? "invalid" : "unavailable";
                return false;
            }
            save({
                ...token,
                accessToken: data.access_token,
                refreshToken: data.refresh_token || token.refreshToken,
                expiresIn: Number(data.expires_in) || token.expiresIn || null,
                expiresAt: expiresAtFrom(data.expires_in),
                tokenType: data.token_type || token.tokenType || "bearer"
            });
            state = "loaded";
            return true;
        } catch (error) {
            console.error("Ошибка обновления Twitch token:", error?.message || error);
            state = "unavailable";
            return false;
        }
    }

    /**
     * Проверяет токен у Twitch (при необходимости обновляет) и запоминает
     * логин, id и разрешения. Одновременные вызовы ждут одну проверку.
     */
    function validate() {
        if (!validating) validating = doValidate().finally(() => { validating = null; });
        return validating;
    }

    async function doValidate({ skipRefresh = false } = {}) {
        if (!token?.accessToken) {
            state = "missing";
            return false;
        }
        let response;
        let data;
        try {
            response = await fetch("https://id.twitch.tv/oauth2/validate", {
                headers: { Authorization: `OAuth ${token.accessToken}` }
            });
            data = await response.json().catch(() => ({}));
        } catch (error) {
            console.error("Ошибка проверки Twitch:", error?.message || error);
            state = "unavailable";
            if (!skipRefresh && (await refresh())) return doValidate({ skipRefresh: true });
            return false;
        }

        if (!response.ok) {
            if (!skipRefresh && (await refresh())) return doValidate({ skipRefresh: true });
            state = response.status === 400 || response.status === 401 ? "invalid" : "unavailable";
            return false;
        }

        save({
            ...token,
            username: data.login || token.username,
            userId: data.user_id || token.userId,
            expiresIn: data.expires_in ? Number(data.expires_in) : token.expiresIn,
            expiresAt: data.expires_in ? expiresAtFrom(data.expires_in) : token.expiresAt || null,
            scopes: Array.isArray(data.scopes) ? data.scopes : token.scopes
        });
        state = "valid";
        return true;
    }

    /**
     * Токен для запросов: { accessToken, userId, scopes } или null.
     * forceValidate — после ответа 401 заново проверить и обновить токен.
     */
    async function getAuth({ forceValidate = false } = {}) {
        if (!token?.accessToken) return null;
        if (forceValidate || state !== "valid" || !token.userId || !Array.isArray(token.scopes)) {
            await validate();
        } else if (token.expiresAt && token.expiresAt - Date.now() < REFRESH_AHEAD_MS) {
            await refresh();
        }
        return token?.accessToken
            ? { accessToken: token.accessToken, userId: token.userId, scopes: token.scopes }
            : null;
    }

    const helix = createHelix({ clientId: CLIENT_ID, getAuth });

    /**
     * Фоновая забота о входе, пока программа открыта: обновить токен заранее,
     * повторить проверку после сбоя сети. Вернувшийся вход — событие "login",
     * чтобы чат и награды подключились сами.
     */
    async function keepAlive() {
        clearTimeout(keepAliveTimer);
        if (token?.accessToken) {
            const before = state;
            if (token.expiresAt && token.expiresAt - Date.now() < REFRESH_AHEAD_MS) await refresh();
            const ok = await validate();
            if (ok && before === "unavailable") {
                ctx.windows.send("twitch-session-restored");
                events.emit("login");
            }
        }
        const delay = state === "unavailable" ? RETRY_OFFLINE_MS : CHECK_EVERY_MS;
        keepAliveTimer = setTimeout(keepAlive, delay);
        keepAliveTimer.unref?.();
    }

    function startKeepAlive() {
        clearTimeout(keepAliveTimer);
        keepAliveTimer = setTimeout(keepAlive, RETRY_OFFLINE_MS);
        keepAliveTimer.unref?.();
    }

    function hasScope(scope) {
        return Array.isArray(token?.scopes) && token.scopes.includes(scope);
    }

    /* ---------- вход (Device Code Flow) ---------- */

    function announceLogin() {
        ctx.windows.send("twitch-login-started", pendingLogin);
        shell.openExternal(pendingLogin.verificationUri).catch((error) => {
            console.error("Не удалось открыть страницу Twitch:", error);
        });
    }

    async function login() {
        // Вход уже идёт — показываем тот же код, а не начинаем второй.
        if (pendingLogin) {
            announceLogin();
            return;
        }
        try {
            const response = await fetch("https://id.twitch.tv/oauth2/device", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ client_id: CLIENT_ID, scopes: Object.values(SCOPES).join(" ") })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Ошибка авторизации Twitch");

            pendingLogin = {
                userCode: data.user_code,
                verificationUri: data.verification_uri,
                expiresIn: data.expires_in
            };
            announceLogin();
            await waitForToken(data.device_code, data.interval || 5);
        } catch (error) {
            console.error("Twitch login error:", error);
            ctx.windows.send("twitch-login-error", error.message);
        } finally {
            pendingLogin = null;
        }
    }

    async function waitForToken(deviceCode, interval) {
        const started = Date.now();
        while (Date.now() - started < LOGIN_TIMEOUT_MS) {
            await new Promise((resolve) => setTimeout(resolve, interval * 1000));
            const { data } = await postToken({
                device_code: deviceCode,
                grant_type: "urn:ietf:params:oauth:grant-type:device_code"
            });

            if (data.access_token) {
                // Сохраняем сразу: сбой проверки не должен потерять новый вход.
                save({
                    accessToken: data.access_token,
                    refreshToken: data.refresh_token,
                    expiresIn: Number(data.expires_in) || null,
                    expiresAt: expiresAtFrom(data.expires_in),
                    tokenType: data.token_type || "bearer"
                });
                await validate();
                events.emit("login");
                ctx.windows.send("twitch-login-success");
                return;
            }
            if (data.message === "authorization_pending") continue;
            if (data.message === "slow_down") {
                interval += 5;
                continue;
            }
            throw new Error(data.message || "Авторизация Twitch не удалась");
        }
        throw new Error("Время авторизации Twitch истекло");
    }

    async function logout() {
        // Сначала то, чему ещё нужен токен (например, выключить награды).
        const waits = events.listeners("before-logout").map((fn) => Promise.resolve().then(fn).catch(() => {}));
        await Promise.all(waits);
        remove();
        events.emit("logout");
        ctx.windows.send("twitch-logged-out");
    }

    /* ---------- IPC ---------- */

    function status() {
        return {
            connected: state === "valid",
            sessionPresent: Boolean(token?.accessToken),
            sessionState: state,
            username: token?.username || null,
            userId: token?.userId || null,
            loginPending: Boolean(pendingLogin),
            // Каких разрешений не хватает (если войти давно, до новых функций).
            missingScopes: token?.scopes ? Object.values(SCOPES).filter((s) => !hasScope(s)) : []
        };
    }

    ipcMain.on("twitch-login", () => { login(); });
    ipcMain.on("twitch-logout", () => { logout(); });
    ipcMain.handle("twitch-session-status", async () => {
        await validate();
        return status();
    });

    return {
        CLIENT_ID,
        SCOPES,
        on: (name, listener) => events.on(name, listener),
        load,
        validate,
        startKeepAlive,
        getAuth,
        helix,
        hasScope,
        status,
        login,
        logout,
        get token() { return token; },
        get loggedIn() { return Boolean(token?.accessToken); },
        get username() { return token?.username || ""; },
        get userId() { return token?.userId || ""; }
    };
}

module.exports = { createTwitchAuth };
