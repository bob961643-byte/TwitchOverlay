// Банворды: словарь, обходы фильтра и проверка заказов музыки (название, текст песни).
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..", "src", "services");
const { DEFAULT_BANWORDS, compile, findBanword } = require(path.join(root, "banwords.js"));
const { MusicRequests } = require(path.join(root, "music-requests.js"));

const rules = compile(DEFAULT_BANWORDS);
const hit = (text) => findBanword(text, rules);

/* ---------- словарь ---------- */
for (const text of ["Пиииидоры", "п1д0р", "n1gga please", "NIGGAZ", "My Niga", "Жиды", "faggots", "retarded", "xохол"]) {
    assert(hit(text), `должно ловиться: ${text}`);
}
for (const text of ["Хохлома", "жидкий мёд", "хачапури", "Nigel Kennedy", "книга", "Фагот", "Группа крови", ""]) {
    assert.strictEqual(hit(text), "", `не должно ловиться: ${text}`);
}
const custom = compile("# свой список\nкринж\n=бан\n-кринжово");
assert.strictEqual(findBanword("Это кринжатина", custom), "кринжатина");
assert.strictEqual(findBanword("кринжово, но ладно", custom), "");
assert.strictEqual(findBanword("бан", custom), "бан");
assert.strictEqual(findBanword("бананы", custom), "");
console.log("словарь и обходы: OK");

/* ---------- заказы ---------- */
const TRACKS = {
    "чистый": { trackId: "1", artist: "Кино", title: "Группа крови", lyrics: "Тёплое место, но улицы ждут" },
    "грязный текст": { trackId: "2", artist: "Рэпер", title: "Хит", lyrics: "строка\nи тут пидоры вдруг\nконец" },
    "грязное название": { trackId: "3", artist: "Ниггер бэнд", title: "Песня", lyrics: "" },
    "без текста": { trackId: "4", artist: "Оркестр", title: "Вальс", hasLyrics: false },
    "сбой": { trackId: "5", artist: "А", title: "Б", fail: true }
};
let lyricsCalls = 0;
const yandex = {
    connected: true,
    async resolve(text) {
        const t = TRACKS[text];
        if (!t) throw new Error("Ничего не нашлось");
        return { source: "yandex", trackId: t.trackId, artist: t.artist, title: t.title, duration: 100, cover: "", hasLyrics: t.hasLyrics };
    },
    async lyrics(id) {
        lyricsCalls++;
        const t = Object.values(TRACKS).find((x) => x.trackId === id);
        if (t.fail) throw new Error("Яндекс не ответил");
        return t.lyrics;
    },
    async streamUrl() { return "https://s.yandex.net/x.mp3"; }
};
const refunds = [];
const m = new MusicRequests({
    yandex,
    youtubeInfo: async () => ({ title: "Ролик без банвордов", artist: "Канал" }),
    closeRedemption: async (item, status) => { refunds.push(`${item.user}:${status}`); },
    load: () => null,
    save: () => {}
});
m.setSettings({ enabled: true, rewardId: "R", perUserLimit: 0 });
let n = 0;
const order = (input) => m.handleRedemption({ id: `r${++n}`, rewardId: "R", userName: `u${n}`, userLogin: `u${n}`, input });

(async () => {
    assert.strictEqual(m.settings.banwords.enabled, true, "включено по умолчанию");
    let r = await order("чистый");
    assert(r.ok, "чистый трек принят");
    r = await order("грязный текст");
    assert(!r.ok && /тексте песни: «пидоры»/.test(r.reason), r.reason);
    r = await order("грязное название");
    assert(!r.ok && /в названии: «Ниггер»/.test(r.reason), r.reason);
    assert.deepStrictEqual(refunds, ["u2:CANCELED", "u3:CANCELED"], "баллы возвращены");

    r = await order("без текста");
    assert(r.ok && m.log[0].text.includes("текст не проверен"), "без текста — принят с пометкой");
    const callsBefore = lyricsCalls;
    r = await order("сбой");
    assert(r.ok && m.log[0].text.includes("текст не проверен"), "сбой Яндекса не ломает заказ");
    assert.strictEqual(lyricsCalls, callsBefore + 1);
    r = await order("https://youtu.be/dQw4w9WgXcQ");
    assert(r.ok && m.log[0].text.includes("текст не проверен"), "YouTube — только название");
    console.log("заказы: чистый принят, банворд в тексте и в названии — отклонены с возвратом");

    m.setSettings({ banwords: { rejectUnknown: true } });
    r = await order("https://youtu.be/aaaaaaaaaaa");
    assert(!r.ok && /не удалось проверить/.test(r.reason), "строгий режим: YouTube отклонён");
    m.setSettings({ banwords: { rejectUnknown: false, checkLyrics: false } });
    m.queue = m.queue.filter((i) => i.trackId !== "2");
    r = await order("грязный текст");
    assert(r.ok, "без проверки текста трек проходит");
    m.setSettings({ banwords: { list: "=хит" } });
    m.queue = [];
    r = await order("грязный текст");
    assert(!r.ok && /«Хит»/.test(r.reason), "свой список применяется сразу");
    m.setSettings({ banwords: { enabled: false } });
    r = await order("грязное название");
    assert(r.ok, "выключено — всё проходит");
    r = await m.addOwn("грязный текст");
    assert(r.ok, "свой трек стримера не проверяется");
    console.log("строгий режим, свой список, выключение: OK");
    console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
})().catch((e) => { console.error("FAIL:", e.message); process.exit(1); });
