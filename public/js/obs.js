/* =========================
   OBS WEBSOCKET
========================= */
(() => {
    const api = window.electronAPI;
    if (!api?.getObsSettings) return;

    const statusEl = document.getElementById("obsStatus");
    const connectEl = document.getElementById("obsConnectButton");
    const hostEl = document.getElementById("obsHost");
    const portEl = document.getElementById("obsPort");
    const passwordEl = document.getElementById("obsPassword");
    const clearPasswordEl = document.getElementById("obsClearPassword");
    let current = null;

    function renderSaved(settings) {
        if (!settings) return;
        hostEl.value = settings.host || "127.0.0.1";
        portEl.value = String(settings.port || 4455);
        clearPasswordEl.hidden = !settings.hasPassword;
        passwordEl.placeholder = settings.hasPassword ? "Пароль сохранён" : "Пароль WebSocket";
    }

    function renderStatus(status) {
        current = status || current;
        if (!current) return;
        const dot = document.createElement("span");
        dot.className = "status-dot";
        let text;
        if (current.connected) {
            dot.style.background = "#35c46a";
            text = `Подключено: ${current.host}:${current.port}`;
        } else if (current.connecting) {
            text = "Подключение…";
        } else if (current.error) {
            text = current.error;
        } else {
            dot.style.background = "#6b7280";
            text = "Не подключено";
        }
        statusEl.textContent = "";
        statusEl.append(dot, document.createTextNode(text));
        connectEl.textContent = current.connected || current.connecting ? "Отключить" : "Подключить";
    }

    function saveFields() {
        const password = passwordEl.value;
        api.setObsSettings({ host: hostEl.value, port: Number(portEl.value), password });
        if (password) {
            passwordEl.value = "";
            passwordEl.placeholder = "Пароль сохранён";
            clearPasswordEl.hidden = false;
        }
    }

    [hostEl, portEl, passwordEl].forEach((input) => input.addEventListener("change", saveFields));

    clearPasswordEl.addEventListener("click", () => {
        api.setObsSettings({ host: hostEl.value, port: Number(portEl.value), clearPassword: true });
        passwordEl.value = "";
        passwordEl.placeholder = "Пароль WebSocket";
        clearPasswordEl.hidden = true;
    });

    connectEl.addEventListener("click", async () => {
        if (current?.connected || current?.connecting) {
            renderStatus((await api.disconnectObs())?.status);
            return;
        }
        saveFields();
        renderStatus((await api.connectObs())?.status);
    });

    api.onObsStatus(renderStatus);
    api.getObsSettings().then((settings) => {
        renderSaved(settings);
        renderStatus(settings.status);
    }).catch((error) => console.error("OBS:", error));
})();
