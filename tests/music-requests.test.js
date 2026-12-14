// Logic test for music-requests.js with a fake Yandex client, fake YouTube info and a fake player.
const path = require("path");
const root = path.join(__dirname, "..", "src", "services");
const { MusicRequests, youtubeId, soundcloudUrl } = require(path.join(root, "music-requests.js"));
const { YandexMusic, yandexTrackId, manifestUrl } = require(path.join(root, "yandex-music.js"));
const assert = require("assert");

const tick = () => new Promise((r) => setImmediate(r));
const closed = [];
const commands = [];
let saved = null;

const yandex = {
    connected: true,
    login: "streamer",
    async resolve(text) {
        const id = yandexTrackId(text) || { "кино группа крови": "100", "длинная песня": "200", "моргенштерн трек": "300" }[text.toLowerCase()];
        if (!id) throw new Error("Ничего не нашлось в Яндекс Музыке");
        const data = { "100": ["Кино", "Группа крови", 280], "200": ["X", "Длинная", 900], "300": ["Моргенштерн", "Трек", 150], "555": ["Y", "По ссылке", 200] }[id];
        return { source: "yandex", trackId: id, artist: data[0], title: data[1], duration: data[2], cover: "" };
    },
    async streamUrl(id) {
        if (id === "555") throw new Error("нет подписки");
        return `https://s.yandex.net/get-mp3/${id}.mp3`;
    }
};

const m = new MusicRequests({
    yandex,
    youtubeInfo: async (id) => (id === "dQw4w9WgXcQ" ? { title: "Never Gonna", artist: "Rick" } : null),
    closeRedemption: async (item, status) => { closed.push(`${item.user}:${status}`); },
    load: () => null,
    save: (d) => { saved = d; }
});
m.on("command", (c) => commands.push(c));
m.setSettings({ enabled: true, rewardId: "R", perUserLimit: 2, maxDurationSec: 360 });

const redeem = (user, input, id) => m.handleRedemption({ id: id || `red-${user}-${input}`, rewardId: "R", userName: user, userLogin: user.toLowerCase(), input });

(async () => {
    assert.strictEqual(youtubeId("https://youtu.be/dQw4w9WgXcQ?t=3"), "dQw4w9WgXcQ");
    assert.strictEqual(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x"), "dQw4w9WgXcQ");
    assert.strictEqual(youtubeId("https://music.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.strictEqual(youtubeId("https://evil.com/watch?v=dQw4w9WgXcQ"), "");
    assert.strictEqual(yandexTrackId("https://music.yandex.ru/album/1/track/555?utm=1"), "555");
    console.log("разбор ссылок: OK");

    assert.strictEqual(await m.handleRedemption({ rewardId: "OTHER" }), null);

    let r = await redeem("Anna", "Кино группа крови");
    assert(r.ok);
    r = await redeem("Anna", "https://youtu.be/dQw4w9WgXcQ");
    assert(r.ok, "YouTube принят");
    r = await redeem("Anna", "моргенштерн трек");
    assert(!r.ok && /Не больше 2/.test(r.reason), "лимит на зрителя");
    r = await redeem("Bob", "длинная песня");
    assert(!r.ok && /длиннее 6:00/.test(r.reason));
    r = await redeem("Bob", "https://evil.com/x");
    assert(!r.ok);
    r = await redeem("Bob", "кино группа крови");
    assert(!r.ok && /уже в очереди/.test(r.reason));
    r = await redeem("Bob", "https://youtu.be/AAAAAAAAAAA");
    assert(!r.ok && /не найден/.test(r.reason));
    console.log("отказы:", m.log.filter((l) => !l.accepted).map((l) => l.text).join(" | "));
    assert.deepStrictEqual(closed, ["Anna:CANCELED", "Bob:CANCELED", "Bob:CANCELED", "Bob:CANCELED", "Bob:CANCELED"], "каждый отказ — возврат баллов");

    // Чёрный список по исполнителю
    m.setSettings({ bans: { users: ["troll"], tracks: ["моргенштерн"] } });
    r = await redeem("Carl", "моргенштерн трек");
    assert(!r.ok && /чёрном списке/.test(r.reason));
    r = await redeem("Troll", "https://music.yandex.ru/album/1/track/555");
    assert(!r.ok && /Зритель в чёрном списке/.test(r.reason));
    console.log("чёрный список: исполнитель и зритель отклонены");

    // Плеера нет — ничего не играет
    assert.strictEqual(m.current, null);
    m.setPlayerReady(true);
    await tick(); await tick();
    let load = commands.filter((c) => c.type === "load").pop();
    assert.strictEqual(load.kind, "audio");
    assert(load.src.endsWith("100.mp3"));
    closed.length = 0;
    await m.playerEvent("started", { id: load.id, duration: 280 });
    assert.deepStrictEqual(closed, ["Anna:FULFILLED"], "начал играть — покупка выполнена");
    console.log("играет:", m.current.title, "→ покупка закрыта как выполненная");

    // Обрыв плеера и переподключение — продолжаем с позиции
    await m.playerEvent("progress", { id: load.id, position: 42, duration: 280 });
    m.setPlayerReady(false);
    m.setPlayerReady(true);
    await tick();
    load = commands.filter((c) => c.type === "load").pop();
    assert.strictEqual(load.startAt, 42);
    console.log("плеер переподключился → продолжил с 0:42");

    await m.playerEvent("ended", { id: load.id });
    await tick(); await tick();
    load = commands.filter((c) => c.type === "load").pop();
    assert.strictEqual(load.kind, "youtube");
    assert.strictEqual(load.videoId, "dQw4w9WgXcQ");
    // YouTube длиннее лимита — узнаём при старте, возвращаем баллы
    closed.length = 0;
    await m.playerEvent("started", { id: load.id, duration: 1200 });
    assert.deepStrictEqual(closed, ["Anna:CANCELED"]);
    assert.strictEqual(m.current, null);
    console.log("длинный ролик YouTube: остановлен, баллы возвращены");

    // Трек без MP3 — пропуск и возврат
    r = await redeem("Dan", "https://music.yandex.ru/album/1/track/555");
    assert(r.ok);
    await tick(); await tick();
    assert.strictEqual(m.current, null, "без MP3 не играет");
    assert(closed.includes("Dan:CANCELED"));
    console.log("трек без MP3: пропущен, баллы возвращены");

    // Удаление с баном зрителя убирает все его заказы
    m.setPlaying(false);
    await redeem("Eve", "кино группа крови");
    await redeem("Eve", "https://youtu.be/dQw4w9WgXcQ");
    closed.length = 0;
    await m.remove(m.queue[0].id, { ban: "user" });
    assert.strictEqual(m.queue.length, 0);
    assert.deepStrictEqual(closed, ["Eve:CANCELED", "Eve:CANCELED"]);
    assert(m.bans.users.includes("eve"));
    console.log("бан зрителя: оба заказа убраны, баллы возвращены");

    // Свой трек стримера без лимитов и возвратов
    r = await m.addOwn("длинная песня");
    assert(r.ok && r.item.own);
    assert.strictEqual(saved.queue.length, 1);
    console.log("свой трек стримера: добавлен, длина не ограничена");

    // Подпись ссылки MP3 и вход Яндекса
    const url = manifestUrl("<download-info><host>s1.storage.yandex.net</host><path>/rmusic/abc</path><ts>0005f</ts><s>xyz</s></download-info>");
    assert(/^https:\/\/s1\.storage\.yandex\.net\/get-mp3\/[0-9a-f]{32}\/0005f\/rmusic\/abc$/.test(url));
    assert.throws(() => manifestUrl("<host>evil.com</host><path>/a</path><ts>1</ts><s>x</s>"));
    assert.strictEqual(YandexMusic.parseRedirect("https://music.yandex.ru/#access_token=T0K&state=S1", "S1"), "T0K");
    assert.throws(() => YandexMusic.parseRedirect("https://music.yandex.ru/#access_token=T0K&state=BAD", "S1"));
    assert.strictEqual(YandexMusic.parseRedirect("https://passport.yandex.ru/auth", "S1"), null);
    console.log("подпись MP3 и вход Яндекса: OK");

    // SoundCloud
    assert.strictEqual(soundcloudUrl("https://m.soundcloud.com/forss/flickermood?si=1"), "https://soundcloud.com/forss/flickermood");
    assert.strictEqual(soundcloudUrl("https://on.soundcloud.com/AbC12"), "https://on.soundcloud.com/AbC12");
    assert.strictEqual(soundcloudUrl("https://soundcloud.com/forss"), "");
    assert.strictEqual(soundcloudUrl("https://evil.com/forss/x"), "");
    const scClosed = [];
    const scCommands = [];
    const s = new MusicRequests({
        yandex: { connected: false },
        youtubeInfo: async () => null,
        soundcloudInfo: async (u) => u.endsWith("/flickermood") ? { trackId: "293", url: u, title: "Flickermood", artist: "Forss" }
            : u.includes("/sets/") ? { notTrack: true } : null,
        closeRedemption: async (item, status) => { scClosed.push(`${item.user}:${status}`); },
        load: () => null,
        save: () => {}
    });
    s.on("command", (c) => scCommands.push(c));
    s.setSettings({ enabled: true, rewardId: "R" });
    const scRedeem = (user, input) => s.handleRedemption({ id: `sc-${user}-${input}`, rewardId: "R", userName: user, userLogin: user.toLowerCase(), input });
    r = await scRedeem("Ann", "https://soundcloud.com/forss/flickermood");
    assert(r.ok && r.item.key === "sc:293" && r.item.source === "soundcloud");
    r = await scRedeem("Bob", "https://m.soundcloud.com/forss/flickermood");
    assert(!r.ok && /уже в очереди/.test(r.reason));
    r = await scRedeem("Bob", "https://soundcloud.com/forss/sets/soulhack");
    assert(!r.ok && /не на плейлист/.test(r.reason));
    r = await scRedeem("Bob", "https://soundcloud.com/forss/zzz");
    assert(!r.ok && /не найден/.test(r.reason));
    r = await scRedeem("Bob", "просто название");
    assert(!r.ok && /пришлите ссылку YouTube или SoundCloud/.test(r.reason), r.reason);
    s.setPlayerReady(true);
    await tick(); await tick();
    const scLoad = scCommands.filter((c) => c.type === "load").pop();
    assert.strictEqual(scLoad.kind, "soundcloud");
    assert.strictEqual(scLoad.scTrackId, "293");
    await s.playerEvent("started", { id: scLoad.id, duration: 200 });
    assert(scClosed.includes("Ann:FULFILLED"));
    s.setSettings({ bans: { users: [], tracks: ["https://soundcloud.com/forss/flickermood"] } });
    s.skip();
    r = await scRedeem("Cat", "https://soundcloud.com/forss/flickermood");
    assert(!r.ok && /чёрном списке/.test(r.reason), "бан по ссылке SoundCloud");
    s.setSettings({ soundcloud: false });
    r = await scRedeem("Dan", "https://soundcloud.com/forss/flickermood");
    assert(!r.ok && /SoundCloud выключены/.test(r.reason));
    console.log("SoundCloud: ссылки, плеер, плейлисты, бан, выключатель — OK");
    console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
})().catch((e) => { console.error("FAIL:", e.stack || e.message); process.exit(1); });
