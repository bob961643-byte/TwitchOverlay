/* =========================
   ПРОФИЛИ ЧАТА
   Профиль — сохранённый набор настроек чата на экране.
   Результат любой операции приходит событием profiles-result.
========================= */
(() => {
    const api = window.electronAPI;
    if (!api?.getProfiles) return;

    const MAIN_PROFILE = "Основной профиль";
    const listEl = document.getElementById("profilesList");
    const activeEl = document.getElementById("activeProfileDescription");

    function button(text, onClick, disabled = false) {
        const b = document.createElement("button");
        b.className = "small-button";
        b.textContent = text;
        b.disabled = disabled;
        if (!disabled) b.addEventListener("click", onClick);
        return b;
    }

    function render(data) {
        if (!data) return;
        activeEl.textContent = data.activeProfile || MAIN_PROFILE;
        listEl.textContent = "";

        for (const name of Object.keys(data.profiles || {})) {
            const active = name === data.activeProfile;

            const title = document.createElement("div");
            title.className = "profile-name";
            title.textContent = name;
            const info = document.createElement("div");
            info.className = "profile-info";
            info.textContent = active ? "Используется сейчас" : "Профиль Overlay";
            const text = document.createElement("div");
            text.append(title, info);

            const actions = document.createElement("div");
            actions.className = "profile-actions";
            actions.append(
                button(active ? "Активен" : "Выбрать", () => api.selectProfile(name), active),
                button("Переименовать", async () => {
                    const next = await window.askText("Новое название профиля:", name);
                    if (next) api.renameProfile(name, next);
                })
            );
            if (name !== MAIN_PROFILE) {
                actions.append(button("Удалить", () => {
                    if (confirm(`Удалить профиль "${name}"?`)) api.deleteProfile(name);
                }));
            }

            const row = document.createElement("div");
            row.className = "profile";
            row.append(text, actions);
            listEl.append(row);
        }
    }

    document.getElementById("createProfileButton").addEventListener("click", async () => {
        const name = await window.askText("Название нового профиля:");
        if (name) api.createProfile(name);
    });
    document.getElementById("saveCurrentProfileButton").addEventListener("click", () => api.updateCurrentProfile());

    api.onProfilesResult((result) => {
        if (!result?.success) {
            window.showToast?.(result?.error || "Ошибка профиля");
            return;
        }
        render(result.profiles);
        window.showToast?.("Профили обновлены");
    });
    api.getProfiles().then(render).catch(console.error);
})();
