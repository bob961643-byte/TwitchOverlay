/* =========================
   ЧАТ TWITCH
   Подключение к чату канала (tmi.js), сборка сообщения для показа:
   значки, эмодзи Twitch/BTTV/7TV, GIF, цвет ника. Готовое сообщение
   уходит в окно настроек, оверлей и источник OBS (ctx.broadcast).
========================= */

const { ipcMain } = require("electron");
const tmi = require("tmi.js");
const { dataPath, readJson, saveJson } = require("./storage");

const COLORS_FILE = dataPath("twitch-user-colors.json");

// Цвет ника, если Twitch его не прислал: стабильный по пользователю.
const FALLBACK_COLORS = [
    "#FF6B6B", "#FFA94D", "#FFD43B", "#69DB7C", "#38D9A9",
    "#4DABF7", "#748FFC", "#9775FA", "#DA77F2", "#F783AC",
    "#FF8787", "#20C997", "#15AABF", "#5C7CFA", "#BE4BDB"
];

function cleanChannelName(value) {
    return String(value || "").replace(/^#/, "").trim().toLowerCase();
}

/* ---------- цвет ника ---------- */

function normalizeTwitchColor(value) {
    const raw = String(value || "").trim();
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
    const rgb = raw.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i);
    if (!rgb) return null;
    const [r, g, b] = rgb.slice(1, 4).map(Number);
    const alpha = rgb[4] === undefined ? null : Number(rgb[4]);
    if (![r, g, b].every((n) => n >= 0 && n <= 255)) return null;
    if (alpha === null || alpha === 1) {
        return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
    }
    return alpha >= 0 && alpha <= 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : null;
}

function stableColor(key) {
    const text = String(key || "unknown").trim().toLowerCase();
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
}

/* ---------- GIF из тега gifs: "start-end|id|url,..." ---------- */

function parseTwitchGifs(value) {
    const result = [];
    for (const item of String(value || "").trim().split(",")) {
        const parts = item.split("|");
        if (parts.length < 3) continue;
        const [start, end] = String(parts[0]).split("-").map(Number);
        const id = String(parts[1] || "").trim();
        // Twitch требует использовать адрес из тега без изменений.
        const url = parts.slice(2).join("|").trim();
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) continue;
        if (!id || !/^https?:\/\//i.test(url)) continue;
        result.push({ start, end, id, url, kind: "twitch-gif", animated: true });
    }
    return result;
}

/* ---------- адрес картинки эмодзи 7TV ---------- */

function pickEmoteUrl(host, animated = true) {
    if (!host) return null;
    const base = String(host.url || host || "").replace(/^https?:/, "");
    if (!base) return null;
    const files = Array.isArray(host.files) ? host.files : [];
    const name = (file) => String(file?.name || "");
    const size = (file) => (/3x/i.test(name(file)) ? 3 : /2x/i.test(name(file)) ? 2 : 1);
    const best = (list) => list.sort((a, b) => size(b) - size(a))[0];

    if (animated) {
        const gif = best(files.filter((f) => /gif/i.test(String(f?.format || "")) || /\.gif$/i.test(name(f))));
        if (gif?.name) return `https:${base}/${gif.name}`;
        const moving = best(files.filter((f) => /webp|avif/i.test(String(f?.format || "")) && /2x|3x/i.test(name(f))));
        if (moving?.name) return `https:${base}/${moving.name}`;
    }
    const fallback = best(files.filter((f) => /2x|3x/i.test(name(f)))) || files[0];
    return fallback?.name ? `https:${base}/${fallback.name}` : `https:${base}/2x.webp`;
}

function createTwitchChat(ctx) {
    const { auth } = ctx;

    let client = null;
    let connectedChannel = null;

    let badges = { channel: null, images: {} };           // "set:version" -> url
    let emotes = { channel: null, bttv: {}, sevenTv: {} }; // код -> описание

    let userColors = readJson(COLORS_FILE) || {};
    const colorCache = new Map();   // userId -> цвет или null
    const colorPending = new Map(); // userId -> Promise

    /* ---------- цвета ников ---------- */

    function rememberColor(userId, username, color) {
        const normalized = normalizeTwitchColor(color);
        const id = String(userId || "").trim();
        const name = String(username || "").trim().toLowerCase();
        if (!normalized || (!id && !name)) return;
        if (id) {
            userColors[`id:${id}`] = normalized;
            colorCache.set(id, normalized);
        }
        if (name) userColors[`name:${name}`] = normalized;
        saveJson(COLORS_FILE, userColors, 2);
    }

    function savedColor(userId, username) {
        const id = String(userId || "").trim();
        const name = String(username || "").trim().toLowerCase();
        return normalizeTwitchColor((id && userColors[`id:${id}`]) || (name && userColors[`name:${name}`]) || null);
    }

    /** Цвет из сообщения, иначе сохранённый, иначе стабильный по имени. */
    function resolveColor(userId, username, incoming) {
        const direct = normalizeTwitchColor(incoming);
        if (direct) {
            rememberColor(userId, username, direct);
            return direct;
        }
        const saved = savedColor(userId, username);
        if (saved) return saved;
        const stable = stableColor(userId || username);
        if (userId || username) rememberColor(userId, username, stable);
        return stable;
    }

    /** Цвет через Twitch API — в фоне, для следующих сообщений этого зрителя. */
    function lookupColor(userId, username) {
        const id = String(userId || "").trim();
        if (!id || !auth.loggedIn || colorCache.has(id) || colorPending.has(id)) return;
        const promise = auth.helix("GET", `/chat/color?user_id=${encodeURIComponent(id)}`)
            .then((data) => {
                const color = normalizeTwitchColor(data?.data?.[0]?.color);
                colorCache.set(id, color);
                if (color) rememberColor(id, username, color);
            })
            .catch(() => colorCache.set(id, null))
            .finally(() => colorPending.delete(id));
        colorPending.set(id, promise);
    }

    /* ---------- значки ---------- */

    async function channelUserId(channel) {
        const data = await auth.helix("GET", `/users?login=${encodeURIComponent(channel)}`);
        return String(data?.data?.[0]?.id || "") || null;
    }

    function addBadges(target, data) {
        for (const set of data?.data || []) {
            for (const version of set.versions || []) {
                target[`${set.set_id}:${version.id}`] = version.image_url_2x || version.image_url_1x || null;
            }
        }
    }

    async function loadBadges(channel) {
        const clean = cleanChannelName(channel);
        if (clean && badges.channel === clean && Object.keys(badges.images).length) return badges.images;
        const images = {};
        try {
            addBadges(images, await auth.helix("GET", "/chat/badges/global"));
            const id = await channelUserId(clean);
            if (id) addBadges(images, await auth.helix("GET", `/chat/badges?broadcaster_id=${encodeURIComponent(id)}`));
        } catch (error) {
            console.error("Ошибка загрузки значков Twitch:", error?.message || error);
        }
        badges = { channel: clean, images };
        return images;
    }

    /* ---------- эмодзи BTTV и 7TV ---------- */

    async function getJson(url) {
        const response = await fetch(url);
        return response.ok ? response.json() : null;
    }

    function bttvEmote(e) {
        const url = `https://cdn.betterttv.net/emote/${e.id}/3x`;
        return { name: e.code, url, staticUrl: url, animatedUrl: url, provider: "bttv", animated: Boolean(e.animated || e.imageType === "gif") };
    }

    function sevenTvEmote(e) {
        const id = e?.data?.id;
        const fallback = id ? `https://cdn.7tv.app/emote/${id}/2x.webp` : null;
        const url = pickEmoteUrl(e?.data?.host, true) || fallback;
        if (!e?.name || !url) return null;
        return { name: e.name, url, staticUrl: pickEmoteUrl(e?.data?.host, false) || fallback || url, animatedUrl: url, provider: "7tv" };
    }

    async function loadThirdPartyEmotes(channel) {
        const clean = cleanChannelName(channel);
        if (!clean || !auth.loggedIn) return;
        if (emotes.channel === clean && (Object.keys(emotes.bttv).length || Object.keys(emotes.sevenTv).length)) return;

        const bttv = {};
        const sevenTv = {};
        const id = await channelUserId(clean).catch(() => null);

        // Каждый источник грузим отдельно: сбой одного не мешает остальным.
        const sources = [
            ["BTTV global", async () => {
                for (const e of (await getJson("https://api.betterttv.net/3/cached/emotes/global")) || []) {
                    if (e?.code && e?.id) bttv[e.code] = bttvEmote(e);
                }
            }],
            ["BTTV channel", async () => {
                if (!id) return;
                const data = await getJson(`https://api.betterttv.net/3/cached/users/twitch/${encodeURIComponent(id)}`);
                for (const e of [...(data?.channelEmotes || []), ...(data?.sharedEmotes || [])]) {
                    if (e?.code && e?.id) bttv[e.code] = bttvEmote(e);
                }
            }],
            ["7TV global", async () => {
                const data = await getJson("https://7tv.io/v3/emote-sets/global");
                for (const e of data?.emotes || []) {
                    const emote = sevenTvEmote(e);
                    if (emote) sevenTv[emote.name] = emote;
                }
            }],
            ["7TV channel", async () => {
                if (!id) return;
                const user = await getJson(`https://7tv.io/v3/users/twitch/${encodeURIComponent(id)}`);
                const setId = user?.emote_set_id || user?.emote_set?.id;
                if (!setId) return;
                const set = await getJson(`https://7tv.io/v3/emote-sets/${encodeURIComponent(setId)}`);
                for (const e of set?.emotes || []) {
                    const emote = sevenTvEmote(e);
                    if (emote) sevenTv[emote.name] = emote;
                }
            }]
        ];
        for (const [name, load] of sources) {
            await load().catch((error) => console.error(`${name} emotes:`, error?.message || error));
        }

        emotes = { channel: clean, bttv, sevenTv };
        ctx.windows.send("third-party-emotes-loaded", { bttv: Object.keys(bttv).length, sevenTv: Object.keys(sevenTv).length });
    }

    /** Позиции эмодзи BTTV/7TV в тексте сообщения. */
    function findThirdPartyEmotes(text) {
        const s = ctx.settings.overlay;
        const maps = [];
        if (s.showBttvEmotes !== false) maps.push(emotes.bttv);
        if (s.show7tvEmotes !== false) maps.push(emotes.sevenTv);
        if (!maps.length || !text) return [];

        const combined = Object.assign({}, ...maps);
        const animated = s.animatedEmotes !== false;
        const result = [];
        const words = /\S+/g;
        let match;
        while ((match = words.exec(text))) {
            const raw = match[0];
            const leading = raw.match(/^[^A-Za-z0-9_~:]+/)?.[0] || "";
            const trailing = raw.match(/[^A-Za-z0-9_~:]+$/)?.[0] || "";
            const word = raw.slice(leading.length, raw.length - trailing.length || undefined);
            const emote = combined[word];
            if (!emote) continue;
            const url = (animated ? emote.animatedUrl : emote.staticUrl) || emote.url;
            const start = match.index + leading.length;
            result.push({
                start,
                end: start + word.length - 1,
                id: word,
                name: word,
                url,
                provider: emote.provider,
                fallbackUrl: emote.staticUrl && emote.staticUrl !== url ? emote.staticUrl : null,
                animated: Boolean(emote.animated || /\.(?:gif|webp)(?:$|[?#])/i.test(String(url || "")))
            });
        }
        return result;
    }

    /* ---------- сообщение ---------- */

    function blockedByFilter(message) {
        const general = ctx.settings.general;
        if (!general.messageFilterEnabled) return false;
        const words = String(general.messageFilterWords || "").split(/[\s,;]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
        const text = String(message || "").toLowerCase();
        return words.some((word) => text.includes(word));
    }

    const isTrue = (value) => value === true || value === "1";

    async function buildMessage(channelName, tags, message) {
        const username = tags["display-name"] || tags.username || "Unknown";
        const userId = String(tags["user-id"] || "").trim();
        const usernameKey = String(tags.username || username || "").trim();
        const ircColor = tags.color || tags.userstate?.color;

        // Twitch не прислал цвет — узнаём его в фоне, не задерживая сообщение.
        if (userId && !normalizeTwitchColor(ircColor)) lookupColor(userId, usernameKey);

        const broadcaster = Boolean(tags.username && tags.username.toLowerCase() === cleanChannelName(channelName));
        const userBadges = { ...(tags.badges || {}) };
        if (broadcaster) userBadges.broadcaster = "1";
        if (isTrue(tags.mod)) userBadges.moderator = "1";
        if (isTrue(tags.vip)) userBadges.vip = "1";

        const images = await loadBadges(channelName);
        const badgeImages = {};
        for (const [name, version] of Object.entries(userBadges)) {
            badgeImages[name] = images[`${name}:${version}`] || null;
        }

        return {
            channel: channelName,
            username,
            message,
            color: resolveColor(userId, usernameKey, ircColor),
            badges: userBadges,
            badgeImages,
            badgeInfo: tags["badge-info"] || {},
            emotes: tags.emotes || {},
            gifs: parseTwitchGifs(tags.gifs),
            thirdPartyEmotes: findThirdPartyEmotes(message),
            userId: userId || null,
            messageId: String(tags.id || tags["message-id"] || "").trim() || null,
            moderator: isTrue(tags.mod),
            broadcaster,
            vip: isTrue(tags.vip),
            timestamp: Date.now()
        };
    }

    /* ---------- подключение ---------- */

    function attachHandlers(tmiClient, channel) {
        tmiClient.on("connected", () => {
            connectedChannel = channel;
            console.log("Twitch chat connected:", channel);
            ctx.windows.send("twitch-chat-connected", { channel });
            loadThirdPartyEmotes(channel).catch((error) => console.error("Ошибка загрузки сторонних эмодзи:", error));
        });

        tmiClient.on("message", async (channelName, tags, message, self) => {
            if (self) return;
            // Фильтр проверяем до загрузки значков: запрещённое не должно дойти до экрана.
            if (blockedByFilter(message)) return;
            if (ctx.settings.general.hideEmptyMessages && !String(message || "").trim()) return;
            ctx.broadcast("twitch-chat-message", await buildMessage(channelName, tags, message));
        });

        const removeUser = (reason) => (_channel, username, ...rest) => {
            const userstate = rest.find((x) => x && typeof x === "object") || {};
            ctx.broadcast("twitch-chat-message-deleted", {
                username: String(username || "").toLowerCase(),
                userId: String(userstate["user-id"] || "").trim(),
                removeUser: true,
                reason
            });
        };

        // Модератор удалил одно сообщение.
        tmiClient.on("messagedeleted", (_channel, username, _text, userstate) => {
            const messageId = String(userstate?.["target-msg-id"] || userstate?.["message-id"] || userstate?.id || "").trim();
            if (messageId) ctx.broadcast("twitch-chat-message-deleted", { messageId, username: String(username || "").toLowerCase() });
        });
        // Таймаут и бан убирают все сообщения зрителя.
        tmiClient.on("timeout", removeUser("timeout"));
        tmiClient.on("ban", removeUser("ban"));
        // CLEARCHAT без имени — очистка всего чата.
        tmiClient.on("clearchat", (channelName, username, userstate) => {
            if (String(username || "").trim()) removeUser("clearchat")(channelName, username, userstate);
            else ctx.broadcast("twitch-chat-cleared", { channel: channelName });
        });

        tmiClient.on("disconnected", (reason) => {
            console.log("Twitch chat disconnected:", reason);
            connectedChannel = null;
            ctx.windows.send("twitch-chat-disconnected", reason);
        });

        // Биты, подписки и рейды запускают реакции аватара.
        ctx.veado.attachChatEvents(tmiClient);
    }

    async function connect(channelInput) {
        if (!auth.loggedIn) throw new Error("Сначала подключите Twitch");
        const channel = cleanChannelName(channelInput || auth.username);
        if (!channel) throw new Error("Сначала войдите в Twitch-аккаунт");

        await disconnect();
        client = new tmi.Client({
            options: { debug: false },
            // Пароль — функция: при каждом переподключении берётся свежий токен,
            // иначе через ~4 часа (когда токен обновился) чат не смог бы переподключиться.
            identity: {
                username: auth.username,
                password: async () => `oauth:${(await auth.getAuth())?.accessToken || auth.token?.accessToken || ""}`
            },
            channels: [channel]
        });
        attachHandlers(client, channel);
        await client.connect();
    }

    async function disconnect() {
        if (!client) return;
        const old = client;
        client = null;
        connectedChannel = null;
        try { await old.disconnect(); } catch {}
    }

    /** Есть ли такой канал на Twitch. */
    async function checkChannel(channelInput) {
        const clean = cleanChannelName(channelInput || auth.username);
        if (!clean) return { success: false, found: false, error: "Введите название Twitch-канала" };
        if (!(await auth.validate())) return { success: false, found: false, error: "Сначала войдите в Twitch" };
        try {
            const data = await auth.helix("GET", `/users?login=${encodeURIComponent(clean)}`);
            const user = data?.data?.[0];
            return user
                ? { success: true, found: true, username: user.login, displayName: user.display_name }
                : { success: true, found: false };
        } catch (error) {
            return { success: false, found: false, error: error.status ? `Twitch API вернул ${error.status}` : error.message };
        }
    }

    ipcMain.handle("twitch-check-channel", (_e, channel) => checkChannel(channel));
    ipcMain.handle("twitch-connect-chat", async (_e, channel) => {
        try {
            await connect(channel);
            return { success: true };
        } catch (error) {
            console.error(error);
            return { success: false, error: error.message };
        }
    });
    ipcMain.handle("twitch-disconnect-chat", async () => {
        await disconnect();
        return { success: true };
    });

    return {
        connect,
        disconnect,
        get channel() { return connectedChannel; }
    };
}

module.exports = { createTwitchChat, normalizeTwitchColor, parseTwitchGifs, pickEmoteUrl };
