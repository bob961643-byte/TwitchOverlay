/* =========================
   ОТСЛЕЖИВАНИЕ ФОЛЛОВЕРОВ
   Twitch сообщает только о новых фолловерах, а об отписках — нет.
   Поэтому программа время от времени забирает полный список фолловеров
   и сравнивает его с прошлым: кто появился — подписался, кто пропал —
   отписался (или его аккаунт удалён/заблокирован — это проверяем отдельно).
   Список и история хранятся в файле, так что отписки, случившиеся,
   пока программа была закрыта, тоже видны при следующей проверке.
========================= */

const FOLLOWERS_SCOPE = "moderator:read:followers";
const MAX_EVENTS = 2000;
const PAGE_SIZE = 100;

/**
 * Сравнивает два списка фолловеров.
 * @param {Map<string, object>} before
 * @param {Map<string, object>} after
 */
function diffFollowers(before, after) {
    const added = [];
    const removed = [];
    for (const [id, user] of after) if (!before.has(id)) added.push(user);
    for (const [id, user] of before) if (!after.has(id)) removed.push(user);
    return { added, removed };
}

/**
 * Полный ли список пришёл. Twitch может слегка ошибаться в total,
 * но если не хватает заметной части — список неполный, и сравнивать
 * его нельзя: иначе все «недополученные» окажутся отписавшимися.
 */
function isCompleteList(count, total) {
    if (!Number.isFinite(total) || total <= 0) return true;
    return count >= total - Math.max(5, Math.ceil(total * 0.02));
}

class FollowerTracker {
    /**
     * @param {object} options
     * @param {(method: string, path: string) => Promise<any>} options.helix
     * @param {() => Promise<{ userId: string, scopes: string[] } | null>} options.getAuth
     * @param {() => object} options.load — сохранённые данные
     * @param {(data: object) => void} options.save
     * @param {(status: object) => void} [options.onStatus]
     * @param {(events: object[]) => void} [options.onEvents] — новые подписки и отписки
     * @param {() => number} [options.now]
     */
    constructor({ helix, getAuth, load, save, onStatus, onEvents, now }) {
        this.helix = helix;
        this.getAuth = getAuth;
        this.saveData = save;
        this.onStatus = onStatus || (() => {});
        this.onEvents = onEvents || (() => {});
        this.now = now || (() => Date.now());

        const data = load() || {};
        this.settings = {
            enabled: data.settings?.enabled !== false,
            intervalMin: clampInterval(data.settings?.intervalMin),
            notify: data.settings?.notify !== false
        };
        this.userId = data.userId || "";
        this.followers = new Map(Object.entries(data.followers || {}).map(([id, u]) => [id, unpackUser(id, u)]));
        this.hasBaseline = Boolean(data.userId && data.followers);
        this.events = Array.isArray(data.events) ? data.events.slice(0, MAX_EVENTS) : [];
        this.lastCheck = Number(data.lastCheck) || 0;
        this.total = this.followers.size;
        this.state = "idle"; // idle | checking | ok | error | no-auth | no-scope | disabled
        this.message = "";
        this.timer = null;
        this.checking = null;
        this.stopped = true;
    }

    start() {
        this.stopped = false;
        this.schedule(3000);
    }

    stop() {
        this.stopped = true;
        clearTimeout(this.timer);
        this.timer = null;
    }

    schedule(delayMs) {
        clearTimeout(this.timer);
        this.timer = null;
        if (this.stopped || !this.settings.enabled) return;
        const delay = delayMs ?? this.settings.intervalMin * 60 * 1000;
        this.nextCheck = this.now() + delay;
        this.timer = setTimeout(() => this.check().catch(() => {}), delay);
        this.timer.unref?.();
    }

    setSettings(next = {}) {
        const wasEnabled = this.settings.enabled;
        if (typeof next.enabled === "boolean") this.settings.enabled = next.enabled;
        if (next.intervalMin !== undefined) this.settings.intervalMin = clampInterval(next.intervalMin);
        if (typeof next.notify === "boolean") this.settings.notify = next.notify;
        this.persist();
        if (!this.settings.enabled) {
            clearTimeout(this.timer);
            this.timer = null;
            this.state = "disabled";
            this.message = "";
        } else if (!wasEnabled) {
            this.state = "idle";
            this.schedule(500);
        } else {
            this.schedule();
        }
        this.emitStatus();
        return this.getStatus();
    }

    clearHistory() {
        this.events = [];
        this.persist();
        this.emitStatus();
    }

    /** Проверить сейчас. Повторный вызов во время проверки ждёт ту же проверку. */
    check() {
        if (!this.checking) {
            this.checking = this.runCheck().finally(() => {
                this.checking = null;
                this.schedule();
                this.emitStatus();
            });
        }
        return this.checking;
    }

    async runCheck() {
        const auth = await this.getAuth().catch(() => null);
        if (!auth?.userId) {
            this.setState("no-auth", "Войдите в Twitch");
            return { success: false, error: this.message };
        }
        if (Array.isArray(auth.scopes) && !auth.scopes.includes(FOLLOWERS_SCOPE)) {
            this.setState("no-scope", "Войдите в Twitch заново, чтобы разрешить чтение списка фолловеров");
            return { success: false, error: this.message };
        }

        this.setState("checking", "Проверяю список фолловеров…");
        let list;
        try {
            list = await this.fetchAll(auth.userId);
        } catch (error) {
            const message = error?.status === 401 || error?.status === 403
                ? "Twitch не дал доступ к фолловерам — войдите в Twitch заново"
                : `Не удалось получить фолловеров: ${error?.message || error}`;
            this.setState(error?.status === 401 || error?.status === 403 ? "no-scope" : "error", message);
            return { success: false, error: message };
        }

        if (!isCompleteList(list.followers.size, list.total)) {
            this.setState("error", `Twitch вернул неполный список (${list.followers.size} из ${list.total}) — сравню при следующей проверке`);
            return { success: false, error: this.message };
        }

        const at = this.now();
        let newEvents = [];
        // Другой аккаунт или первая проверка — просто запоминаем список.
        if (this.hasBaseline && this.userId === auth.userId) {
            const { added, removed } = diffFollowers(this.followers, list.followers);
            const gone = removed.length ? await this.findGoneAccounts(removed.map((u) => u.id)) : new Set();
            newEvents = [
                ...removed.map((u) => ({
                    type: "unfollow",
                    id: u.id,
                    login: u.login,
                    name: u.name,
                    followedAt: u.followedAt,
                    at,
                    since: this.lastCheck || 0,
                    gone: gone.has(u.id)
                })),
                ...added.map((u) => ({
                    type: "follow",
                    id: u.id,
                    login: u.login,
                    name: u.name,
                    followedAt: u.followedAt,
                    at: Date.parse(u.followedAt) || at
                }))
            ].sort((a, b) => b.at - a.at);
        }

        this.userId = auth.userId;
        this.followers = list.followers;
        this.total = list.followers.size;
        this.hasBaseline = true;
        this.lastCheck = at;
        if (newEvents.length) {
            this.events = [...newEvents, ...this.events].slice(0, MAX_EVENTS);
        }
        this.persist();
        this.setState("ok", "");
        if (newEvents.length) this.onEvents(newEvents);
        return { success: true, events: newEvents };
    }

    async fetchAll(userId) {
        const followers = new Map();
        let cursor = "";
        let total = 0;
        // Защита от бесконечного цикла, если Twitch начнёт возвращать тот же курсор.
        for (let page = 0; page < 5000; page++) {
            const query = `/channels/followers?broadcaster_id=${encodeURIComponent(userId)}&first=${PAGE_SIZE}${cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`;
            const data = await this.helix("GET", query);
            total = Number(data?.total) || total;
            for (const f of data?.data || []) {
                followers.set(String(f.user_id), {
                    id: String(f.user_id),
                    login: f.user_login || "",
                    name: f.user_name || f.user_login || "",
                    followedAt: f.followed_at || ""
                });
            }
            const next = data?.pagination?.cursor;
            if (!next || next === cursor || !(data?.data || []).length) break;
            cursor = next;
        }
        return { followers, total };
    }

    /** Кто из пропавших больше не существует (удалён или заблокирован Twitch). */
    async findGoneAccounts(ids) {
        const alive = new Set();
        try {
            for (let i = 0; i < ids.length; i += 100) {
                const chunk = ids.slice(i, i + 100);
                const data = await this.helix("GET", `/users?${chunk.map((id) => `id=${encodeURIComponent(id)}`).join("&")}`);
                for (const u of data?.data || []) alive.add(String(u.id));
            }
        } catch {
            return new Set(); // не смогли проверить — считаем обычной отпиской
        }
        return new Set(ids.filter((id) => !alive.has(id)));
    }

    setState(state, message) {
        this.state = state;
        this.message = message;
        this.emitStatus();
    }

    emitStatus() {
        this.onStatus(this.getStatus());
    }

    getStatus() {
        return {
            settings: { ...this.settings },
            state: this.settings.enabled ? this.state : "disabled",
            message: this.message,
            total: this.hasBaseline ? this.total : null,
            lastCheck: this.lastCheck,
            nextCheck: this.timer ? this.nextCheck : 0,
            events: this.events
        };
    }

    persist() {
        const followers = {};
        for (const [id, u] of this.followers) followers[id] = [u.login, u.name, u.followedAt];
        this.saveData({
            settings: this.settings,
            userId: this.userId,
            followers: this.hasBaseline ? followers : null,
            events: this.events,
            lastCheck: this.lastCheck
        });
    }
}

function unpackUser(id, u) {
    if (Array.isArray(u)) return { id, login: u[0] || "", name: u[1] || u[0] || "", followedAt: u[2] || "" };
    return { id, login: u?.login || "", name: u?.name || u?.login || "", followedAt: u?.followedAt || "" };
}

function clampInterval(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 2;
    return Math.min(60, Math.max(1, Math.round(n)));
}

module.exports = { FollowerTracker, FOLLOWERS_SCOPE, diffFollowers, isCompleteList };
