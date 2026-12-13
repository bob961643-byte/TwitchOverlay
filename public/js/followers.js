/* =========================
   ФОЛЛОВЕРЫ
========================= */
(() => {
    const api = window.electronAPI;
    if (!api?.getFollowersStatus) return;

    const el = (id) => document.getElementById(id);
    const statusEl = el("followersStatus");
    const statusTextEl = el("followersStatusText");
    const enabledEl = el("followersEnabled");
    const notifyEl = el("followersNotify");
    const totalEl = el("followersTotal");
    const lastCheckEl = el("followersLastCheck");
    const reloginEl = el("followersRelogin");
    const checkEl = el("followersCheck");
    const filterEl = el("followersFilter");
    const searchEl = el("followersSearch");
    const clearEl = el("followersClear");
    const eventsEl = el("followersEvents");
    // Счётчик новых событий показываем на разделе «Twitch» в меню.
    const navEl = document.querySelector('.nav-item[data-section="twitch"]');
    const pageOpen = () => document.getElementById("page-followers")?.classList.contains("active");

    const DEFAULT_TEXT = "При каждом запуске программа сравнивает список фолловеров с прошлым и показывает, кто подписался и кто отписался";
    let status = null;
    let filter = "all";
    let seenCount = null;

    function setDot(target, color, text) {
        target.textContent = "";
        const dot = document.createElement("span");
        dot.className = "status-dot";
        dot.style.background = color;
        target.append(dot, document.createTextNode(text));
    }

    const timeFmt = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
    const dayFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });

    function dayLabel(ts) {
        const d = new Date(ts).toDateString();
        if (d === new Date().toDateString()) return "Сегодня";
        if (d === new Date(Date.now() - 86400000).toDateString()) return "Вчера";
        return dayFmt.format(ts);
    }

    function plural(n, one, few, many) {
        const m10 = n % 10, m100 = n % 100;
        if (m10 === 1 && m100 !== 11) return one;
        if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
        return many;
    }

    // Сколько человек был фолловером.
    function duration(fromIso, to) {
        const from = Date.parse(fromIso);
        if (!from) return "";
        const days = Math.max(0, Math.floor((to - from) / 86400000));
        if (days < 1) return "меньше дня";
        if (days < 31) return `${days} ${plural(days, "день", "дня", "дней")}`;
        const months = Math.floor(days / 30.44);
        if (months < 12) return `${months} ${plural(months, "месяц", "месяца", "месяцев")}`;
        const years = Math.floor(days / 365.25);
        return `${years} ${plural(years, "год", "года", "лет")}`;
    }

    function ago(ts) {
        const min = Math.round((Date.now() - ts) / 60000);
        if (min < 1) return "только что";
        if (min < 60) return `${min} мин назад`;
        return `${dayLabel(ts).toLowerCase()} в ${timeFmt.format(ts)}`;
    }

    function renderEvents() {
        const events = status?.events || [];
        const q = searchEl.value.trim().toLowerCase();
        const list = events.filter((e) =>
            (filter === "all" || e.type === filter) &&
            (!q || (e.name || "").toLowerCase().includes(q) || (e.login || "").toLowerCase().includes(q))
        );
        eventsEl.textContent = "";
        clearEl.disabled = !events.length;

        if (!list.length) {
            const empty = document.createElement("div");
            empty.className = "followers-empty";
            empty.textContent = events.length
                ? "Ничего не найдено"
                : status?.total == null
                    ? "Первая проверка запомнит текущих фолловеров. Кто подпишется или отпишется после неё — появится здесь"
                    : "Пока никто не подписался и не отписался";
            eventsEl.append(empty);
            return;
        }

        let lastDay = "";
        for (const e of list.slice(0, 500)) {
            const day = dayLabel(e.at);
            if (day !== lastDay) {
                const header = document.createElement("div");
                header.className = "followers-day";
                header.textContent = day;
                eventsEl.append(header);
                lastDay = day;
            }

            const row = document.createElement("div");
            row.className = `followers-event ${e.type}`;

            const badge = document.createElement("div");
            badge.className = "followers-badge";
            badge.textContent = e.type === "follow" ? "+" : "−";

            const info = document.createElement("div");
            info.style.minWidth = "0";
            const name = document.createElement("div");
            name.className = "followers-name";
            name.textContent = e.name || e.login || e.id;
            if (e.login && e.login.toLowerCase() !== (e.name || "").toLowerCase()) {
                const login = document.createElement("span");
                login.className = "followers-login";
                login.textContent = e.login;
                name.append(login);
            }
            const detail = document.createElement("div");
            detail.className = "followers-detail";
            if (e.type === "follow") {
                detail.textContent = "Подписался";
            } else {
                const was = duration(e.followedAt, e.at);
                const parts = [e.gone ? "Пропал: аккаунт удалён или заблокирован Twitch" : "Отписался"];
                if (was) parts.push(`был фолловером ${was}`);
                detail.textContent = parts.join(" · ");
            }
            info.append(name, detail);

            row.append(badge, info);
            eventsEl.append(row);
        }
    }

    function render(next) {
        if (next) status = { ...status, ...next };
        if (!status) return;
        const s = status.settings || {};
        enabledEl.classList.toggle("on", s.enabled !== false);
        notifyEl.classList.toggle("on", s.notify !== false);

        const needLogin = status.state === "no-scope" || (status.loggedIn && status.hasScope === false);
        reloginEl.hidden = !needLogin;

        if (status.state === "disabled") setDot(statusEl, "#7f8590", "Выключено");
        else if (status.loggedIn === false || status.state === "no-auth") setDot(statusEl, "#f39c12", "Войдите в Twitch");
        else if (needLogin) setDot(statusEl, "#f39c12", "Нужен повторный вход");
        else if (status.state === "checking") setDot(statusEl, "#f39c12", "Проверка…");
        else if (status.state === "error") setDot(statusEl, "#e74c3c", "Ошибка");
        else if (status.state === "ok") setDot(statusEl, "#2ecc71", "Работает");
        else setDot(statusEl, "#7f8590", "Ожидание…");

        statusTextEl.textContent = needLogin
            ? "Войдите в Twitch заново на вкладке «Twitch» — нужно разрешение на чтение списка фолловеров"
            : status.loggedIn === false
                ? "Войдите в Twitch на вкладке Twitch"
                : status.message || DEFAULT_TEXT;

        totalEl.textContent = status.total == null ? "Фолловеров: —" : `Фолловеров: ${status.total.toLocaleString("ru-RU")}`;
        const parts = [status.lastCheck ? `Проверено ${ago(status.lastCheck)}` : "Ещё не проверялось"];
        lastCheckEl.textContent = parts.join(" · ");
        checkEl.disabled = status.state === "checking";

        // Счётчик новых событий на пункте меню, пока вкладка закрыта.
        const count = (status.events || []).length;
        if (seenCount == null || seenCount > count || pageOpen()) seenCount = count;
        updateBadge(count - seenCount);

        renderEvents();
    }

    function updateBadge(n) {
        if (!navEl) return;
        let badge = navEl.querySelector(".followers-nav-badge");
        if (n <= 0) { badge?.remove(); return; }
        if (!badge) {
            badge = document.createElement("span");
            badge.className = "followers-nav-badge";
            navEl.append(badge);
        }
        badge.textContent = n > 99 ? "99+" : String(n);
    }

    async function refresh() {
        render(await api.getFollowersStatus().catch(() => null));
    }

    enabledEl.addEventListener("click", async () => {
        render(await api.setFollowersSettings({ enabled: !enabledEl.classList.contains("on") }));
    });
    notifyEl.addEventListener("click", async () => {
        render(await api.setFollowersSettings({ notify: !notifyEl.classList.contains("on") }));
    });
    checkEl.addEventListener("click", async () => {
        checkEl.disabled = true;
        const result = await api.checkFollowers().catch((e) => ({ success: false, error: e?.message }));
        await refresh();
        if (!result?.success) window.showToast?.(result?.error || "Не удалось проверить фолловеров");
        else if (!result.events?.length) window.showToast?.("Изменений нет");
    });
    // Вход в Twitch — только на вкладке «Twitch».
    reloginEl?.addEventListener("click", () => window.showPage?.("twitch"));
    clearEl.addEventListener("click", async () => {
        if (!confirm("Очистить историю подписок и отписок? Список текущих фолловеров останется.")) return;
        await api.clearFollowersHistory();
        await refresh();
    });
    filterEl.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-filter]");
        if (!button) return;
        filter = button.dataset.filter;
        filterEl.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === button));
        renderEvents();
    });
    searchEl.addEventListener("input", renderEvents);

    window.addEventListener("page-shown", (e) => {
        if (e.detail !== "followers") return;
        seenCount = (status?.events || []).length;
        updateBadge(0);
        refresh();
    });
    api.onFollowersStatus((next) => render(next));
    api.onTwitchLoginSuccess?.(() => refresh());

    // «Проверено N мин назад» — обновляем раз в минуту.
    setInterval(() => status && render(), 60000);
    refresh();
})();
