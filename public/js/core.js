window.showToast = (message) => {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(
        () => toast.classList.remove("show"),
        2200
    );
};

/* =========================
   NAVIGATION
   Слева — разделы, сверху — вкладки раздела. Страница — <section id="page-…">.
   window.showPage("followers") открывает нужную страницу; при открытии
   страницы приходит событие "page-shown" (detail — id страницы).
========================= */

const NAV_SECTIONS = {
    general: [["general", "Основные"], ["appearance", "Оформление"], ["hotkeys", "Горячие клавиши"]],
    chat: [["messages", "Сообщения"], ["emotes", "Эмодзи"], ["profiles", "Профили"]],
    twitch: [["twitch", "Аккаунт и чат"], ["followers", "Фолловеры"]],
    obs: [["obs", "OBS"]],
    points: [["veadotube", "Реакции аватара"], ["music", "Заказ музыки"]],
    about: [["about", "О программе"]]
};

const navItems = document.querySelectorAll(".nav-item");
const subtabsEl = document.getElementById("subtabs");

function sectionOfPage(page) {
    return Object.keys(NAV_SECTIONS).find((section) => NAV_SECTIONS[section].some(([id]) => id === page));
}

function renderSubtabs(section, activePage) {
    const tabs = NAV_SECTIONS[section] || [];
    subtabsEl.textContent = "";
    subtabsEl.hidden = tabs.length < 2;
    for (const [id, title] of tabs) {
        const tab = document.createElement("button");
        tab.className = "subtab" + (id === activePage ? " active" : "");
        tab.textContent = title;
        tab.addEventListener("click", () => window.showPage(id));
        subtabsEl.append(tab);
    }
}

window.showPage = (page) => {
    const section = sectionOfPage(page);
    if (!section) return;
    navItems.forEach((nav) => nav.classList.toggle("active", nav.dataset.section === section));
    document.querySelectorAll(".page").forEach((el) => el.classList.toggle("active", el.id === "page-" + page));
    renderSubtabs(section, page);
    lastPageOfSection[section] = page;
    window.dispatchEvent(new CustomEvent("page-shown", { detail: page }));
};

// Раздел открывается на той вкладке, где его оставили.
const lastPageOfSection = {};

navItems.forEach((item) => {
    item.addEventListener("click", () => {
        const section = item.dataset.section;
        window.showPage(lastPageOfSection[section] || NAV_SECTIONS[section][0][0]);
    });
});

window.electronAPI?.onOpenPage?.((page) => window.showPage(page));
window.showPage("general");


/* =========================
   SWITCHES
========================= */

document
    .querySelectorAll(".switch")
    .forEach((switchElement) => {

        if (
            switchElement.dataset.managed === "true" ||
            (switchElement.id && switchElement.id.startsWith("general"))
        ) {
            return;
        }

        switchElement.addEventListener(
            "click",
            () => {
                switchElement.classList.toggle("on");
            }
        );

    });


/* =========================
   CHECKBOXES
========================= */

document
    .querySelectorAll(".checkbox")
    .forEach((checkbox) => {

        checkbox.addEventListener(
            "click",
            () => {
                checkbox.classList.toggle("checked");
            }
        );

    });



/* =========================
   SAVE ALL SETTINGS
========================= */

const saveButton =
    document.getElementById("saveButton");

if (saveButton) {
    saveButton.addEventListener(
        "click",
        () => {
            sendGeneralSettings();
            sendOverlaySettings();
            sendAppearanceSettings();
            window.electronAPI?.setHotkeys?.(hotkeyState);
            window.electronAPI?.updateCurrentProfile?.();
            window.showToast("Настройки сохранены");
        }
    );
}

document.getElementById("minimizeButton")?.addEventListener("click", () => window.electronAPI?.minimize?.());
document.getElementById("maximizeButton")?.addEventListener("click", () => window.electronAPI?.maximize?.());
document.getElementById("closeButton")?.addEventListener("click", () => window.electronAPI?.close?.());

/* =========================
   ОКНО ВВОДА ТЕКСТА
   Замена prompt(), который в Electron не работает.
   askText("Вопрос", "значение") → Promise<строка или "" при отмене>.
========================= */

window.askText = (question, value = "") => new Promise((resolve) => {
    const dialog = document.getElementById("askDialog");
    const form = document.getElementById("askForm");
    const input = document.getElementById("askInput");
    const cancel = document.getElementById("askCancel");
    document.getElementById("askQuestion").textContent = question;
    input.value = value;
    dialog.hidden = false;
    input.focus();
    input.select();

    const close = (result) => {
        dialog.hidden = true;
        form.removeEventListener("submit", onSubmit);
        cancel.removeEventListener("click", onCancel);
        input.removeEventListener("keydown", onKey);
        resolve(result);
    };
    const onSubmit = (e) => {
        e.preventDefault();
        close(input.value.trim());
    };
    const onCancel = () => close("");
    const onKey = (e) => { if (e.key === "Escape") close(""); };
    form.addEventListener("submit", onSubmit);
    cancel.addEventListener("click", onCancel);
    input.addEventListener("keydown", onKey);
});
