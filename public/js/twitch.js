/* =========================
   TWITCH: АККАУНТ И ЧАТ
   Вход в Twitch есть только здесь. Остальные страницы, которым нужен
   вход, показывают кнопку «Открыть вход», ведущую сюда.
========================= */
(() => {
    const api = window.electronAPI;
    if (!api) return;
    const el = (id) => document.getElementById(id);

    const twitchStatus = el("twitchStatus");
    const loginButton = el("twitchLogin");
    const logoutButton = el("twitchLogout");
    const loginHint = el("twitchLoginHint");
    const codeRow = el("twitchCodeRow");
    const codeEl = el("twitchCode");
    const scopesRow = el("twitchScopesRow");
    const scopesText = el("twitchScopesText");

    const chatStatus = el("chatStatus");
    const chatEnabled = el("twitchChatEnabled");
    const connectChatButton = el("connectChatButton");
    const channelMode = el("chatChannelMode");
    const otherChannel = el("otherChatChannel");

    // Для чего нужно каждое разрешение — чтобы объяснить, зачем входить заново.
    const SCOPE_PURPOSE = {
        "chat:read": "чат",
        "chat:edit": "чат",
        "channel:read:redemptions": "награды за баллы",
        "channel:manage:redemptions": "награды за баллы",
        "moderator:read:followers": "фолловеры"
    };

    function setStatus(target, ok, text) {
        if (!target) return;
        target.innerHTML = '<span class="status-dot"></span>';
        target.append(document.createTextNode(text));
        target.querySelector(".status-dot").style.background = ok ? "#35c46a" : "#d59c31";
    }

    /* ---------- аккаунт ---------- */

    async function refreshAccount() {
        let s;
        try {
            s = await api.getTwitchSessionStatus();
        } catch {
            setStatus(twitchStatus, false, "Ошибка проверки");
            return;
        }
        const ok = Boolean(s?.connected);
        const saved = Boolean(s?.sessionPresent);

        if (ok) setStatus(twitchStatus, true, `Вход выполнен: ${s.username || "Twitch"}`);
        else if (saved && s?.sessionState === "unavailable") setStatus(twitchStatus, false, `Вход сохранён${s.username ? `: ${s.username}` : ""} (Twitch недоступен)`);
        else if (s?.sessionState === "invalid") setStatus(twitchStatus, false, "Вход истёк — войдите снова");
        else setStatus(twitchStatus, false, "Вход не выполнен");

        const missing = [...new Set((s?.missingScopes || []).map((scope) => SCOPE_PURPOSE[scope] || scope))];
        scopesRow.hidden = !ok || !missing.length;
        scopesText.textContent = `Для функций «${missing.join("», «")}» войдите заново и подтвердите доступ`;

        loginButton.hidden = ok && !missing.length;
        loginButton.textContent = saved ? "Войти заново" : "Войти через Twitch";
        logoutButton.hidden = !saved;
        loginHint.textContent = ok
            ? "Этот вход используют чат, награды за баллы, фолловеры и заказ музыки"
            : "Откроется страница Twitch: введите там код и подтвердите доступ";

        // Чату нужен действующий вход; сохранённый вход без связи с Twitch не подходит.
        connectChatButton.disabled = !ok;
    }

    loginButton.addEventListener("click", () => api.twitchLogin());
    logoutButton.addEventListener("click", () => {
        if (confirm("Выйти из Twitch? Чат отключится, награды программы выключатся.")) api.twitchLogout();
    });
    el("twitchCodeCopy").addEventListener("click", () => {
        navigator.clipboard?.writeText(codeEl.textContent).then(() => window.showToast?.("Код скопирован"));
    });

    api.onTwitchLoginStarted?.((data) => {
        if (!data?.userCode) return;
        codeEl.textContent = data.userCode;
        codeRow.hidden = false;
        window.showPage?.("twitch");
    });
    api.onTwitchLoginSuccess?.(() => {
        codeRow.hidden = true;
        window.showToast?.("Вход в Twitch выполнен");
        refreshAccount();
    });
    api.onTwitchLoginError?.((message) => {
        codeRow.hidden = true;
        window.showToast?.(message || "Не удалось войти в Twitch");
    });
    api.onTwitchLoggedOut?.(() => refreshAccount());
    api.onTwitchSessionRestored?.(() => refreshAccount());

    /* ---------- чат ---------- */

    function updateChannelMode() {
        otherChannel.style.display = channelMode.value === "other" ? "inline-block" : "none";
    }
    channelMode.addEventListener("change", updateChannelMode);
    updateChannelMode();

    connectChatButton.addEventListener("click", async () => {
        let channel = null;
        if (channelMode.value === "other") {
            channel = otherChannel.value.trim().replace(/^#/, "").toLowerCase();
            if (!channel) {
                window.showToast?.("Введите название Twitch-канала");
                return;
            }
        }
        connectChatButton.disabled = true;
        try {
            const result = await api.connectTwitchChat(channel);
            if (!result?.success) window.showToast?.(result?.error || "Не удалось подключить чат");
        } catch (error) {
            window.showToast?.(error?.message || "Ошибка подключения к Twitch-чату");
        } finally {
            connectChatButton.disabled = false;
        }
    });

    chatEnabled.addEventListener("click", async () => {
        chatEnabled.classList.toggle("on");
        if (!chatEnabled.classList.contains("on")) {
            await api.disconnectTwitchChat();
            return;
        }
        const result = await api.connectTwitchChat();
        if (!result?.success) {
            chatEnabled.classList.remove("on");
            window.showToast?.(result?.error || "Не удалось подключить чат");
        }
    });

    el("twitchTest").addEventListener("click", async () => {
        const channel = channelMode.value === "other" ? otherChannel.value : "";
        const result = await api.checkTwitchChannel(channel);
        if (!result?.success) window.showToast?.(result?.error || "Не удалось проверить канал");
        else if (!result.found) window.showToast?.("Такого канала нет");
        else window.showToast?.(`Канал найден: ${result.displayName || result.username}`);
    });

    // «Последние сообщения» — короткая лента, чтобы видеть, что чат работает.
    const messagesEl = el("chatMessages");
    const MAX_MESSAGES = 30;
    api.onTwitchChatMessage?.((message) => {
        const row = document.createElement("div");
        row.className = "chat-message";
        const name = document.createElement("b");
        name.textContent = `${message.username}: `;
        name.style.color = message.color || "";
        row.append(name, document.createTextNode(message.message || ""));
        messagesEl.prepend(row);
        while (messagesEl.children.length > MAX_MESSAGES) messagesEl.lastChild.remove();
    });

    api.onTwitchChatConnected?.((data) => {
        setStatus(chatStatus, true, `Подключено: ${data?.channel || "канал"}`);
        connectChatButton.textContent = "Переподключить чат";
    });
    api.onTwitchChatDisconnected?.(() => {
        setStatus(chatStatus, false, "Не подключено");
        connectChatButton.textContent = "Подключить чат";
    });

    /* ---------- окно чата поверх экрана ---------- */

    el("launchOverlayButton").addEventListener("click", () => api.openOverlay());
    el("editOverlayButton").addEventListener("click", () => api.editOverlay());
    el("closeOverlayButton").addEventListener("click", () => api.closeOverlay());

    window.addEventListener("page-shown", (e) => { if (e.detail === "twitch") refreshAccount(); });
    refreshAccount();
})();
