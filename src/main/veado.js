/* =========================
   РЕАКЦИИ АВАТАРА (veadotube-settings.json)
   Награды за баллы, биты, подписки и рейды на время включают состояние
   аватара в veadotube mini и/или проигрывают эффект с его источником в OBS.
   Реакции идут строго по одной, чтобы эффекты не накладывались.
========================= */

const { app, dialog, ipcMain } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const { VeadotubeClient } = require("../services/veadotube");
const { AvatarEffects, EFFECTS } = require("../services/avatar-effects");
const { computeWantedRewards } = require("../services/reward-sync");
const { dataPath, loadJson, saveJson } = require("./storage");

const FILE = dataPath("veadotube-settings.json");
const ROOT = path.join(__dirname, "..", "..");
const TRIGGER_TYPES = ["reward", "bits", "sub", "giftsub", "raid"];
const QUEUE_LIMIT = 20;
const GAP_MS = 400;
const IMAGE_FILTERS = [{ name: "Картинки", extensions: ["png", "gif", "webp", "jpg", "jpeg"] }];

// Готовые предметы для эффекта «Бросить предмет» (assets/items/<id>.png).
const BUILTIN_THROW_ITEMS = [
    { id: "tomato", label: "Помидор" },
    { id: "ball", label: "Мяч" },
    { id: "slipper", label: "Тапок" },
    { id: "fish", label: "Рыбка" },
    { id: "pillow", label: "Подушка" },
    { id: "heart", label: "Сердечко" }
];

/* ---------- проверка настроек ---------- */

// «random» — случайный из всех; «custom:<id>» — своя картинка из настроек.
function normalizeThrowItem(value) {
    const id = String(value || "random");
    if (id === "random" || id.startsWith("custom:")) return id;
    return BUILTIN_THROW_ITEMS.some((item) => item.id === id) ? id : "random";
}

function normalizeCustomItems(list) {
    if (!Array.isArray(list)) return [];
    return list
        .filter((item) => item && typeof item.path === "string" && item.path)
        .slice(0, 50)
        .map((item) => ({
            id: String(item.id || crypto.randomUUID()),
            name: String(item.name || path.parse(item.path).name).slice(0, 60),
            path: item.path
        }));
}

function normalizeRule(rule) {
    return {
        id: String(rule?.id || crypto.randomUUID()),
        type: TRIGGER_TYPES.includes(rule?.type) ? rule.type : "reward",
        rewardId: String(rule?.rewardId || ""),
        rewardTitle: String(rule?.rewardTitle || ""),
        // Порог: минимум битов, зрителей рейда или подарочных подписок.
        minAmount: Math.max(0, Math.floor(Number(rule?.minAmount) || 0)),
        // Состояние veadotube и/или эффект источника в OBS.
        state: String(rule?.state || ""),
        effect: EFFECTS[rule?.effect] ? rule.effect : "",
        throwItem: normalizeThrowItem(rule?.throwItem),
        durationSec: Math.max(1, Math.min(600, Number(rule?.durationSec) || 5))
    };
}

function normalizeSettings(s) {
    return {
        enabled: s?.enabled !== false,
        // Имя источника veadotube в сцене OBS, который анимируют эффекты.
        obsSource: String(s?.obsSource || ""),
        // Своя картинка руки (пусто — встроенная).
        handImage: String(s?.handImage || ""),
        // Где голова (доля высоты от верха) и ноги (доля от низа) аватара.
        headOffset: Math.max(0, Math.min(0.6, Number(s?.headOffset ?? 0.1) || 0)),
        feetOffset: Math.max(0, Math.min(0.6, Number(s?.feetOffset ?? 0.04) || 0)),
        customItems: normalizeCustomItems(s?.customItems),
        rules: Array.isArray(s?.rules) ? s.rules.slice(0, 100).map(normalizeRule) : []
    };
}

function createVeado(ctx) {
    const { obs, rewards } = ctx;
    const veadotube = new VeadotubeClient({ WebSocket, clientName: "Twitch Overlay" });
    let settings = normalizeSettings(loadJson(FILE, {}));

    const queue = [];
    let active = null;

    function save(next) {
        settings = normalizeSettings(next);
        saveJson(FILE, settings);
        sendStatus();
    }

    /* ---------- состояние для окна настроек ---------- */

    function status() {
        return {
            settings,
            throwItems: throwItemOptions(),
            veadotube: veadotube.getStatus(),
            obs: obs.client.getStatus(),
            effects: AvatarEffects.list(),
            queueLength: queue.length + (active ? 1 : 0),
            eventSub: rewards.eventSubStatus,
            twitchLoggedIn: ctx.auth.loggedIn,
            // Для наград нужны оба разрешения: чтение покупок и управление наградами.
            redemptionsScope: rewards.canRead && rewards.canManage,
            rewardSync: rewards.status()
        };
    }

    function sendStatus() {
        ctx.windows.send("veado-status", status());
    }

    veadotube.on("status", () => {
        sendStatus();
        rewards.schedule();
    });
    obs.client.on("status", () => {
        sendStatus();
        rewards.schedule();
    });
    rewards.on("status", sendStatus);

    /* ---------- награды ---------- */

    rewards.register({
        needsEventSub: () => settings.enabled && settings.rules.some((r) => r.type === "reward"),
        applyWanted(wanted, ready) {
            const mine = computeWantedRewards({
                manageableIds: wanted.keys(),
                rules: settings.rules,
                ready: ready && settings.enabled,
                obsReady: obs.connected && Boolean(settings.obsSource),
                veadoReady: veadotube.connected
            });
            for (const [id, on] of mine) if (on) wanted.set(id, true);
        },
        onRedemption(r) {
            trigger("reward", { rewardId: r.rewardId, label: `награда «${r.rewardTitle}» от ${r.userName}` });
        }
    });

    /** veadotube работает, только пока реакции включены. */
    function syncServices() {
        if (settings.enabled) veadotube.start();
        else veadotube.stop();
        rewards.syncConnection();
    }

    /* ---------- картинки руки и предметов ----------
       OBS читает картинку с диска, а в собранной программе assets лежат внутри
       app.asar — поэтому встроенные картинки копируем в папку данных. */

    function exportBundledImage(relativePath) {
        const target = path.join(app.getPath("userData"), relativePath);
        try {
            const source = fs.readFileSync(path.join(ROOT, "assets", relativePath));
            const current = fs.existsSync(target) ? fs.readFileSync(target) : null;
            if (!current || !current.equals(source)) {
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, source);
            }
            return target;
        } catch (error) {
            console.error(`Не удалось подготовить картинку ${relativePath}:`, error?.message || error);
            return "";
        }
    }

    function handImagePath() {
        const custom = settings.handImage;
        return custom && fs.existsSync(custom) ? custom : exportBundledImage("hand.png");
    }

    function throwItemImage(choice) {
        let id = normalizeThrowItem(choice);
        if (id === "random") {
            const pool = [
                ...BUILTIN_THROW_ITEMS.map((item) => item.id),
                ...settings.customItems.filter((item) => fs.existsSync(item.path)).map((item) => `custom:${item.id}`)
            ];
            id = pool[Math.floor(Math.random() * pool.length)];
        }
        if (id.startsWith("custom:")) {
            const custom = settings.customItems.find((item) => `custom:${item.id}` === id);
            if (custom && fs.existsSync(custom.path)) return custom.path;
            console.log("Своя картинка предмета не найдена, бросаем помидор");
            id = "tomato";
        }
        return exportBundledImage(path.join("items", `${id}.png`));
    }

    function throwItemOptions() {
        return [
            { id: "random", label: "Случайный предмет" },
            ...BUILTIN_THROW_ITEMS,
            ...settings.customItems.map((item) => ({ id: `custom:${item.id}`, label: item.name, custom: true }))
        ];
    }

    /* ---------- очередь реакций ---------- */

    function enqueue({ state = "", effect = "", throwItem = "random", durationSec = 5, label = "" }) {
        if (!state && !effect) return { success: false, error: "Выберите состояние аватара или эффект" };
        if (state && !veadotube.connected && (!effect || !obs.connected)) return { success: false, error: "veadotube mini не подключён" };
        if (!state && effect && !obs.connected) return { success: false, error: "OBS не подключён" };
        if (effect && !settings.obsSource) return { success: false, error: "Выберите источник аватара в OBS" };
        if (queue.length >= QUEUE_LIMIT) return { success: false, error: "Очередь реакций переполнена" };

        queue.push({ state, effect, throwItem, durationMs: Math.max(1, Number(durationSec) || 5) * 1000, label });
        sendStatus();
        processQueue();
        return { success: true };
    }

    async function processQueue() {
        if (active) return;
        while (queue.length) {
            active = queue.shift();
            sendStatus();
            const { state, effect, throwItem, durationMs, label } = active;
            try {
                const tasks = [];
                if (state) tasks.push(veadotube.holdState(state, durationMs));
                if (effect) {
                    const options = { headOffset: settings.headOffset, feetOffset: settings.feetOffset };
                    if (EFFECTS[effect]?.hand) options.handImage = handImagePath();
                    if (EFFECTS[effect]?.item) options.itemImage = throwItemImage(throwItem);
                    tasks.push(obs.effects.play(effect, durationMs, settings.obsSource, options).then((result) => {
                        if (!result.success) console.log(`OBS: эффект «${effect}» для «${label}» пропущен — ${result.error}`);
                    }));
                }
                await Promise.all(tasks);
            } catch (error) {
                console.error("Ошибка реакции аватара:", error?.message || error);
            }
            await new Promise((resolve) => setTimeout(resolve, GAP_MS));
        }
        active = null;
        sendStatus();
    }

    /** Из подходящих правил с порогом выбираем самое «дорогое». */
    function pickRule(type, amount, rewardId) {
        if (!settings.enabled) return null;
        const candidates = settings.rules.filter((rule) => {
            if (rule.type !== type || (!rule.state && !rule.effect)) return false;
            if (type === "reward") return rule.rewardId && rule.rewardId === rewardId;
            return amount >= rule.minAmount;
        });
        return candidates.sort((a, b) => b.minAmount - a.minAmount)[0] || null;
    }

    function trigger(type, { amount = 0, rewardId = "", label = "" } = {}) {
        const rule = pickRule(type, amount, rewardId);
        if (!rule) return;
        const result = enqueue({ ...rule, label });
        const what = [rule.state && `«${rule.state}»`, rule.effect && EFFECTS[rule.effect]?.label].filter(Boolean).join(" + ");
        if (result.success) console.log(`Реакция аватара: ${label} → ${what} на ${rule.durationSec} с`);
        else console.log(`Реакция аватара «${label}» пропущена — ${result.error}`);
    }

    /* ---------- события чата: биты, подписки, рейды ---------- */

    // «Таинственный» подарок на N подписок приходит одним submysterygift и
    // затем N отдельными subgift — реагируем один раз.
    const mysteryGifts = new Map();

    function onGiftSub(gifter, count, isMystery) {
        const key = String(gifter || "").toLowerCase();
        const now = Date.now();
        if (isMystery) {
            mysteryGifts.set(key, { until: now + 15000, left: count });
            trigger("giftsub", { amount: count, label: `${count} подарочных подписок от ${gifter}` });
            return;
        }
        const mystery = mysteryGifts.get(key);
        if (mystery && mystery.until > now && mystery.left > 0) {
            mystery.left--;
            return;
        }
        mysteryGifts.delete(key);
        trigger("giftsub", { amount: 1, label: `подарочная подписка от ${gifter}` });
    }

    function attachChatEvents(client) {
        client.on("cheer", (_channel, userstate) => {
            const bits = Number(userstate?.bits) || 0;
            const who = userstate?.["display-name"] || userstate?.username || "зрителя";
            trigger("bits", { amount: bits, label: `${bits} битов от ${who}` });
        });
        client.on("subscription", (_channel, username) => trigger("sub", { label: `подписка ${username}` }));
        client.on("resub", (_channel, username) => trigger("sub", { label: `продление подписки ${username}` }));
        client.on("subgift", (_channel, username) => onGiftSub(username, 1, false));
        client.on("submysterygift", (_channel, username, count) => onGiftSub(username, Number(count) || 1, true));
        client.on("raided", (_channel, username, viewers) => {
            const count = Number(viewers) || 0;
            trigger("raid", { amount: count, label: `рейд ${username} (${count} зрителей)` });
        });
    }

    /* ---------- IPC ---------- */

    ipcMain.handle("veado-get-status", status);

    ipcMain.handle("veado-set-settings", (_e, incoming) => {
        save(incoming);
        syncServices();
        return status();
    });

    ipcMain.handle("veado-refresh-states", async () => {
        try {
            await veadotube.refreshStates();
            return { success: true, status: status() };
        } catch (error) {
            return { success: false, error: error?.message || String(error), status: status() };
        }
    });

    ipcMain.handle("veado-test", (_e, { state, effect, throwItem, durationSec } = {}) => enqueue({
        state: String(state || ""),
        effect: EFFECTS[effect] ? effect : "",
        throwItem: normalizeThrowItem(throwItem),
        durationSec: Number(durationSec) || 3,
        label: "проверка"
    }));

    ipcMain.handle("veado-add-throw-items", async () => {
        const result = await dialog.showOpenDialog(ctx.windows.get(), {
            title: "Картинки предметов для бросков",
            properties: ["openFile", "multiSelections"],
            filters: IMAGE_FILTERS
        });
        if (result.canceled || !result.filePaths?.length) return { success: false, canceled: true };
        const added = result.filePaths
            .filter((file) => !settings.customItems.some((item) => item.path === file))
            .map((file) => ({ id: crypto.randomUUID(), name: path.parse(file).name, path: file }));
        save({ ...settings, customItems: [...settings.customItems, ...added] });
        return { success: true, status: status() };
    });

    ipcMain.handle("veado-remove-throw-item", (_e, id) => {
        const key = `custom:${id}`;
        save({
            ...settings,
            customItems: settings.customItems.filter((item) => item.id !== id),
            // Реакции, которые бросали эту картинку, теперь бросают случайный предмет.
            rules: settings.rules.map((rule) => (rule.throwItem === key ? { ...rule, throwItem: "random" } : rule))
        });
        return { success: true, status: status() };
    });

    ipcMain.handle("veado-pick-hand-image", async () => {
        const result = await dialog.showOpenDialog(ctx.windows.get(), {
            title: "Картинка руки",
            properties: ["openFile"],
            filters: IMAGE_FILTERS
        });
        if (result.canceled || !result.filePaths?.[0]) return { success: false, canceled: true };
        save({ ...settings, handImage: result.filePaths[0] });
        return { success: true, status: status() };
    });

    ipcMain.handle("veado-get-rewards", () => rewards.listRewards());
    ipcMain.handle("veado-create-reward", (_e, { title, cost } = {}) => rewards.createReward({ title, cost }));

    return {
        syncServices,
        sendStatus,
        attachChatEvents,
        stop: () => veadotube.stop()
    };
}

module.exports = { createVeado };
