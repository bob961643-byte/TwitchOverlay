/* =========================
   VEADOTUBE MINI
========================= */
(() => {
    const api = window.electronAPI;
    if (!api?.getVeadoStatus) return;

    const el = (id) => document.getElementById(id);
    const statusEl = el("veadoStatus");
    const enabledEl = el("veadoEnabled");
    const statesListEl = el("veadoStatesList");
    const refreshEl = el("veadoRefresh");
    const rewardsStatusEl = el("veadoRewardsStatus");
    const rewardsHintEl = el("veadoRewardsHint");
    const reloginEl = el("veadoRelogin");
    const loadRewardsEl = el("veadoLoadRewards");
    const rulesEl = el("veadoRules");
    const rulesEmptyEl = el("veadoRulesEmpty");
    const addRuleEl = el("veadoAddRule");
    const obsStatusEl = el("veadoObsStatus");
    const obsSourceEl = el("veadoObsSource");
    const obsSourceHintEl = el("veadoObsSourceHint");
    const obsSourcesRefreshEl = el("veadoObsSourcesRefresh");
    const handNameEl = el("veadoHandImageName");
    const pickHandEl = el("veadoPickHand");
    const resetHandEl = el("veadoResetHand");
    const headOffsetEl = el("veadoHeadOffset");
    const headOffsetValueEl = el("veadoHeadOffsetValue");
    const feetOffsetEl = el("veadoFeetOffset");
    const feetOffsetValueEl = el("veadoFeetOffsetValue");
    let obsSources = null;

    // Ползунки «Где голова» / «Где ноги»: 0–60% высоты аватара.
    const offsetSliders = [
        { input: headOffsetEl, value: headOffsetValueEl, key: "headOffset", fallback: 0.1 },
        { input: feetOffsetEl, value: feetOffsetValueEl, key: "feetOffset", fallback: 0.04 }
    ];

    function showOffset(slider, percent) {
        slider.input.value = String(percent);
        slider.input.style.setProperty("--value", `${(percent / 60) * 100}%`);
        slider.value.textContent = `${percent}%`;
    }

    function renderHandSettings() {
        const custom = settings.handImage || "";
        handNameEl.textContent = custom ? custom.split(/[\\/]/).pop() : "Встроенная рука";
        handNameEl.title = custom;
        resetHandEl.hidden = !custom;
        offsetSliders.forEach((slider) => {
            if (!slider.input || document.activeElement === slider.input) return;
            showOffset(slider, Math.round((settings[slider.key] ?? slider.fallback) * 100));
        });
    }

    /* ---------- предметы для бросков ---------- */
    const throwItemsEl = el("veadoThrowItems");
    const addThrowItemsEl = el("veadoAddThrowItems");

    function renderThrowItems() {
        if (!throwItemsEl) return;
        throwItemsEl.textContent = "";
        (status?.throwItems || [])
            .filter((item) => item.id !== "random")
            .forEach((item) => {
                const chip = document.createElement("span");
                chip.className = "veado-item-chip";
                chip.append(document.createTextNode(item.label));
                if (item.custom) {
                    const remove = document.createElement("button");
                    remove.textContent = "✕";
                    remove.title = "Убрать картинку";
                    remove.addEventListener("click", async () => {
                        const result = await api.removeVeadoThrowItem(item.id.slice("custom:".length));
                        if (result?.success) applyServerItems(result.status);
                    });
                    chip.append(remove);
                }
                throwItemsEl.append(chip);
            });
    }

    // Свои картинки меняет main.js — берём оттуда список и реакции.
    function applyServerItems(next) {
        settings.customItems = next.settings.customItems;
        settings.rules.forEach((rule) => {
            const fresh = next.settings.rules.find((r) => r.id === rule.id);
            if (fresh) rule.throwItem = fresh.throwItem;
        });
        renderStatus(next);
    }

    addThrowItemsEl?.addEventListener("click", async () => {
        const result = await api.addVeadoThrowItems();
        if (result?.success) applyServerItems(result.status);
    });

    pickHandEl?.addEventListener("click", async () => {
        const result = await api.pickVeadoHandImage();
        if (result?.success) {
            settings.handImage = result.status.settings.handImage;
            renderHandSettings();
        }
    });

    resetHandEl?.addEventListener("click", () => {
        settings.handImage = "";
        scheduleSave();
        renderHandSettings();
    });

    offsetSliders.forEach((slider) => {
        slider.input?.addEventListener("input", () => {
            const percent = Number(slider.input.value) || 0;
            settings[slider.key] = percent / 100;
            showOffset(slider, percent);
            scheduleSave();
        });
    });

    const TRIGGERS = [
        { value: "reward", label: "Награда за баллы" },
        { value: "bits", label: "Биты" },
        { value: "sub", label: "Подписка" },
        { value: "giftsub", label: "Подарочные подписки" },
        { value: "raid", label: "Рейд" }
    ];
    const AMOUNT_LABELS = { bits: "от … битов", giftsub: "от … подписок", raid: "от … зрителей" };

    let status = null;
    let settings = { enabled: true, rules: [] };
    let rewards = null;
    let rewardsError = "";
    let saveTimer = null;

    const setDot = (target, color, text) => {
        if (!target) return;
        target.textContent = "";
        const dot = document.createElement("span");
        dot.className = "status-dot";
        dot.style.background = color;
        target.append(dot, document.createTextNode(text));
    };
    const GREEN = "#35c46a", ORANGE = "#d59c31", GREY = "#6b7280";

    const option = (value, label, selected) => {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = label;
        if (selected) o.selected = true;
        return o;
    };

    function scheduleSave() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(async () => {
            try {
                renderStatus(await api.setVeadoSettings(settings));
            } catch (error) {
                window.showToast?.("Не удалось сохранить реакции veadotube");
                console.error(error);
            }
        }, 300);
    }

    function renderStatus(next) {
        if (next) status = next;
        if (!status) return;
        const v = status.veadotube || {};

        enabledEl?.classList.toggle("on", settings.enabled);

        const queue = status.queueLength ? ` · в очереди ${status.queueLength}` : "";
        if (!settings.enabled) {
            setDot(statusEl, GREY, "Реакции выключены");
        } else if (v.connected) {
            const current = v.current ? ` · сейчас «${v.current}»` : "";
            setDot(statusEl, GREEN, `Подключено: ${v.instance?.name || "veadotube mini"} ${v.instance?.version || ""}${current}${queue}`);
        } else {
            setDot(statusEl, ORANGE, (v.error || "Поиск veadotube mini…") + queue);
        }

        const obs = status.obs || {};
        if (obs.connected) {
            setDot(obsStatusEl, GREEN, "OBS подключён");
            if (!obsSources) loadObsSources();
        } else {
            setDot(obsStatusEl, ORANGE, obs.error || "OBS не подключён — подключите его на странице OBS");
            obsSources = null;
        }
        renderObsSources();
        renderHandSettings();
        renderThrowItems();

        const states = v.states || [];
        statesListEl.textContent = states.length
            ? states.map((s) => s.name).join(", ")
            : (v.connected ? "Нет состояний" : "veadotube не подключён");
        if (v.connected && states.length < 2) {
            statesListEl.textContent += " — для смены состояний нужны ещё арты, а эффекты OBS работают и без них";
        }

        const usesRewards = settings.rules.some((r) => r.type === "reward");
        const needsRelogin = status.twitchLoggedIn && !status.redemptionsScope;
        reloginEl.hidden = !needsRelogin;

        if (!status.twitchLoggedIn) {
            setDot(rewardsStatusEl, ORANGE, "Войдите в Twitch");
        } else if (needsRelogin) {
            setDot(rewardsStatusEl, ORANGE, "Нужен повторный вход");
            rewardsHintEl.textContent = "Войдите в Twitch заново на вкладке «Twitch» — нужно разрешение на награды за баллы";
        } else if (!usesRewards) {
            setDot(rewardsStatusEl, GREY, "Не используется");
            rewardsHintEl.textContent = "Подключится, когда появится реакция на награду";
        } else {
            const es = status.eventSub || {};
            setDot(rewardsStatusEl, es.state === "connected" ? GREEN : ORANGE, es.message || "Ожидание…");
            rewardsHintEl.textContent = rewardsError || rewardSyncText();
        }

        renderRules();
    }

    // Что сейчас с наградами программы: сколько включено и что не управляется.
    function rewardSyncText() {
        const sync = status?.rewardSync || {};
        const parts = [];
        if (sync.loaded && sync.total) {
            parts.push(sync.enabled
                ? `Включены: ${sync.enabledTitles.join(", ")}. Остальные награды программы выключены, пока их реакция не может сработать`
                : "Награды программы выключены: реакции сейчас не могут сработать");
        } else {
            parts.push("Создавайте награды кнопкой «+ Создать» в реакции — программа включает их, только пока реакция может сработать");
        }
        // Награды из панели Twitch программа выключать не может.
        const foreign = settings.rules
            .filter((r) => r.type === "reward" && r.rewardId)
            .map((r) => (rewards || []).find((x) => x.id === r.rewardId))
            .filter((r) => r && !r.manageable)
            .map((r) => `«${r.title}»`);
        if (foreign.length) {
            parts.push(`${[...new Set(foreign)].join(", ")} созданы в панели Twitch — их программа не выключает`);
        }
        if (sync.error) parts.push(sync.error);
        return parts.join(". ");
    }

    let creatingRewardFor = null;

    // Форма «название + цена» для создания награды прямо из реакции.
    function createRewardForm(rule) {
        const wrap = document.createElement("div");
        wrap.className = "veado-create-reward";
        const name = document.createElement("input");
        name.className = "input reward-name";
        name.placeholder = "Название новой награды";
        name.maxLength = 45;
        const cost = document.createElement("input");
        cost.className = "input reward-cost";
        cost.type = "number";
        cost.min = "1";
        cost.placeholder = "Цена";
        cost.title = "Цена в баллах канала";
        cost.value = "100";
        const create = document.createElement("button");
        create.className = "small-button";
        create.textContent = "Создать";
        const cancel = document.createElement("button");
        cancel.className = "small-button";
        cancel.textContent = "Отмена";

        create.addEventListener("click", async () => {
            create.disabled = true;
            create.textContent = "Создаю…";
            const result = await api.createVeadoReward(name.value, Number(cost.value)).catch((e) => ({ success: false, error: e?.message }));
            if (!result?.success) {
                create.disabled = false;
                create.textContent = "Создать";
                window.showToast?.(result?.error || "Не удалось создать награду");
                return;
            }
            rule.rewardId = result.reward.id;
            rule.rewardTitle = result.reward.title;
            creatingRewardFor = null;
            rewards = [...(rewards || []), result.reward].sort((a, b) => a.cost - b.cost);
            scheduleSave();
            document.activeElement?.blur?.();
            renderRules();
            window.showToast?.(`Награда «${result.reward.title}» создана`);
        });
        cancel.addEventListener("click", () => {
            creatingRewardFor = null;
            document.activeElement?.blur?.();
            renderRules();
        });

        [name, cost].forEach((input) => input.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !create.disabled) create.click();
            if (e.key === "Escape") cancel.click();
        }));

        wrap.append(name, cost, create, cancel);
        setTimeout(() => name.focus(), 0);
        return wrap;
    }

    function renderRules() {
        // Не перерисовываем строку, пока в ней что-то редактируют.
        const active = document.activeElement;
        if (rulesEl.contains(active) && (active.tagName === "INPUT" || active.tagName === "SELECT")) return;

        const states = status?.veadotube?.states || [];
        rulesEl.textContent = "";
        rulesEmptyEl.textContent = settings.rules.length ? "" : "Реакций пока нет";

        settings.rules.forEach((rule, index) => {
            const row = document.createElement("div");
            row.className = "veado-rule";

            const type = document.createElement("select");
            type.className = "select";
            TRIGGERS.forEach((t) => type.append(option(t.value, t.label, t.value === rule.type)));
            type.addEventListener("change", () => {
                rule.type = type.value;
                if (rule.type !== "reward") { rule.rewardId = ""; rule.rewardTitle = ""; }
                scheduleSave();
                renderRules();
                if (rule.type === "reward" && !rewards) loadRewards();
            });

            let target;
            let createForm = null;
            if (rule.type === "reward") {
                target = document.createElement("div");
                target.className = "veado-reward-cell";
                const select = document.createElement("select");
                select.className = "select";
                select.append(option("", rewards ? "Выберите награду" : "Награды не загружены", !rule.rewardId));
                const list = rewards || [];
                if (rule.rewardId && !list.some((r) => r.id === rule.rewardId)) {
                    select.append(option(rule.rewardId, rule.rewardTitle || "Сохранённая награда", true));
                }
                // Программа включает и выключает только свои награды — помечаем их.
                list.forEach((r) => select.append(option(
                    r.id,
                    `${r.title} · ${r.cost}${r.manageable ? "" : " · из панели Twitch"}`,
                    r.id === rule.rewardId
                )));
                select.addEventListener("change", () => {
                    rule.rewardId = select.value;
                    rule.rewardTitle = (rewards || []).find((r) => r.id === select.value)?.title || "";
                    scheduleSave();
                    renderStatus();
                });

                const createButton = document.createElement("button");
                createButton.className = "small-button";
                createButton.textContent = "+ Создать";
                createButton.title = "Создать новую награду за баллы для этой реакции";
                const isOpen = creatingRewardFor === rule.id;
                createButton.disabled = isOpen;
                createButton.addEventListener("click", () => {
                    creatingRewardFor = rule.id;
                    renderRules();
                });
                target.append(select, createButton);
                if (isOpen) createForm = createRewardForm(rule);
            } else if (rule.type === "sub") {
                target = document.createElement("div");
                target.className = "setting-description";
                target.textContent = "Новая подписка или продление";
            } else {
                target = document.createElement("input");
                target.className = "input";
                target.type = "number";
                target.min = "0";
                target.placeholder = AMOUNT_LABELS[rule.type];
                target.title = AMOUNT_LABELS[rule.type];
                target.value = rule.minAmount ? String(rule.minAmount) : "";
                target.addEventListener("input", () => {
                    rule.minAmount = Math.max(0, Math.floor(Number(target.value) || 0));
                    scheduleSave();
                });
            }

            // Ячейка эффекта: сам эффект и, для броска, выбор предмета под ним.
            const effectCell = document.createElement("div");
            effectCell.className = "veado-effect-cell";
            const effect = document.createElement("select");
            effect.className = "select";
            effect.append(option("", "Без эффекта OBS", !rule.effect));
            (status?.effects || []).forEach((e) => effect.append(option(e.id, e.label, e.id === rule.effect)));
            effect.addEventListener("change", () => {
                rule.effect = effect.value;
                if (!rule.throwItem) rule.throwItem = "random";
                scheduleSave();
                renderRules();
            });
            effectCell.append(effect);

            const effectSpec = (status?.effects || []).find((e) => e.id === rule.effect);
            if (effectSpec?.item) {
                const itemSelect = document.createElement("select");
                itemSelect.className = "select";
                itemSelect.title = "Что бросить";
                const items = status?.throwItems || [{ id: "random", label: "Случайный предмет" }];
                const current = rule.throwItem || "random";
                if (!items.some((i) => i.id === current)) itemSelect.append(option(current, "Удалённая картинка", true));
                items.forEach((i) => itemSelect.append(option(i.id, i.custom ? `${i.label} (своя)` : i.label, i.id === current)));
                itemSelect.addEventListener("change", () => { rule.throwItem = itemSelect.value; scheduleSave(); });
                effectCell.append(itemSelect);
            }

            const state = document.createElement("select");
            state.className = "select";
            state.append(option("", "Без смены состояния", !rule.state));
            if (rule.state && !states.some((s) => s.id === rule.state)) {
                state.append(option(rule.state, `${rule.state} (нет в veadotube)`, true));
            }
            states.forEach((s) => state.append(option(s.id, s.name, s.id === rule.state)));
            state.addEventListener("change", () => { rule.state = state.value; scheduleSave(); });

            const durationWrap = document.createElement("label");
            durationWrap.className = "veado-duration";
            const duration = document.createElement("input");
            duration.className = "input";
            duration.type = "number";
            duration.min = "1";
            duration.max = "600";
            duration.value = String(rule.durationSec);
            duration.addEventListener("input", () => {
                rule.durationSec = Math.max(1, Math.min(600, Number(duration.value) || 1));
                scheduleSave();
            });
            durationWrap.append(duration, document.createTextNode("сек"));

            const test = document.createElement("button");
            test.className = "small-button";
            test.textContent = "Проверить";
            test.addEventListener("click", async () => {
                const result = await api.testVeadoReaction(rule.state, rule.effect, rule.durationSec, rule.throwItem);
                if (!result?.success) window.showToast?.(result?.error || "Не удалось запустить реакцию");
            });

            const remove = document.createElement("button");
            remove.className = "small-button veado-remove";
            remove.textContent = "✕";
            remove.title = "Удалить реакцию";
            remove.addEventListener("click", () => {
                settings.rules.splice(index, 1);
                scheduleSave();
                renderRules();
            });

            const buttons = document.createElement("div");
            buttons.className = "veado-rule-buttons";
            buttons.append(test, remove);

            row.append(type, target, effectCell, state, durationWrap, buttons);
            if (createForm) row.append(createForm);
            rulesEl.append(row);
        });
    }

    async function loadRewards() {
        rewardsError = "";
        const result = await api.getVeadoRewards().catch((e) => ({ success: false, error: e?.message }));
        if (result?.success) {
            rewards = result.rewards;
            if (!rewards.length) rewardsError = "На канале нет своих наград за баллы";
        } else {
            rewardsError = result?.error || "Не удалось загрузить награды";
        }
        renderStatus();
    }

    enabledEl?.addEventListener("click", () => {
        settings.enabled = !settings.enabled;
        scheduleSave();
        renderStatus();
    });

    refreshEl?.addEventListener("click", async () => {
        const result = await api.refreshVeadoStates();
        if (!result?.success) window.showToast?.(result?.error || "veadotube не ответил");
        renderStatus(result?.status);
    });

    loadRewardsEl?.addEventListener("click", loadRewards);

    // Вход в Twitch — только на вкладке «Twitch».
    reloginEl?.addEventListener("click", () => window.showPage?.("twitch"));

    function renderObsSources() {
        if (!obsSourceEl || document.activeElement === obsSourceEl) return;
        obsSourceEl.textContent = "";
        const list = obsSources?.sources || [];
        obsSourceEl.append(option("", list.length ? "Выберите источник" : "Источники не загружены", !settings.obsSource));
        if (settings.obsSource && !list.some((s) => s.name === settings.obsSource)) {
            obsSourceEl.append(option(settings.obsSource, `${settings.obsSource}${obsSources ? " (нет в сцене)" : ""}`, true));
        }
        list.forEach((s) => obsSourceEl.append(option(s.name, s.name, s.name === settings.obsSource)));
        obsSourceHintEl.textContent = obsSources?.sceneName
            ? `Источник с veadotube в сцене «${obsSources.sceneName}»`
            : "Источник с veadotube в текущей сцене OBS";
    }

    async function loadObsSources() {
        const result = await api.listObsSources().catch((e) => ({ success: false, error: e?.message }));
        if (result?.success) {
            obsSources = { sceneName: result.sceneName, sources: result.sources };
            // Если источник ещё не выбран, подбираем тот, в названии которого есть «veado».
            if (!settings.obsSource) {
                const guess = result.sources.find((s) => /veado/i.test(s.name));
                if (guess) { settings.obsSource = guess.name; scheduleSave(); }
            }
        } else {
            obsSources = null;
            if (obsSourceHintEl) obsSourceHintEl.textContent = result?.error || "Не удалось получить источники OBS";
        }
        renderObsSources();
    }

    obsSourceEl?.addEventListener("change", () => {
        settings.obsSource = obsSourceEl.value;
        scheduleSave();
    });

    obsSourcesRefreshEl?.addEventListener("click", loadObsSources);

    addRuleEl?.addEventListener("click", () => {
        settings.rules.push({ id: window.crypto?.randomUUID?.() || String(Date.now()), type: "reward", rewardId: "", rewardTitle: "", minAmount: 0, state: "", effect: "shake", durationSec: 3 });
        scheduleSave();
        renderRules();
        if (!rewards) loadRewards();
    });

    // Награды подгружаем, когда открывают страницу.
    window.addEventListener("page-shown", (e) => {
        if (e.detail !== "veadotube") return;
        if (!rewards && status?.redemptionsScope) loadRewards();
        api.getVeadoStatus().then(renderStatus).catch(() => {});
    });

    api.onVeadoStatus(renderStatus);
    api.onTwitchLoginSuccess?.(() => { rewards = null; api.getVeadoStatus().then(renderStatus); });

    api.getVeadoStatus().then((initial) => {
        settings = JSON.parse(JSON.stringify(initial.settings || settings));
        renderStatus(initial);
    }).catch((error) => console.error("veadotube:", error));
})();
