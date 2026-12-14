/* =========================
   ЗАКАЗ МУЗЫКИ
========================= */
(() => {
    const api = window.electronAPI;
    if (!api?.getMusicState) return;

    const el = (id) => document.getElementById(id);
    let state = null;
    let localPos = 0;
    let localAt = 0;

    const fmt = (s) => {
        s = Math.max(0, Math.floor(s || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    const timeFmt = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });

    function setDot(target, color, text) {
        target.textContent = "";
        const dot = document.createElement("span");
        dot.className = "status-dot";
        dot.style.background = color;
        target.append(dot, document.createTextNode(text));
    }

    function setCover(node, url) {
        node.style.backgroundImage = url ? `url("${String(url).replace(/["\\]/g, "")}")` : "";
    }

    function button(text, title, onClick, cls = "") {
        const b = document.createElement("button");
        b.className = `small-button ${cls}`.trim();
        b.textContent = text;
        if (title) b.title = title;
        b.addEventListener("click", onClick);
        return b;
    }

    function trackName(i) {
        return `${i.artist ? i.artist + " — " : ""}${i.title}`;
    }

    // Почему награда сейчас выключена.
    function rewardReason(s) {
        const st = s.settings;
        if (!st.rewardId) return { color: "#7f8590", text: "Награда не создана" };
        if (!st.enabled) return { color: "#7f8590", text: "Заказы выключены" };
        if (!s.twitchLoggedIn) return { color: "#f39c12", text: "Войдите в Twitch (вкладка «Twitch»)" };
        if (!s.manageScope) return { color: "#f39c12", text: "Войдите в Twitch заново (вкладка «Twitch»)" };
        if (s.eventSubState !== "connected") return { color: "#f39c12", text: "Подключение к Twitch…" };
        if (!s.playerReady) return { color: "#f39c12", text: "Нет плеера — награда скрыта" };
        if (!st.youtube && !st.soundcloud && !(st.yandex && s.yandex.connected)) return { color: "#f39c12", text: "Нет доступных источников" };
        return s.rewardEnabled ? { color: "#2ecc71", text: "Награда включена" } : { color: "#f39c12", text: "Включаю награду…" };
    }

    function render(next) {
        if (next) {
            state = { ...state, ...next };
            localPos = state.current?.position || 0;
            localAt = Date.now();
        }
        if (!state) return;
        const st = state.settings;
        const cur = state.current;

        // Сейчас играет
        setCover(el("musicCover"), cur?.cover);
        el("musicTitle").textContent = cur ? cur.title : "Ничего не играет";
        el("musicArtist").textContent = cur
            ? [cur.artist || ({ youtube: "YouTube", soundcloud: "SoundCloud" }[cur.source] || ""), cur.own ? "свой трек" : cur.user ? `заказ от ${cur.user}` : ""].filter(Boolean).join(" · ")
            : state.queue.length ? "Нажмите «Играть»" : "Заказы появятся в очереди ниже";
        el("musicPlay").textContent = state.playing ? "⏸ Пауза" : "▶ Играть";
        el("musicSkip").disabled = !cur;
        if (document.activeElement !== el("musicVolume")) el("musicVolume").value = st.volume;
        el("musicVolumeValue").textContent = `${st.volume}%`;
        renderProgress();

        // Плеер
        if (!st.enabled) setDot(el("musicPlayerStatus"), "#7f8590", "Заказы выключены");
        else if (state.playerReady) setDot(el("musicPlayerStatus"), "#2ecc71", st.output === "app" ? "Плеер в программе" : "Плеер OBS подключён");
        else setDot(el("musicPlayerStatus"), "#f39c12", st.output === "app" ? "Плеер запускается…" : "Плеер OBS не подключён");
        el("musicPlayerHint").textContent = state.error
            ? `Последняя ошибка: ${state.error}`
            : st.enabled && !state.playerReady && st.output === "obs"
                ? `Добавьте в OBS источник «Браузер» с адресом ${state.widgetUrl}`
                : "";
        el("musicPlayerHintRow").hidden = !el("musicPlayerHint").textContent;

        // Очередь
        const q = el("musicQueue");
        q.textContent = "";
        if (!state.queue.length) {
            const empty = document.createElement("div");
            empty.className = "followers-empty";
            empty.textContent = "Очередь пуста";
            q.append(empty);
        }
        state.queue.forEach((item, index) => {
            const row = document.createElement("div");
            row.className = "music-item";
            const num = document.createElement("div");
            num.className = "music-item-num";
            num.textContent = index + 1;
            const cover = document.createElement("div");
            cover.className = "music-item-cover";
            setCover(cover, item.cover);
            const info = document.createElement("div");
            info.style.minWidth = "0";
            const name = document.createElement("div");
            name.className = "followers-name";
            name.textContent = trackName(item);
            const meta = document.createElement("div");
            meta.className = "followers-detail";
            meta.textContent = [
                ({ youtube: "YouTube", soundcloud: "SoundCloud" })[item.source] || "Яндекс Музыка",
                item.duration ? fmt(item.duration) : "",
                item.own ? "свой трек" : `от ${item.user || "зрителя"}`
            ].filter(Boolean).join(" · ");
            info.append(name, meta);

            const actions = document.createElement("div");
            actions.className = "music-item-actions";
            actions.append(
                button("↑", "Выше", () => api.moveMusic(item.id, -1)),
                button("↓", "Ниже", () => api.moveMusic(item.id, 1)),
                button("Убрать", item.own ? "Убрать из очереди" : "Убрать и вернуть баллы", () => api.removeMusic(item.id))
            );
            actions.append(button("Бан трека", "Убрать, вернуть баллы и больше не принимать этот трек", () => {
                if (confirm(`Запретить «${trackName(item)}»?`)) api.removeMusic(item.id, "track");
            }, "music-danger"));
            if (!item.own && item.userLogin) {
                actions.append(button("Бан зрителя", "Убрать все заказы зрителя с возвратом баллов и запретить ему заказывать", () => {
                    if (confirm(`Запретить ${item.user} заказывать музыку? Все его заказы уберутся из очереди`)) api.removeMusic(item.id, "user");
                }, "music-danger"));
            }
            row.append(num, cover, info, actions);
            q.append(row);
        });
        el("musicClear").disabled = !state.queue.length;

        // Заказы и награда
        el("musicEnabled").classList.toggle("on", st.enabled);
        el("musicYoutube").classList.toggle("on", st.youtube);
        el("musicSoundcloud").classList.toggle("on", st.soundcloud);
        el("musicYandexOrders").classList.toggle("on", st.yandex);
        const reason = rewardReason(state);
        setDot(el("musicRewardStatus"), reason.color, reason.text);
        el("musicRewardCreateRow").hidden = Boolean(st.rewardId && state.rewardManageable);
        el("musicRewardHint").textContent = st.rewardId
            ? `Награда «${st.rewardTitle || "заказ музыки"}». Она включается сама, только когда заказ может сыграть: есть связь с Twitch и подключён плеер`
            : "Сначала создайте награду ниже";
        for (const [id, value] of [["musicMaxDuration", st.maxDurationSec], ["musicPerUser", st.perUserLimit], ["musicQueueLimit", st.queueLimit], ["musicOutput", st.output]]) {
            const select = el(id);
            if (document.activeElement === select) continue;
            if (![...select.options].some((o) => o.value === String(value))) select.append(new Option(String(value), String(value)));
            select.value = String(value);
        }

        // Яндекс
        el("musicYandexLabel").textContent = state.yandex.connected ? `Подключена: ${state.yandex.login}` : "Не подключена";
        el("musicYandexLogin").hidden = state.yandex.connected;
        el("musicYandexLogout").hidden = !state.yandex.connected;

        // Виджет
        el("musicWidgetUrl").textContent = state.widgetUrl || "";
        el("musicWShowRequester").classList.toggle("on", st.widget.showRequester !== false);
        el("musicWShowProgress").classList.toggle("on", st.widget.showProgress !== false);
        el("musicWShowNext").classList.toggle("on", st.widget.showNext !== false);
        el("musicWHideIdle").classList.toggle("on", st.widget.hideWhenIdle !== false);

        // Чёрный список — не трогаем, пока его редактируют.
        if (document.activeElement !== el("musicBanUsers")) el("musicBanUsers").value = state.bans.users.join("\n");
        if (document.activeElement !== el("musicBanTracks")) el("musicBanTracks").value = state.bans.tracks.join("\n");

        // Банворды — список не трогаем, пока его редактируют.
        el("musicBwEnabled").classList.toggle("on", st.banwords.enabled);
        el("musicBwLyrics").classList.toggle("on", st.banwords.checkLyrics);
        el("musicBwStrict").classList.toggle("on", st.banwords.rejectUnknown);
        if (document.activeElement !== el("musicBwList")) el("musicBwList").value = st.banwords.list;

        // Журнал
        const log = el("musicLog");
        log.textContent = "";
        if (!state.log.length) {
            const empty = document.createElement("div");
            empty.className = "followers-empty";
            empty.textContent = "Заказов пока не было";
            log.append(empty);
        }
        state.log.slice(0, 40).forEach((entry) => {
            const row = document.createElement("div");
            row.className = "music-log-row";
            const mark = document.createElement("span");
            mark.className = entry.accepted ? "ok" : "bad";
            mark.textContent = entry.accepted ? "✓" : "✕";
            const text = document.createElement("div");
            text.className = "music-log-text";
            const who = document.createElement("span");
            who.textContent = entry.own ? "вы: " : `${entry.user || "зритель"}: `;
            text.append(who, document.createTextNode(entry.accepted ? entry.text : `${entry.input} — ${entry.text}`));
            text.title = `${entry.input}\n${entry.text}`;
            const time = document.createElement("span");
            time.className = "followers-time";
            time.textContent = timeFmt.format(entry.at);
            row.append(mark, text, time);
            log.append(row);
        });
    }

    function renderProgress() {
        const cur = state?.current;
        const dur = cur?.duration || 0;
        const pos = cur ? Math.min(dur || Infinity, localPos + (state.playing && cur.status === "playing" ? (Date.now() - localAt) / 1000 : 0)) : 0;
        el("musicBar").style.width = cur && dur ? `${Math.min(100, (pos / dur) * 100)}%` : "0";
        el("musicPos").textContent = cur ? fmt(pos) : "";
        el("musicDur").textContent = cur && dur ? fmt(dur) : "";
    }

    async function refresh() {
        render(await api.getMusicState().catch(() => null));
    }

    const set = async (patch) => render(await api.setMusicSettings(patch).then(() => api.getMusicState()));
    const toggle = (id, key) => el(id).addEventListener("click", () => set({ [key]: !el(id).classList.contains("on") }));
    const toggleWidget = (id, key) => el(id).addEventListener("click", () => set({ widget: { [key]: !el(id).classList.contains("on") } }));

    toggle("musicEnabled", "enabled");
    toggle("musicYoutube", "youtube");
    toggle("musicSoundcloud", "soundcloud");
    toggle("musicYandexOrders", "yandex");
    toggleWidget("musicWShowRequester", "showRequester");
    toggleWidget("musicWShowProgress", "showProgress");
    toggleWidget("musicWShowNext", "showNext");
    toggleWidget("musicWHideIdle", "hideWhenIdle");
    const toggleBanwords = (id, key) => el(id).addEventListener("click", () => set({ banwords: { [key]: !el(id).classList.contains("on") } }));
    toggleBanwords("musicBwEnabled", "enabled");
    toggleBanwords("musicBwLyrics", "checkLyrics");
    toggleBanwords("musicBwStrict", "rejectUnknown");
    el("musicBwSave").addEventListener("click", async () => {
        await set({ banwords: { list: el("musicBwList").value } });
        window.showToast?.("Список банвордов сохранён");
    });
    el("musicBwDefault").addEventListener("click", async () => {
        if (!confirm("Заменить список стандартным? Ваши добавленные слова пропадут.")) return;
        await set({ banwords: { list: state?.defaultBanwords || "" } });
        window.showToast?.("Стандартный список восстановлен");
    });
    el("musicMaxDuration").addEventListener("change", (e) => set({ maxDurationSec: Number(e.target.value) }));
    el("musicPerUser").addEventListener("change", (e) => set({ perUserLimit: Number(e.target.value) }));
    el("musicQueueLimit").addEventListener("change", (e) => set({ queueLimit: Number(e.target.value) }));
    el("musicOutput").addEventListener("change", (e) => set({ output: e.target.value }));

    el("musicPlay").addEventListener("click", () => api.playMusic(!state?.playing));
    el("musicSkip").addEventListener("click", () => api.skipMusic());
    let volumeTimer = null;
    el("musicVolume").addEventListener("input", (e) => {
        el("musicVolumeValue").textContent = `${e.target.value}%`;
        clearTimeout(volumeTimer);
        volumeTimer = setTimeout(() => api.setMusicVolume(Number(e.target.value)), 120);
    });

    async function addOwn() {
        const input = el("musicAddInput").value.trim();
        if (!input) return;
        el("musicAddButton").disabled = true;
        const result = await api.addMusic(input).catch((e) => ({ success: false, error: e?.message }));
        el("musicAddButton").disabled = false;
        if (result?.success) el("musicAddInput").value = "";
        else window.showToast?.(result?.error || "Не удалось добавить трек");
    }
    el("musicAddButton").addEventListener("click", addOwn);
    el("musicAddInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addOwn(); });
    el("musicClear").addEventListener("click", () => {
        if (confirm("Очистить очередь? Зрителям вернутся баллы за их заказы.")) api.clearMusicQueue();
    });

    el("musicRewardCreate").addEventListener("click", async () => {
        const b = el("musicRewardCreate");
        b.disabled = true;
        b.textContent = "Создаю…";
        const result = await api.createMusicReward(el("musicRewardTitle").value, Number(el("musicRewardCost").value))
            .catch((e) => ({ success: false, error: e?.message }));
        b.disabled = false;
        b.textContent = "Создать награду";
        if (result?.success) {
            window.showToast?.(`Награда «${result.reward.title}» создана`);
            if (!state?.settings.enabled) await set({ enabled: true });
            refresh();
        } else {
            window.showToast?.(result?.error || "Не удалось создать награду");
        }
    });

    el("musicYandexLogin").addEventListener("click", async () => {
        const result = await api.yandexLogin().catch((e) => ({ success: false, error: e?.message }));
        if (result?.success) window.showToast?.(`Яндекс Музыка подключена: ${result.login}`);
        else if (result?.error && result.error !== "Вход отменён") window.showToast?.(result.error);
        refresh();
    });
    el("musicYandexLogout").addEventListener("click", async () => {
        await api.yandexLogout();
        refresh();
    });

    function copy(text) {
        navigator.clipboard?.writeText(text).then(
            () => window.showToast?.("Адрес скопирован"),
            () => window.showToast?.(text)
        );
    }
    el("musicCopyUrl").addEventListener("click", () => copy(state?.widgetUrl || ""));
    el("musicCopyTestUrl").addEventListener("click", () => copy(`${state?.widgetUrl || ""}?test=1`));

    el("musicBansSave").addEventListener("click", async () => {
        await set({ bans: { users: el("musicBanUsers").value.split("\n"), tracks: el("musicBanTracks").value.split("\n") } });
        window.showToast?.("Чёрный список сохранён");
    });

    api.onMusicState(() => refresh());
    window.addEventListener("page-shown", (e) => { if (e.detail === "music") refresh(); });
    // Прогресс текущего трека и статус награды.
    setInterval(() => {
        if (!state) return;
        renderProgress();
    }, 1000);
    setInterval(() => {
        if (document.getElementById("page-music")?.classList.contains("active")) refresh();
    }, 5000);
    refresh();
})();
