/* =========================
   ЯНДЕКС МУЗЫКА
   Неофициальный API приложения Яндекс Музыки: вход через OAuth Яндекса
   (токен приходит в адресе https://music.yandex.ru/#access_token=…),
   поиск трека по ссылке или названию и прямая ссылка на полный MP3.
   Ссылки на MP3 временные — получаем их прямо перед воспроизведением.
========================= */

const crypto = require("crypto");

const API = "https://api.music.yandex.net";
const CLIENT_ID = "23cabbbdc6cd418abb4b39c32c41195d"; // публичный id приложения Яндекс Музыки
const SIGN_SALT = "XGRlBW9FXlekgbPrRHuSiA";
const LYRICS_KEY = "p93jhgh689SBReK6ghtw62"; // ключ подписи запроса текста песни в приложении Яндекс Музыки
const TRACK_LINK = /^https?:\/\/music\.yandex\.(?:ru|com|kz|by)\/(?:album\/\d+\/)?track\/(\d+)/i;

function isYandexHost(host) {
    const h = String(host || "").toLowerCase();
    return ["yandex.net", "yandex.ru", "yandex.com", "yandex.kz", "yandex.by"].some((d) => h === d || h.endsWith("." + d));
}

function safeHttpsUrl(value) {
    try {
        const u = new URL(value);
        return u.protocol === "https:" && !u.username && !u.port && isYandexHost(u.hostname) ? u.toString() : "";
    } catch {
        return "";
    }
}

/** id трека из ссылки music.yandex.ru/album/…/track/… или music.yandex.ru/track/… */
function yandexTrackId(text) {
    const m = TRACK_LINK.exec(String(text || "").trim());
    return m ? m[1] : "";
}

function xmlField(xml, name) {
    const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
    return m ? m[1].trim() : "";
}

/** Подписанная ссылка на MP3 из XML download-info. */
function manifestUrl(xml) {
    const host = xmlField(xml, "host");
    const path = xmlField(xml, "path");
    const ts = xmlField(xml, "ts");
    const s = xmlField(xml, "s");
    if (!host || !isYandexHost(host)) throw new Error("неподдерживаемый аудиосервер");
    if (!path.startsWith("/") || path.startsWith("//") || /[#\\\s]/.test(path)) throw new Error("некорректный путь");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(ts) || !s) throw new Error("некорректная подпись");
    const sign = crypto.createHash("md5").update(SIGN_SALT + path.slice(1) + s).digest("hex");
    const url = safeHttpsUrl(`https://${host}/get-mp3/${sign}/${ts}${path}`);
    if (!url) throw new Error("недопустимый адрес аудио");
    return url;
}

function coverUrl(t) {
    const uri = t?.coverUri || t?.albums?.[0]?.coverUri || "";
    return uri ? "https://" + uri.replace("%%", "200x200") : "";
}

function toTrack(t) {
    return {
        source: "yandex",
        trackId: String(t.id),
        title: t.title || "",
        artist: (t.artists || []).map((a) => a.name).filter(Boolean).join(", "),
        duration: Math.round((Number(t.durationMs) || 0) / 1000),
        // false — у Яндекса нет текста (часто инструментал), undefined — неизвестно
        hasLyrics: t.lyricsInfo ? Boolean(t.lyricsInfo.hasAvailableTextLyrics) : undefined,
        cover: coverUrl(t)
    };
}

class YandexMusic {
    /** @param {{ fetch?: Function }} [options] */
    constructor({ fetch: fetchImpl } = {}) {
        this.fetch = fetchImpl || ((...a) => fetch(...a));
        this.token = "";
        this.login = "";
    }

    get connected() {
        return Boolean(this.token);
    }

    setToken(token, login = "") {
        this.token = token || "";
        this.login = token ? login : "";
    }

    /** Адрес страницы входа Яндекса; state защищает от чужих перенаправлений. */
    static authUrl(state) {
        const q = new URLSearchParams({ response_type: "token", client_id: CLIENT_ID, state });
        return `https://oauth.yandex.ru/authorize?${q}`;
    }

    /**
     * Достаёт токен из адреса перенаправления. Возвращает null, если адрес
     * ещё не тот (идёт вход), и бросает ошибку, если вход отклонён.
     */
    static parseRedirect(address, state) {
        let u;
        try { u = new URL(address); } catch { return null; }
        if (u.protocol !== "https:" || !/^music\.yandex\.(ru|com|kz|by)$/i.test(u.hostname) || !u.hash) return null;
        const q = new URLSearchParams(u.hash.slice(1));
        if (!q.has("access_token") && !q.has("error")) return null;
        if (q.get("state") !== state) throw new Error("Ответ Яндекса относится к другому входу — попробуйте ещё раз");
        if (q.get("error")) throw new Error("Яндекс отклонил вход");
        const token = q.get("access_token") || "";
        if (!token || token.length > 2048 || /\s/.test(token)) throw new Error("Яндекс не выдал токен");
        return token;
    }

    async get(pathOrUrl, { token = this.token, xml = false } = {}) {
        const url = pathOrUrl.startsWith("https://") ? safeHttpsUrl(pathOrUrl) : API + pathOrUrl;
        if (!url) throw new Error("Недопустимый адрес Яндекс Музыки");
        const headers = { "User-Agent": "TwitchOverlay" };
        if (token && new URL(url).hostname === "api.music.yandex.net") headers.Authorization = `OAuth ${token}`;
        let response;
        try {
            response = await this.fetch(url, { headers, signal: AbortSignal.timeout(12000) });
        } catch {
            throw new Error("Не удалось связаться с Яндекс Музыкой");
        }
        if (response.status === 401 || response.status === 403) {
            const error = new Error("Яндекс Музыка отклонила доступ — войдите заново или проверьте подписку");
            error.status = response.status;
            throw error;
        }
        if (!response.ok) throw new Error(`Яндекс Музыка: HTTP ${response.status}`);
        return xml ? response.text() : response.json();
    }

    /** Проверяет токен и возвращает логин аккаунта. */
    async validate(token = this.token) {
        const data = await this.get("/account/status", { token });
        const acc = data?.result?.account || {};
        if (!acc.uid && !acc.login) throw new Error("Яндекс Музыка не подтвердила аккаунт");
        return acc.login || acc.displayName || `UID ${acc.uid}`;
    }

    async trackById(id) {
        if (!/^\d+$/.test(String(id))) throw new Error("Неверный id трека");
        const data = await this.get(`/tracks/${id}`);
        const t = data?.result?.[0];
        if (!t || t.available === false || !t.title) throw new Error("Трек не найден или недоступен");
        return toTrack(t);
    }

    async search(text) {
        const q = new URLSearchParams({ text, type: "track", page: "0" });
        const data = await this.get(`/search?${q}`);
        const t = (data?.result?.tracks?.results || []).find((x) => x.available !== false && x.title);
        if (!t) throw new Error("Ничего не нашлось в Яндекс Музыке");
        return toTrack(t);
    }

    /** Трек по ссылке Яндекс Музыки или по названию. */
    async resolve(text) {
        if (!this.connected) throw new Error("Яндекс Музыка не подключена");
        const id = yandexTrackId(text);
        return id ? this.trackById(id) : this.search(text);
    }

    /**
     * Текст песни или "" , если у Яндекса его нет.
     * Бросает ошибку, если Яндекс не ответил — тогда текст неизвестен.
     */
    async lyrics(trackId) {
        if (!/^d+$/.test(String(trackId))) throw new Error("Неверный id трека");
        const ts = String(Math.floor(Date.now() / 1000));
        const sign = crypto.createHmac("sha256", LYRICS_KEY).update(`${trackId}${ts}`).digest("base64");
        const q = new URLSearchParams({ format: "TEXT", timeStamp: ts, sign });
        let data;
        try {
            data = await this.get(`/tracks/${trackId}/lyrics?${q}`);
        } catch (error) {
            if (/HTTP 404/.test(error.message)) return "";
            throw error;
        }
        const url = data?.result?.downloadUrl;
        if (!url) return "";
        return this.get(url, { token: "", xml: true });
    }

    /** Временная ссылка на полный MP3 (лучший доступный битрейт). */
    async streamUrl(trackId) {
        const data = await this.get(`/tracks/${trackId}/download-info`);
        const variants = (data?.result || [])
            .filter((v) => String(v.codec).toLowerCase() === "mp3" && !v.preview && safeHttpsUrl(v.downloadInfoUrl))
            .sort((a, b) => (b.bitrateInKbps || 0) - (a.bitrateInKbps || 0));
        if (!variants.length) throw new Error("Яндекс не дал полный MP3 (нужна подписка Плюс?)");
        const failures = [];
        for (const v of variants) {
            try {
                if (v.direct) return safeHttpsUrl(v.downloadInfoUrl);
                return manifestUrl(await this.get(v.downloadInfoUrl, { token: "", xml: true }));
            } catch (error) {
                failures.push(`${v.bitrateInKbps} кбит/с: ${error.message}`);
            }
        }
        throw new Error(`Не удалось получить MP3: ${failures.join("; ")}`);
    }
}

module.exports = { YandexMusic, yandexTrackId, manifestUrl };
