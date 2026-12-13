/* =========================
   СНЕГ ДЛЯ OBS (вкладка OBS → «Снег»)
   Ползунки меняют снег сразу; сохраняется в программе (src/main/snow.js).
========================= */
(() => {
    const api = window.electronAPI;
    if (!api?.getSnowSettings) return;

    const el = (id) => document.getElementById(id);
    const SLIDERS = ["amount", "size", "speed", "wind", "opacity"];
    const sliderId = (key) => "snow" + key[0].toUpperCase() + key.slice(1);
    let defaults = null;

    // Заливка ползунка (стиль .range берёт её из --value).
    function paint(input) {
        const min = Number(input.min), max = Number(input.max);
        input.style.setProperty("--value", `${((Number(input.value) - min) / (max - min)) * 100}%`);
    }

    function render(s) {
        if (!s) return;
        el("snowEnabled").classList.toggle("on", s.enabled);
        el("snowStyle").value = s.style;
        for (const key of SLIDERS) {
            const input = el(sliderId(key));
            if (document.activeElement !== input) input.value = String(s[key]);
            paint(input);
            el(sliderId(key) + "Value").textContent = String(s[key]);
        }
    }

    // Изменения копятся и уходят одним пакетом: ползунок не шлёт по 60 запросов в секунду.
    let pending = {};
    let sendTimer = null;
    const send = (patch, delay = 0) => {
        pending = { ...pending, ...patch };
        clearTimeout(sendTimer);
        sendTimer = setTimeout(() => {
            const next = pending;
            pending = {};
            api.setSnowSettings(next).then(render);
        }, delay);
    };

    el("snowEnabled").addEventListener("click", () => send({ enabled: !el("snowEnabled").classList.contains("on") }));
    el("snowStyle").addEventListener("change", (e) => send({ style: e.target.value }));
    for (const key of SLIDERS) {
        const input = el(sliderId(key));
        input.addEventListener("input", () => {
            el(sliderId(key) + "Value").textContent = input.value;
            paint(input);
            send({ [key]: Number(input.value) }, 80);
        });
    }
    el("snowReset").addEventListener("click", () => defaults && send(defaults));
    el("snowCopyUrl").addEventListener("click", () => {
        navigator.clipboard.writeText(el("snowUrl").value).then(() => window.showToast?.("Адрес скопирован"));
    });

    api.onSnowSettings(render);
    api.getSnowSettings().then((data) => {
        defaults = data.defaults;
        el("snowUrl").value = data.url;
        render(data.settings);
    }).catch(console.error);
})();
