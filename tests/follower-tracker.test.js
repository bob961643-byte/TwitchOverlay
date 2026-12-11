// Tests FollowerTracker against a fake Helix API: baseline, follow/unfollow diff,
// deleted accounts, pagination, incomplete list guard, missing scope, account switch, persistence.
const { FollowerTracker, FOLLOWERS_SCOPE } = require("../src/services/follower-tracker");
const assert = require("assert");

let channel = new Map(); // id -> followed_at
let deleted = new Set();
let truncate = 0; // drop N followers from response to simulate an incomplete list
let fail = false;
let calls = 0;
const mk = (id) => ({ user_id: id, user_login: `user${id}`, user_name: `User${id}`, followed_at: channel.get(id) });

async function helix(method, query) {
    calls++;
    if (fail) { const e = new Error("boom"); e.status = 500; throw e; }
    const u = new URL("https://x" + query);
    if (u.pathname === "/users") return { data: u.searchParams.getAll("id").filter((id) => !deleted.has(id)).map((id) => ({ id })) };
    const all = [...channel.keys()].slice(truncate);
    const after = Number(u.searchParams.get("after") || 0);
    const first = Number(u.searchParams.get("first"));
    const page = all.slice(after, after + first).map(mk);
    return { total: channel.size, data: page, pagination: after + first < all.length ? { cursor: String(after + first) } : {} };
}

let saved = null;
let scopes = [FOLLOWERS_SCOPE];
let userId = "42";
let clock = Date.parse("2026-11-29T12:00:00Z");
const got = [];
const make = () => new FollowerTracker({
    helix,
    getAuth: async () => ({ userId, scopes }),
    load: () => saved && JSON.parse(JSON.stringify(saved)),
    save: (d) => { saved = d; },
    onEvents: (e) => got.push(...e),
    now: () => clock
});

(async () => {
    for (let i = 1; i <= 250; i++) channel.set(String(i), "2026-01-01T00:00:00Z");
    let t = make();
    let r = await t.check();
    assert(r.success && r.events.length === 0, "первая проверка без событий");
    assert.strictEqual(t.total, 250, "пагинация: все 250");
    console.log("базовый список: 250 фолловеров, событий нет, запросов:", calls);

    clock += 120000;
    channel.delete("5"); channel.delete("77"); deleted.add("77");
    channel.set("900", "2026-11-29T12:01:00Z");
    r = await t.check();
    const kinds = r.events.map((e) => `${e.type}:${e.login}${e.gone ? "(удалён)" : ""}`).sort();
    console.log("изменения:", kinds.join(", "));
    assert.deepStrictEqual(kinds, ["follow:user900", "unfollow:user5", "unfollow:user77(удалён)"]);

    clock += 120000;
    truncate = 50;
    r = await t.check();
    assert(!r.success && t.followers.size === 249, "неполный список не сравнивается");
    console.log("неполный список:", t.message);
    truncate = 0;

    fail = true;
    r = await t.check();
    assert(!r.success && t.followers.size === 249, "ошибка сети ничего не меняет");
    fail = false;
    console.log("ошибка Twitch:", t.message);

    // Перезапуск программы: отписка, пока программа была закрыта.
    channel.delete("10");
    t = make();
    assert.strictEqual(t.events.length, 3, "история сохранилась");
    r = await t.check();
    assert.deepStrictEqual(r.events.map((e) => e.login), ["user10"]);
    console.log("после перезапуска найдена отписка:", r.events[0].login);

    scopes = ["chat:read"];
    r = await t.check();
    assert.strictEqual(t.state, "no-scope");
    console.log("без разрешения:", t.message);
    scopes = [FOLLOWERS_SCOPE];

    userId = "99";
    r = await t.check();
    assert(r.success && r.events.length === 0, "другой аккаунт — новый базовый список");
    console.log("другой аккаунт: новый базовый список, ложных отписок нет");

    // Конкурентные вызовы — одна проверка.
    calls = 0;
    await Promise.all([t.check(), t.check(), t.check()]);
    console.log("три одновременных «Проверить» → запросов:", calls);
    assert.strictEqual(calls, 3); // 249 фолловеров = 3 страницы, одна проверка

    // Запуск программы: одна проверка, при ошибке сети — повтор.
    fail = true; calls = 0;
    t.start({ firstDelayMs: 10, retryMs: 30, retries: 2 });
    await new Promise((res) => setTimeout(res, 25));
    assert.strictEqual(t.state, 'error', 'первая попытка при запуске упала');
    fail = false;
    await new Promise((res) => setTimeout(res, 80));
    assert.strictEqual(t.state, 'ok', 'повтор после ошибки прошёл');
    const after = calls;
    await new Promise((res) => setTimeout(res, 100));
    assert.strictEqual(calls, after, 'после успешной проверки больше не проверяет');
    console.log('запуск: ошибка → повтор → успех, дальше проверок нет');
    t.setSettings({ enabled: false });
    assert.strictEqual(t.getStatus().state, "disabled");
    t.stop();
    console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ, уведомлений отправлено:", got.length);
})().catch((e) => { console.error("FAIL:", e.message); process.exit(1); });
