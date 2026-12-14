/* =========================
   ЗАКАЗ МУЗЫКИ ЗА БАЛЛЫ
   Зритель покупает награду и пишет ссылку YouTube / SoundCloud / Яндекс Музыки
   или название трека. Заказ проверяется (источник, длительность,
   лимиты, чёрный список) и встаёт в очередь; если не подошёл —
   покупка отменяется и баллы возвращаются. Покупка закрывается как
   выполненная, когда трек реально начал играть.
   Сам звук играет плеер — страница music.html (в OBS или в программе);
   этот модуль только командует им и слушает его события.
========================= */

const { EventEmitter } = require("events");
const { yandexTrackId } = require("./yandex-music");
const banwords = require("./banwords");

const LOAD_TIMEOUT_MS = 25000;
const MAX_LOG = 100;
const LYRICS_CACHE = 300;

const DEFAULT_SETTINGS = {
    enabled: false,
    rewardId: "",
    rewardTitle: "",
    youtube: true,
    soundcloud: true,
    yandex: true,
    maxDurationSec: 360,
    perUserLimit: 2,
    queueLimit: 30,
    output: "obs", // obs — играет источник «Браузер» в OBS; app — скрытое окно программы
    volume: 60,
    widget: { showRequester: true, showProgress: true, hideWhenIdle: true, showNext: true },
    // Банворды: проверка названия, исполнителя и текста песни (текст есть только у Яндекса).
    banwords: { enabled: true, list: banwords.DEFAULT_BANWORDS, checkLyrics: true, rejectUnknown: false }
};

/** id ролика YouTube из ссылки (watch, youtu.be, shorts, live, embed, music.youtube). */
function youtubeId(text) {
    let u;
    try { u = new URL(String(text || "").trim()); } catch { return ""; }
    if (!/^https?:$/.test(u.protocol)) return "";
    const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, "");
    let id = "";
    if (host === "youtu.be") id = u.pathname.slice(1);
    else if (host === "youtube.com" || host === "music.youtube.com") {
        if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
        else id = (/^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(u.pathname) || [])[1] || "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
}

/** Ссылка на SoundCloud (soundcloud.com, m.soundcloud.com, on.soundcloud.com) — без лишних параметров. */
function soundcloudUrl(text) {
    let u;
    try { u = new URL(String(text || "").trim()); } catch { return ""; }
    if (!/^https?:$/.test(u.protocol)) return "";
    const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, "");
    if (host === "on.soundcloud.com") return /^\/[A-Za-z0-9_-]+\/?$/.test(u.pathname) ? "https://on.soundcloud.com" + u.pathname : "";
    if (host !== "soundcloud.com") return "";
    const parts = u.pathname.split("/").filter(Boolean);
    return parts.length >= 2 ? "https://soundcloud.com/" + parts.join("/") : "";
}

function cleanList(list) {
    return [...new Set((Array.isArray(list) ? list : String(list || "").split(/\r?\n/))
        .map((s) => String(s).trim()).filter(Boolean))].slice(0, 500);
}

function normalizeSettings(raw = {}) {
    const s = { ...DEFAULT_SETTINGS, ...raw, widget: { ...DEFAULT_SETTINGS.widget, ...(raw.widget || {}) } };
    s.enabled = Boolean(s.enabled);
    s.youtube = s.youtube !== false;
    s.soundcloud = s.soundcloud !== false;
    s.yandex = s.yandex !== false;
    s.maxDurationSec = Math.max(0, Math.min(3600, Math.round(Number(s.maxDurationSec) || 0)));
    s.perUserLimit = Math.max(0, Math.min(50, Math.round(Number(s.perUserLimit) || 0)));
    s.queueLimit = Math.max(1, Math.min(200, Math.round(Number(s.queueLimit) || 30)));
    s.output = s.output === "app" ? "app" : "obs";
    s.volume = Math.max(0, Math.min(100, Math.round(Number(s.volume) || 0)));
    s.rewardId = String(s.rewardId || "");
    s.rewardTitle = String(s.rewardTitle || "");
    const b = { ...DEFAULT_SETTINGS.banwords, ...(raw.banwords || {}) };
    s.banwords = {
        enabled: b.enabled !== false,
        list: String(b.list ?? "").slice(0, 20000),
        checkLyrics: b.checkLyrics !== false,
        rejectUnknown: Boolean(b.rejectUnknown)
    };
    return s;
}

class MusicRequests extends EventEmitter {
    /**
     * @param {object} deps
     * @param {import("./yandex-music").YandexMusic} deps.yandex
     * @param {(videoId: string) => Promise<{title: string, artist: string, cover: string}>} deps.youtubeInfo
     * @param {(url: string) => Promise<{trackId: string, url: string, title: string, artist: string, cover: string, notTrack?: boolean}|null>} deps.soundcloudInfo
     * @param {(item: object, status: "FULFILLED"|"CANCELED") => Promise<void>} deps.closeRedemption
     * @param {() => object|null} deps.load
     * @param {(data: object) => void} deps.save
     */
    constructor({ yandex, youtubeInfo, soundcloudInfo, closeRedemption, load, save, now }) {
        super();
        this.yandex = yandex;
        this.youtubeInfo = youtubeInfo;
        this.soundcloudInfo = soundcloudInfo || (async () => null);
        this.closeRedemption = closeRedemption;
        this.saveData = save;
        this.now = now || (() => Date.now());

        const data = load() || {};
        this.settings = normalizeSettings(data.settings);
        this.bans = { users: cleanList(data.bans?.users), tracks: cleanList(data.bans?.tracks) };
        this.queue = Array.isArray(data.queue) ? data.queue.map((i) => ({ ...i, status: "queued" })) : [];
        this.log = Array.isArray(data.log) ? data.log.slice(0, MAX_LOG) : [];
        this.playing = data.playing !== false;
        this.current = null;
        this.position = 0;
        this.playerReady = false;
        this.lastError = "";
        this.loadTimer = null;
        this.advancing = false;
        this.seq = 0;
        this.lyricsCache = new Map();
        this.rules = { list: null, compiled: null };
    }

    /* ---------- заказы ---------- */

    isOrderReward(rewardId) {
        return Boolean(this.settings.enabled && this.settings.rewardId && rewardId === this.settings.rewardId);
    }

    /** Покупка награды заказа. Возвращает результат для журнала. */
    async handleRedemption(r) {
        if (!this.isOrderReward(r.rewardId)) return null;
        return this.addOrder({
            input: r.input,
            user: r.userName,
            userLogin: (r.userLogin || r.userName || "").toLowerCase(),
            redemptionId: r.id,
            rewardId: r.rewardId
        });
    }

    /** Свой трек стримера: без наград и лимитов. */
    addOwn(input) {
        return this.addOrder({ input, user: "", userLogin: "", own: true });
    }

    async addOrder(order) {
        const input = String(order.input || "").trim().slice(0, 300);
        const reject = async (reason) => {
            this.addLog(order, input, false, reason);
            if (order.redemptionId) await this.refund({ ...order, input }, reason);
            this.emitState();
            return { ok: false, reason };
        };

        if (!input) return reject("Пустой заказ — нужна ссылка или название");
        if (!order.own) {
            if (order.userLogin && this.bans.users.some((u) => u.toLowerCase() === order.userLogin)) {
                return reject("Зритель в чёрном списке");
            }
            const active = this.allItems().filter((i) => i.userLogin === order.userLogin && !i.own).length;
            if (this.settings.perUserLimit && active >= this.settings.perUserLimit) {
                return reject(`Не больше ${this.settings.perUserLimit} заказов в очереди от одного зрителя`);
            }
            if (this.queue.length >= this.settings.queueLimit) return reject("Очередь заполнена");
        }

        let track;
        try {
            track = await this.resolve(input, order.own);
        } catch (error) {
            return reject(error.message);
        }

        const key = trackKey(track);
        if (!order.own) {
            const banned = this.bannedTrack({ ...track, key });
            if (banned) return reject(`Трек в чёрном списке (${banned})`);
            if (this.settings.maxDurationSec && track.duration > this.settings.maxDurationSec) {
                return reject(`Трек длиннее ${formatTime(this.settings.maxDurationSec)}`);
            }
        }
        const check = order.own ? { reason: "", note: "" } : await this.checkBanwords(track);
        if (check.reason) return reject(check.reason);
        if (this.allItems().some((i) => i.key === key)) return reject("Этот трек уже в очереди");

        const item = {
            id: `${this.now()}-${++this.seq}`,
            key,
            ...track,
            input,
            user: order.own ? "" : order.user || "",
            userLogin: order.own ? "" : order.userLogin || "",
            own: Boolean(order.own),
            redemptionId: order.redemptionId || "",
            rewardId: order.rewardId || "",
            addedAt: this.now(),
            status: "queued"
        };
        this.queue.push(item);
        this.addLog(order, input, true, `${item.artist ? item.artist + " — " : ""}${item.title}${check.note}`);
        this.persist();
        this.emitState();
        this.advance();
        return { ok: true, item };
    }

    async resolve(input, own) {
        const vid = youtubeId(input);
        if (vid) {
            if (!this.settings.youtube && !own) throw new Error("Заказы с YouTube выключены");
            const info = await this.youtubeInfo(vid).catch(() => null);
            if (!info?.title) throw new Error("Ролик YouTube не найден или закрыт");
            return { source: "youtube", videoId: vid, title: info.title, artist: info.artist || "", cover: info.cover || "", duration: 0 };
        }
        const sc = soundcloudUrl(input);
        if (sc) {
            if (!this.settings.soundcloud && !own) throw new Error("Заказы с SoundCloud выключены");
            const info = await this.soundcloudInfo(sc).catch(() => null);
            if (!info?.trackId) throw new Error(info?.notTrack ? "Нужна ссылка на трек SoundCloud, а не на плейлист или автора" : "Трек SoundCloud не найден или закрыт");
            return { source: "soundcloud", scTrackId: info.trackId, url: info.url || sc, title: info.title, artist: info.artist || "", cover: info.cover || "", duration: 0 };
        }
        if (/^https?:\/\//i.test(input) && !yandexTrackId(input)) {
            throw new Error("Нужна ссылка на YouTube, SoundCloud или трек Яндекс Музыки, или просто название");
        }
        const links = [this.settings.youtube && "YouTube", this.settings.soundcloud && "SoundCloud"].filter(Boolean).join(" или ");
        if (!this.settings.yandex && !own) {
            throw new Error(links ? `Принимаются только ссылки ${links}` : "Заказы выключены");
        }
        if (!this.yandex.connected) {
            throw new Error(links ? `Поиск по названию недоступен — пришлите ссылку ${links}` : "Яндекс Музыка не подключена");
        }
        return this.yandex.resolve(input);
    }

    /* ---------- банворды ---------- */

    banRules() {
        const list = this.settings.banwords.list;
        if (this.rules.list !== list) this.rules = { list, compiled: banwords.compile(list) };
        return this.rules.compiled;
    }

    /** Текст песни, "" — если текста нет или его не удалось получить. */
    async lyricsOf(track) {
        if (track.source !== "yandex" || track.hasLyrics === false || !this.yandex?.lyrics) return "";
        if (this.lyricsCache.has(track.trackId)) return this.lyricsCache.get(track.trackId);
        let text = "";
        try {
            text = String(await this.yandex.lyrics(track.trackId) || "");
        } catch {
            return ""; // не кэшируем сбой — в следующий раз попробуем снова
        }
        this.lyricsCache.set(track.trackId, text);
        if (this.lyricsCache.size > LYRICS_CACHE) this.lyricsCache.delete(this.lyricsCache.keys().next().value);
        return text;
    }

    /**
     * reason — почему отклонить (слово видно только стримеру в журнале),
     * note — пометка для журнала, если текст песни не проверен.
     */
    async checkBanwords(track) {
        const opts = this.settings.banwords;
        if (!opts.enabled) return { reason: "", note: "" };
        const rules = this.banRules();
        const inName = banwords.findBanword(`${track.artist} ${track.title}`, rules);
        if (inName) return { reason: `Банворд в названии: «${inName}»`, note: "" };
        if (!opts.checkLyrics) return { reason: "", note: "" };

        const lyrics = await this.lyricsOf(track);
        if (!lyrics) {
            if (opts.rejectUnknown) return { reason: "Текст песни не удалось проверить на банворды", note: "" };
            return { reason: "", note: " (текст не проверен)" };
        }
        const inText = banwords.findBanword(lyrics, rules);
        return inText ? { reason: `Банворд в тексте песни: «${inText}»`, note: "" } : { reason: "", note: "" };
    }

    bannedTrack(track) {
        const hay = `${track.artist} ${track.title}`.toLowerCase();
        for (const rule of this.bans.tracks) {
            const r = rule.toLowerCase();
            if (r === track.key || hay.includes(r)) return rule;
            const vid = youtubeId(rule);
            const ym = yandexTrackId(rule);
            if ((vid && `yt:${vid}` === track.key) || (ym && `ym:${ym}` === track.key)) return rule;
            const sc = soundcloudUrl(rule);
            if (sc && track.url && sc.toLowerCase() === track.url.toLowerCase()) return rule;
        }
        return "";
    }

    allItems() {
        return this.current ? [this.current, ...this.queue] : this.queue;
    }

    addLog(order, input, accepted, text) {
        this.log.unshift({ at: this.now(), user: order.own ? "" : order.user || "", own: Boolean(order.own), input, accepted, text });
        this.log.length = Math.min(this.log.length, MAX_LOG);
        this.persist();
    }

    async refund(item, reason) {
        if (!item.redemptionId || item.fulfilled) return;
        try {
            await this.closeRedemption(item, "CANCELED");
        } catch (error) {
            this.lastError = `Не удалось вернуть баллы ${item.user || ""}: ${error?.message || error}`;
            this.emit("error-message", this.lastError);
        }
    }

    async fulfill(item) {
        if (!item.redemptionId || item.fulfilled) return;
        item.fulfilled = true;
        try {
            await this.closeRedemption(item, "FULFILLED");
        } catch {
            // Не страшно: покупка останется в очереди заявок Twitch.
        }
    }

    /** Убрать из очереди (с возвратом баллов). ban: "user" | "track". */
    async remove(id, { ban } = {}) {
        const index = this.queue.findIndex((i) => i.id === id);
        const item = index >= 0 ? this.queue[index] : this.current?.id === id ? this.current : null;
        if (!item) return false;
        if (ban === "user" && item.userLogin) this.bans.users = cleanList([...this.bans.users, item.userLogin]);
        if (ban === "track") this.bans.tracks = cleanList([...this.bans.tracks, item.key]);

        const victims = [item];
        if (ban === "user" && item.userLogin) victims.push(...this.queue.filter((i) => i !== item && i.userLogin === item.userLogin));
        if (ban === "track") victims.push(...this.queue.filter((i) => i !== item && i.key === item.key));
        this.queue = this.queue.filter((i) => !victims.includes(i));
        const wasCurrent = victims.includes(this.current);
        if (wasCurrent) this.finishCurrent();

        this.persist();
        this.emitState();
        await Promise.all(victims.map((v) => this.refund(v, "Удалён стримером")));
        if (wasCurrent) this.advance();
        return true;
    }

    async clearQueue() {
        const victims = this.queue;
        this.queue = [];
        this.persist();
        this.emitState();
        await Promise.all(victims.map((v) => this.refund(v, "Очередь очищена")));
    }

    move(id, delta) {
        const i = this.queue.findIndex((x) => x.id === id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= this.queue.length) return;
        [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
        this.persist();
        this.emitState();
    }

    /* ---------- воспроизведение ---------- */

    setPlaying(playing) {
        this.playing = Boolean(playing);
        if (this.current) this.command({ type: this.playing ? "resume" : "pause" });
        this.persist();
        this.emitState();
        if (this.playing) this.advance();
    }

    skip() {
        if (!this.current) return;
        this.finishCurrent();
        this.persist();
        this.emitState();
        this.advance();
    }

    setVolume(volume) {
        this.settings.volume = normalizeSettings({ ...this.settings, volume }).volume;
        this.command({ type: "volume", volume: this.settings.volume });
        this.persist();
        this.emitState();
    }

    setSettings(next = {}) {
        const before = this.settings;
        this.settings = normalizeSettings({
            ...before,
            ...next,
            widget: { ...before.widget, ...(next.widget || {}) },
            banwords: { ...before.banwords, ...(next.banwords || {}) }
        });
        if (next.bans) {
            this.bans = { users: cleanList(next.bans.users), tracks: cleanList(next.bans.tracks) };
        }
        if (before.volume !== this.settings.volume) this.command({ type: "volume", volume: this.settings.volume });
        this.persist();
        this.emitState();
        return this.getState();
    }

    /** Плеер подключился или пропал. */
    setPlayerReady(ready) {
        const was = this.playerReady;
        this.playerReady = Boolean(ready);
        if (this.playerReady && !was && this.current) {
            // Новый плеер — продолжаем текущий трек с того же места.
            this.loadCurrent(this.position);
        } else if (!this.playerReady) {
            clearTimeout(this.loadTimer);
        }
        this.emitState();
        if (this.playerReady) this.advance();
    }

    async advance() {
        if (this.advancing) return;
        this.advancing = true;
        try {
            while (this.playing && this.playerReady && !this.current && this.queue.length) {
                const item = this.queue.shift();
                this.current = item;
                this.position = 0;
                item.status = "loading";
                this.emitState();
                const ok = await this.loadCurrent(0);
                if (!ok) continue; // трек не загрузился — берём следующий
                this.persist();
                break;
            }
        } finally {
            this.advancing = false;
        }
    }

    async loadCurrent(startAt) {
        const item = this.current;
        if (!item) return false;
        let src = "";
        if (item.source === "yandex") {
            try {
                src = await this.yandex.streamUrl(item.trackId);
            } catch (error) {
                await this.failCurrent(error.message);
                return false;
            }
            if (this.current !== item) return false;
        }
        this.command({
            type: "load",
            id: item.id,
            kind: item.source === "youtube" || item.source === "soundcloud" ? item.source : "audio",
            videoId: item.videoId || "",
            scTrackId: item.scTrackId || "",
            src,
            startAt: Math.max(0, startAt || 0),
            volume: this.settings.volume,
            paused: !this.playing
        });
        clearTimeout(this.loadTimer);
        if (item.status !== "playing") {
            this.loadTimer = setTimeout(() => {
                if (this.current === item && item.status !== "playing" && this.playerReady) {
                    this.failCurrent("Плеер не смог запустить трек");
                    this.advance();
                }
            }, LOAD_TIMEOUT_MS);
            this.loadTimer.unref?.();
        }
        return true;
    }

    async failCurrent(message) {
        const item = this.current;
        if (!item) return;
        const started = item.status === "playing";
        this.finishCurrent();
        this.addLog(item, item.input, false, `Не сыграл «${item.title}»: ${message}`);
        this.lastError = message;
        this.persist();
        this.emitState();
        if (!started) await this.refund(item, message);
    }

    finishCurrent() {
        clearTimeout(this.loadTimer);
        if (this.current) this.command({ type: "stop", id: this.current.id });
        this.current = null;
        this.position = 0;
    }

    /** Событие от плеера. */
    async playerEvent(type, data = {}) {
        const item = this.current;
        if (!item || data.id !== item.id) return;
        if (type === "started") {
            clearTimeout(this.loadTimer);
            const duration = Math.round(Number(data.duration) || 0);
            if (duration) item.duration = duration;
            if (item.status !== "playing") {
                // Длину ролика YouTube и трека SoundCloud узнаём только здесь — проверяем до «начал играть»,
                // чтобы отказ вернул баллы.
                const max = this.settings.maxDurationSec;
                if (!item.own && max && item.duration > max + 5) {
                    await this.failCurrent(`длиннее ${formatTime(max)}`);
                    this.advance();
                    return;
                }
                item.status = "playing";
                this.lastError = "";
                this.fulfill(item);
            }
            this.emitState();
        } else if (type === "progress") {
            this.position = Math.max(0, Number(data.position) || 0);
            if (data.duration) item.duration = Math.round(Number(data.duration));
            this.emit("progress", { id: item.id, position: this.position, duration: item.duration });
        } else if (type === "ended") {
            this.finishCurrent();
            this.persist();
            this.emitState();
            this.advance();
        } else if (type === "error") {
            await this.failCurrent(data.message || "ошибка плеера");
            this.advance();
        }
    }

    command(cmd) {
        this.emit("command", cmd);
    }

    /* ---------- состояние ---------- */

    getState() {
        return {
            settings: this.settings,
            bans: this.bans,
            defaultBanwords: banwords.DEFAULT_BANWORDS,
            queue: this.queue,
            current: this.current ? { ...this.current, position: this.position } : null,
            playing: this.playing,
            playerReady: this.playerReady,
            yandex: { connected: this.yandex.connected, login: this.yandex.login },
            log: this.log,
            error: this.lastError
        };
    }

    /** Что показывать в виджете — без лишних данных. */
    getWidgetState() {
        const pick = (i) => i && { id: i.id, source: i.source, title: i.title, artist: i.artist, cover: i.cover, user: i.user, own: i.own, duration: i.duration };
        return {
            current: pick(this.current),
            next: this.queue.slice(0, 3).map(pick),
            playing: this.playing,
            position: this.position,
            widget: this.settings.widget
        };
    }

    emitState() {
        this.emit("state", this.getState());
    }

    persist() {
        const queue = this.current ? [this.current, ...this.queue] : this.queue;
        this.saveData({
            settings: this.settings,
            bans: this.bans,
            queue: queue.map(({ status, fulfilled, ...rest }) => ({ ...rest, fulfilled: Boolean(fulfilled) })),
            log: this.log,
            playing: this.playing
        });
    }
}

function trackKey(track) {
    if (track.source === "youtube") return "yt:" + track.videoId;
    if (track.source === "soundcloud") return "sc:" + track.scTrackId;
    return "ym:" + track.trackId;
}

function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
}

module.exports = { MusicRequests, youtubeId, soundcloudUrl, normalizeSettings, DEFAULT_SETTINGS };
