// Вход в Twitch: истёкший токен при запуске, одновременные запросы, одноразовые ключи обновления.
// Electron и сеть Twitch подменены; ключ обновления, как у настоящего Twitch, работает один раз.
const Module = require("module");
const path = require("path");
const fs = require("fs");
const os = require("os");
const assert = require("assert");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twitch-auth-test-"));
const ipc = { on() {}, handle() {} };
const electron = {
    app: { getPath: () => dir },
    ipcMain: ipc,
    shell: { openExternal: async () => {} },
    safeStorage: { isEncryptionAvailable: () => false }
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
    return request === "electron" ? electron : realLoad.call(this, request, ...rest);
};

/* ---------- поддельный Twitch ---------- */
const twitch = {
    access: new Set(),        // действующие токены
    refresh: new Set(["R1"]), // действующие ключи обновления (одноразовые)
    seq: 1,
    refreshCalls: 0,
    reusedRefresh: 0,
    down: false
};
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
global.fetch = async (url, opts = {}) => {
    if (twitch.down) throw new Error("ENOTFOUND");
    if (url.endsWith("/oauth2/validate")) {
        const tok = String(opts.headers.Authorization).replace("OAuth ", "");
        await new Promise((r) => setTimeout(r, 5));
        return twitch.access.has(tok)
            ? json(200, { login: "streamer", user_id: "42", scopes: ["chat:read"], expires_in: 14000 })
            : json(401, { message: "invalid access token" });
    }
    if (url.endsWith("/oauth2/token")) {
        const body = new URLSearchParams(opts.body);
        twitch.refreshCalls++;
        await new Promise((r) => setTimeout(r, 20));
        const used = body.get("refresh_token");
        if (!twitch.refresh.has(used)) {
            twitch.reusedRefresh++;
            return json(400, { message: "Invalid refresh token" });
        }
        twitch.refresh.delete(used);
        const n = ++twitch.seq;
        twitch.access.add(`A${n}`);
        twitch.refresh.add(`R${n}`);
        return json(200, { access_token: `A${n}`, refresh_token: `R${n}`, expires_in: 14400, token_type: "bearer" });
    }
    if (url.startsWith("https://api.twitch.tv/helix")) {
        const tok = String(opts.headers.Authorization).replace("Bearer ", "");
        return twitch.access.has(tok) ? json(200, { data: [{ id: "1" }] }) : json(401, {});
    }
    throw new Error("unexpected " + url);
};

const sent = [];
const { createTwitchAuth } = require("../src/main/twitch-auth");
const auth = createTwitchAuth({ windows: { send: (ch) => sent.push(ch) } });
const tokenFile = path.join(dir, "twitch-token.dat");

(async () => {
    // Программа была закрыта ночь: токен A1 истёк, ключ R1 ещё действует.
    fs.writeFileSync(tokenFile, JSON.stringify({ accessToken: "A1", refreshToken: "R1", username: "streamer", userId: "42", scopes: ["chat:read"] }));
    auth.load();

    // Запуск: проверка входа, чат, награды, фолловеры — всё одновременно.
    const results = await Promise.all([
        auth.validate(),
        auth.getAuth(),
        auth.getAuth(),
        auth.helix("GET", "/users"),
        auth.helix("GET", "/channel_points/custom_rewards"),
        auth.validate()
    ]);
    assert.strictEqual(twitch.refreshCalls, 1, `обновление должно быть одно, было ${twitch.refreshCalls}`);
    assert.strictEqual(twitch.reusedRefresh, 0, "старый ключ обновления не должен уходить повторно");
    assert.strictEqual(auth.status().connected, true, "вход не слетел");
    assert(results.slice(1, 3).every((a) => a.accessToken === "A2"), "все получили новый токен");
    const saved = JSON.parse(fs.readFileSync(tokenFile, "utf8"));
    assert.strictEqual(saved.refreshToken, "R2", "новый ключ обновления сохранён в файл");
    assert(saved.expiresAt > Date.now(), "запомнено, когда токен истечёт");
    console.log("запуск с истёкшим токеном: одно обновление на 6 одновременных запросов, вход сохранён");

    // Токен скоро истечёт — обновляется заранее, до ошибки.
    const s = JSON.parse(fs.readFileSync(tokenFile, "utf8"));
    s.expiresAt = Date.now() + 60 * 1000;
    fs.writeFileSync(tokenFile, JSON.stringify(s));
    auth.load();
    await auth.validate(); // state valid; validate продлевает expiresAt по ответу Twitch — снова ставим «скоро»
    auth.token.expiresAt = Date.now() + 60 * 1000;
    const calls = twitch.refreshCalls;
    const fresh = await auth.getAuth();
    assert.strictEqual(twitch.refreshCalls, calls + 1, "обновление заранее");
    assert.strictEqual(fresh.accessToken, "A3");
    console.log("токен обновляется заранее, за 10 минут до конца");

    // Сеть пропала при проверке — вход не теряется, файл цел.
    twitch.down = true;
    twitch.access.clear(); // за время без сети токен истёк
    assert.strictEqual(await auth.validate(), false);
    assert.strictEqual(auth.status().sessionState, "unavailable");
    assert(fs.existsSync(tokenFile), "файл входа не удалён");
    twitch.down = false;
    assert.strictEqual(await auth.validate(), true, "после возврата сети вход восстановлен");
    console.log("сбой сети: вход не потерян, восстановился сам");

    // Ключ обновления отозван (например, сменили пароль) — тогда и только тогда нужен вход.
    twitch.access.clear();
    twitch.refresh.clear();
    assert.strictEqual(await auth.validate(), false);
    assert.strictEqual(auth.status().sessionState, "invalid");
    console.log("отозванный вход: программа просит войти заново");

    fs.rmSync(dir, { recursive: true, force: true });
    console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
    process.exit(0);
})().catch((e) => { console.error("FAIL:", e.message); process.exit(1); });
