/* =========================
   НАГРАДЫ ЗА БАЛЛЫ КАНАЛА
   - Слушает покупки наград (Twitch EventSub) и раздаёт их функциям
     программы (реакции аватара, заказ музыки).
   - Держит награды, созданные программой, включёнными только пока
     их покупка действительно сработает. Twitch разрешает менять только
     награды, созданные этой программой.

   Функция программы подключается через register({...}):
     needsEventSub()            — нужны ли ей покупки прямо сейчас
     applyWanted(wanted, ready) — отметить в wanted (id → bool) свои награды;
                                  ready = программа работает и EventSub подключён
     onRedemption(redemption)   — пришла покупка
   События (rewards.on): "status" — изменилось состояние наград или EventSub.
========================= */

const { EventEmitter } = require("events");
const WebSocket = require("ws");
const { TwitchEventSub } = require("../services/twitch-eventsub");

const SYNC_DELAY_MS = 800;
const RETRY_MS = 10000;
const NEED_RELOGIN = "Нужно заново войти в Twitch на вкладке «Twitch»: программа получит разрешение на награды";

function createRewards(ctx) {
    const { auth } = ctx;
    const events = new EventEmitter();
    const eventSub = new TwitchEventSub({ WebSocket, helix: auth.helix, getAuth: auth.getAuth });
    const consumers = [];

    let manageable = null;  // Map id → { id, title, cost, enabled }; null — ещё не загружены
    let timer = null;
    let running = false;
    let rerun = false;
    let error = "";
    let shuttingDown = false;

    const canManage = () => auth.hasScope(auth.SCOPES.redemptionsManage);
    const canRead = () => auth.hasScope(auth.SCOPES.redemptionsRead);

    function register(consumer) {
        consumers.push(consumer);
    }

    eventSub.on("redemption", (redemption) => {
        for (const c of consumers) {
            try {
                c.onRedemption?.(redemption);
            } catch (e) {
                console.error("Обработка покупки награды:", e);
            }
        }
    });
    eventSub.on("status", () => {
        events.emit("status");
        schedule();
    });

    /* ---------- какие награды включить ---------- */

    function wanted() {
        if (!manageable) return new Map();
        const map = new Map([...manageable.keys()].map((id) => [id, false]));
        const ready = !shuttingDown && eventSub.state === "connected";
        for (const c of consumers) c.applyWanted?.(map, ready);
        return map;
    }

    function status() {
        const list = manageable ? [...manageable.values()] : [];
        return {
            loaded: Boolean(manageable),
            manageScope: canManage(),
            total: list.length,
            enabled: list.filter((r) => r.enabled).length,
            enabledTitles: list.filter((r) => r.enabled).map((r) => r.title),
            error
        };
    }

    /** Запланировать сверку наград (несколько изменений подряд — одна сверка). */
    function schedule(delayMs = SYNC_DELAY_MS) {
        if (shuttingDown) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            sync().catch((e) => console.error("Награды:", e?.message || e));
        }, delayMs);
    }

    async function sync() {
        if (!auth.loggedIn || !canManage()) return;
        if (running) {
            rerun = true;
            return;
        }
        running = true;
        const before = JSON.stringify(status());
        try {
            if (!manageable) {
                const list = await eventSub.getManageableRewards();
                manageable = new Map(list.map((r) => [r.id, r]));
            }
            let failed = "";
            for (const [id, want] of wanted()) {
                const reward = manageable.get(id);
                if (!reward || reward.enabled === want) continue;
                try {
                    await eventSub.setRewardEnabled(id, want);
                    reward.enabled = want;
                    console.log(`Награда «${reward.title}» ${want ? "включена" : "выключена"}`);
                } catch (e) {
                    // 404 — награду удалили в панели Twitch.
                    if (e.status === 404) manageable.delete(id);
                    else failed = `Не удалось ${want ? "включить" : "выключить"} «${reward.title}»: ${e.message}`;
                }
            }
            error = failed;
            if (failed) schedule(RETRY_MS);
        } catch (e) {
            error = `Не удалось получить награды программы: ${e?.message || e}`;
            schedule(RETRY_MS);
        } finally {
            running = false;
            if (JSON.stringify(status()) !== before) events.emit("status");
            if (rerun) {
                rerun = false;
                schedule(0);
            }
        }
    }

    /** Выключает все награды программы (не дольше timeoutMs): перед выходом из программы или аккаунта. */
    async function disableAll(timeoutMs = 3000) {
        clearTimeout(timer);
        if (!auth.loggedIn || !manageable) return;
        const enabled = [...manageable.entries()].filter(([, r]) => r.enabled);
        if (!enabled.length) return;
        await Promise.race([
            Promise.all(enabled.map(([id, r]) => eventSub.setRewardEnabled(id, false)
                .then(() => { r.enabled = false; })
                .catch((e) => console.error(`Не удалось выключить «${r.title}»:`, e?.message || e)))),
            new Promise((resolve) => setTimeout(resolve, timeoutMs))
        ]);
    }

    /* ---------- подключение EventSub ---------- */

    /** Запускает или останавливает EventSub по потребностям функций программы. */
    function syncConnection() {
        const needed = auth.loggedIn && consumers.some((c) => c.needsEventSub());
        if (needed) {
            if (!eventSub.running) eventSub.start().catch((e) => console.error("EventSub:", e));
        } else if (eventSub.running || eventSub.state !== "off") {
            eventSub.stop();
        }
        events.emit("status");
        schedule();
    }

    /** После входа или выхода: другой токен — другие разрешения и награды. */
    function reset() {
        eventSub.stop();
        manageable = null;
        syncConnection();
    }

    /* ---------- для окна настроек ---------- */

    /** Создать награду от имени программы (только такими Twitch даёт управлять). */
    async function createReward({ title, cost, ...options }) {
        const cleanTitle = String(title || "").trim().slice(0, 45);
        const cleanCost = Math.floor(Number(cost) || 0);
        if (!cleanTitle) return { success: false, error: "Введите название награды" };
        if (cleanCost < 1) return { success: false, error: "Цена — от 1 балла" };
        if (!auth.loggedIn) return { success: false, error: "Сначала войдите в Twitch на вкладке «Twitch»" };
        if (!canManage()) return { success: false, needsRelogin: true, error: NEED_RELOGIN };
        try {
            const reward = await eventSub.createReward({ title: cleanTitle, cost: cleanCost, ...options });
            if (!manageable) manageable = new Map();
            manageable.set(reward.id, reward);
            schedule();
            return { success: true, reward };
        } catch (e) {
            return { success: false, error: e?.message || String(e) };
        }
    }

    /** Все награды канала (для выбора в правилах реакций). */
    async function listRewards() {
        if (!auth.loggedIn) return { success: false, error: "Сначала войдите в Twitch на вкладке «Twitch»" };
        if (!canRead() || !canManage()) return { success: false, needsRelogin: true, error: NEED_RELOGIN };
        try {
            const rewards = await eventSub.getRewards();
            manageable = new Map(rewards.filter((r) => r.manageable).map((r) => [r.id, r]));
            schedule();
            return { success: true, rewards };
        } catch (e) {
            return {
                success: false,
                error: e?.status === 403
                    ? "Twitch не отдаёт награды: баллы канала есть только у компаньонов и партнёров"
                    : (e?.message || String(e))
            };
        }
    }

    return {
        on: (name, listener) => events.on(name, listener),
        register,
        schedule,
        syncConnection,
        reset,
        disableAll,
        createReward,
        listRewards,
        status,
        /** Закрытие программы: больше ничего не включаем. */
        beginShutdown() { shuttingDown = true; clearTimeout(timer); },
        stop: () => eventSub.stop(),
        isManageable: (id) => Boolean(id && manageable?.has(id)),
        isEnabled: (id) => Boolean(manageable?.get(id)?.enabled),
        hasEnabled: () => Boolean(manageable && [...manageable.values()].some((r) => r.enabled)),
        updateRedemption: (rewardId, redemptionId, state) => eventSub.updateRedemption(rewardId, redemptionId, state),
        get eventSubStatus() { return eventSub.getStatus(); },
        get eventSubConnected() { return eventSub.state === "connected"; },
        get shuttingDown() { return shuttingDown; },
        get canRead() { return canRead(); },
        get canManage() { return canManage(); }
    };
}

module.exports = { createRewards };
