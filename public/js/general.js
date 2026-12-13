/* =========================
   GENERAL SETTINGS
========================= */

const generalAutoStart =
    document.getElementById("generalAutoStart");

const generalCheckUpdates =
    document.getElementById("generalCheckUpdates");

const generalLanguage =
    document.getElementById("generalLanguage");

const generalAlwaysOnTop =
    document.getElementById("generalAlwaysOnTop");

const generalShowMessageTime =
    document.getElementById("generalShowMessageTime");

const generalHideEmptyMessages =
    document.getElementById("generalHideEmptyMessages");

const generalAutoBackgroundTheme =
    document.getElementById("generalAutoBackgroundTheme");

const generalBackgroundInterval =
    document.getElementById("generalBackgroundInterval");

let generalState = {
    autoStart: false,
    checkUpdates: true,
    language: "Русский",
    alwaysOnTop: true,
    showMessageTime: true,
    hideEmptyMessages: false,
    autoBackgroundTheme: true,
    backgroundCheckInterval: 1
};

function generalSwitchState(el, fallback) {
    return el
        ? el.classList.contains("on")
        : fallback;
}

function collectGeneralSettings() {
    return {
        autoStart:
            generalSwitchState(
                generalAutoStart,
                false
            ),

        checkUpdates:
            generalSwitchState(
                generalCheckUpdates,
                true
            ),

        language:
            generalLanguage?.value ||
            "Русский",

        alwaysOnTop:
            generalSwitchState(
                generalAlwaysOnTop,
                true
            ),

        showMessageTime:
            generalSwitchState(
                generalShowMessageTime,
                true
            ),

        hideEmptyMessages:
            generalSwitchState(
                generalHideEmptyMessages,
                false
            ),

        autoBackgroundTheme:
            generalSwitchState(
                generalAutoBackgroundTheme,
                true
            ),

        backgroundCheckInterval:
            Number(
                generalBackgroundInterval?.value
            ) || 1
    };
}

function applyGeneralTheme() {
    if (typeof appearanceState !== "undefined" && appearanceState.theme === "light") {
        document.body.classList.add("theme-light");
        return;
    }
    if (typeof appearanceState !== "undefined" && appearanceState.theme === "dark") {
        document.body.classList.remove("theme-light");
        return;
    }
    if (!generalState.autoBackgroundTheme) {
        document.body.classList.remove("theme-light");
        return;
    }
    const media = window.matchMedia("(prefers-color-scheme: light)");
    document.body.classList.toggle("theme-light", media.matches);
}

let backgroundThemeTimer = null;

function restartBackgroundThemeCheck() {

    if (backgroundThemeTimer) {
        clearInterval(backgroundThemeTimer);
        backgroundThemeTimer = null;
    }

    applyGeneralTheme();

    if (
        !generalState.autoBackgroundTheme
    ) {
        return;
    }

    const interval =
        Math.max(
            0.5,
            Number(
                generalState.backgroundCheckInterval
            ) || 1
        ) * 1000;

    backgroundThemeTimer =
        setInterval(
            applyGeneralTheme,
            interval
        );
}

const languageTexts = {
    "Русский": {
        "Twitch Overlay": "Twitch Overlay",
        "Настройки": "Настройки",
        "Общие": "Общие",
        "Внешний вид": "Внешний вид",
        "Сообщения": "Сообщения",
        "Эмодзи": "Эмодзи",
        "Профили": "Профили",
        "Горячие клавиши": "Горячие клавиши",
        "Twitch": "Twitch",
        "OBS": "OBS",
        "О программе": "О программе",
        "Сохранить настройки": "Сохранить настройки",
        "Основные": "Основные",
        "Запускать с Windows": "Запускать с Windows",
        "Проверять обновления при запуске": "Проверять обновления при запуске",
        "Язык интерфейса": "Язык интерфейса",
        "Поведение": "Поведение",
        "Поверх всех окон": "Поверх всех окон",
        "Показывать время сообщений": "Показывать время сообщений",
        "Скрывать пустые сообщения": "Скрывать пустые сообщения",
        "Автоопределение фона": "Автоопределение фона",
        "Автоматически подстраивать тему под фон": "Автоматически подстраивать тему под фон",
        "Интервал проверки фона": "Интервал проверки фона",
        "Прозрачность": "Прозрачность",
        "Прозрачность оверлея:": "Прозрачность оверлея:"
    },
    "English": {
        "Настройки": "Settings",
        "Общие": "General",
        "Внешний вид": "Appearance",
        "Сообщения": "Messages",
        "Эмодзи": "Emotes",
        "Профили": "Profiles",
        "Горячие клавиши": "Hotkeys",
        "О программе": "About",
        "Чат на экране": "On-screen chat",
        "Баллы канала": "Channel points",
        "Сохранить настройки": "Save settings",
        "Основные": "Basic",
        "Запускать с Windows": "Start with Windows",
        "Проверять обновления при запуске": "Check for updates on startup",
        "Язык интерфейса": "Interface language",
        "Поведение": "Behavior",
        "Поверх всех окон": "Always on top",
        "Показывать время сообщений": "Show message time",
        "Скрывать пустые сообщения": "Hide empty messages",
        "Автоопределение фона": "Background detection",
        "Автоматически подстраивать тему под фон": "Automatically adapt theme to background",
        "Интервал проверки фона": "Background check interval",
        "Прозрачность": "Transparency",
        "Прозрачность оверлея:": "Overlay opacity:",
        "Русский": "Russian",
        "English": "English",
        "Deutsch": "German",
        "Українська": "Ukrainian"
    },
    "Deutsch": {
        "Настройки": "Einstellungen",
        "Общие": "Allgemein",
        "Внешний вид": "Darstellung",
        "Сообщения": "Nachrichten",
        "Эмодзи": "Emotes",
        "Профили": "Profile",
        "Горячие клавиши": "Tastenkürzel",
        "О программе": "Über",
        "Чат на экране": "Chat auf dem Bildschirm",
        "Баллы канала": "Kanalpunkte",
        "Сохранить настройки": "Einstellungen speichern",
        "Основные": "Allgemein",
        "Запускать с Windows": "Mit Windows starten",
        "Проверять обновления при запуске": "Beim Start nach Updates suchen",
        "Язык интерфейса": "Oberflächensprache",
        "Поведение": "Verhalten",
        "Поверх всех окон": "Immer im Vordergrund",
        "Показывать время сообщений": "Nachrichtenzeit anzeigen",
        "Скрывать пустые сообщения": "Leere Nachrichten ausblenden",
        "Автоопределение фона": "Hintergrunderkennung",
        "Автоматически подстраивать тему под фон": "Design automatisch an Hintergrund anpassen",
        "Интервал проверки фона": "Prüfintervall",
        "Прозрачность": "Transparenz",
        "Прозрачность оверлея:": "Overlay-Transparenz:",
        "Русский": "Russisch",
        "English": "Englisch",
        "Deutsch": "Deutsch",
        "Українська": "Ukrainisch"
    },
    "Українська": {
        "Настройки": "Налаштування",
        "Общие": "Загальні",
        "Внешний вид": "Вигляд",
        "Сообщения": "Повідомлення",
        "Эмодзи": "Емодзі",
        "Профили": "Профілі",
        "Горячие клавиши": "Гарячі клавіші",
        "О программе": "Про програму",
        "Чат на экране": "Чат на екрані",
        "Баллы канала": "Бали каналу",
        "Сохранить настройки": "Зберегти налаштування",
        "Основные": "Основні",
        "Запускать с Windows": "Запускати з Windows",
        "Проверять обновления при запуске": "Перевіряти оновлення під час запуску",
        "Язык интерфейса": "Мова інтерфейсу",
        "Поведение": "Поведінка",
        "Поверх всех окон": "Поверх усіх вікон",
        "Показывать время сообщений": "Показувати час повідомлень",
        "Скрывать пустые сообщения": "Приховувати порожні повідомлення",
        "Автоопределение фона": "Автовизначення фону",
        "Автоматически подстраивать тему под фон": "Автоматично підлаштовувати тему під фон",
        "Интервал проверки фона": "Інтервал перевірки фону",
        "Прозрачность": "Прозорість",
        "Прозрачность оверлея:": "Прозорість оверлею:",
        "Русский": "Російська",
        "English": "Англійська",
        "Deutsch": "Німецька",
        "Українська": "Українська"
    }
};

function applyInterfaceLanguage(language) {

    const dictionary =
        languageTexts[language] ||
        languageTexts["Русский"];

    document.documentElement.lang =
        language === "English"
            ? "en"
            : language === "Deutsch"
                ? "de"
                : language === "Українська"
                    ? "uk"
                    : "ru";

    const selectors = [
        ".nav-item span:last-child",
        ".save-button",
        "#page-general .page-title",
        "#page-general .section-title",
        "#page-general .setting-label",
        "#page-general .slider-value"
    ];

    document
        .querySelectorAll(
            selectors.join(",")
        )
        .forEach((element) => {

            if (
                element.children.length
            ) {
                return;
            }

            const original =
                element.dataset.originalText ||
                element.textContent.trim();

            element.dataset.originalText =
                original;

            if (
                dictionary[original]
            ) {
                element.textContent =
                    dictionary[original];
            }

        });

    if (generalLanguage) {
        Array.from(
            generalLanguage.options
        ).forEach((option) => {
            const original =
                option.dataset.originalText ||
                option.textContent.trim();

            option.dataset.originalText =
                original;

            if (dictionary[original]) {
                option.textContent =
                    dictionary[original];
            }
        });
    }
}

function applyGeneralSettings(settings) {

    if (!settings) {
        return;
    }

    generalState = {
        ...generalState,
        ...settings
    };

    const setSwitch =
        (element, value) => {

            if (element) {
                element.classList.toggle(
                    "on",
                    Boolean(value)
                );
            }

        };

    setSwitch(
        generalAutoStart,
        generalState.autoStart
    );

    setSwitch(
        generalCheckUpdates,
        generalState.checkUpdates
    );

    setSwitch(
        generalAlwaysOnTop,
        generalState.alwaysOnTop
    );

    setSwitch(
        generalShowMessageTime,
        generalState.showMessageTime
    );

    setSwitch(
        generalHideEmptyMessages,
        generalState.hideEmptyMessages
    );

    setSwitch(
        generalAutoBackgroundTheme,
        generalState.autoBackgroundTheme
    );

    if (generalLanguage) {
        generalLanguage.value =
            generalState.language || "Русский";
    }

    if (generalBackgroundInterval) {
        generalBackgroundInterval.value =
            String(
                generalState.backgroundCheckInterval || 1
            );
    }

    applyInterfaceLanguage(
        generalState.language
    );

    restartBackgroundThemeCheck();
}

function sendGeneralSettings() {

    if (
        window.electronAPI?.setGeneralSettings
    ) {
        window.electronAPI.setGeneralSettings(
            collectGeneralSettings()
        );
    }

}

[
    generalAutoStart,
    generalCheckUpdates,
    generalAlwaysOnTop,
    generalShowMessageTime,
    generalHideEmptyMessages,
    generalAutoBackgroundTheme
]
    .filter(Boolean)
    .forEach((element) => {

        element.addEventListener(
            "click",
            () => {

                element.classList.toggle(
                    "on"
                );

                sendGeneralSettings();

                if (
                    element ===
                    generalAutoBackgroundTheme
                ) {
                    generalState.autoBackgroundTheme =
                        element.classList.contains("on");

                    restartBackgroundThemeCheck();
                }

            }
        );

    });

if (generalLanguage) {
    generalLanguage.addEventListener(
        "change",
        () => {
            sendGeneralSettings();
            applyInterfaceLanguage(
                generalLanguage.value
            );
        }
    );
}

if (generalBackgroundInterval) {
    generalBackgroundInterval.addEventListener(
        "change",
        () => {
            sendGeneralSettings();
            generalState.backgroundCheckInterval =
                Number(
                    generalBackgroundInterval.value
                ) || 1;
            restartBackgroundThemeCheck();
        }
    );
}

if (window.electronAPI?.getGeneralSettings) {
    window.electronAPI
        .getGeneralSettings()
        .then(applyGeneralSettings)
        .catch(
            (error) =>
                console.error(
                    "Ошибка загрузки общих настроек:",
                    error
                )
        );
}

if (window.electronAPI?.onGeneralSettings) {
    window.electronAPI.onGeneralSettings(
        applyGeneralSettings
    );
}

const manualCheckUpdatesButton =
    document.getElementById("manualCheckUpdatesButton");

let updateUiBusy = false;

manualCheckUpdatesButton?.addEventListener("click", () => {
    if (updateUiBusy) return;
    updateUiBusy = true;
    manualCheckUpdatesButton.disabled = true;
    manualCheckUpdatesButton.textContent = "Проверка...";
    window.electronAPI?.checkForUpdates?.(true);
});

if (window.electronAPI?.onUpdateCheckResult) {
    window.electronAPI.onUpdateCheckResult(
        (result) => {
            if (!window.showToast) return;

            if (result.status === "checking") {
                if (manualCheckUpdatesButton) {
                    manualCheckUpdatesButton.disabled = true;
                    manualCheckUpdatesButton.textContent = "Проверка...";
                }
                window.showToast("Проверяем обновления...");
                return;
            }

            if (result.status === "available") {
                const latest = result.latestVersion || "новая версия";
                if (manualCheckUpdatesButton) {
                    manualCheckUpdatesButton.disabled = false;
                    manualCheckUpdatesButton.textContent = "Проверить обновление";
                }
                updateUiBusy = false;

                const accepted = window.confirm(
                    `Доступно обновление ${latest}.\n\nХотите скачать и установить его?`
                );

                if (accepted) {
                    updateUiBusy = true;
                    if (manualCheckUpdatesButton) {
                        manualCheckUpdatesButton.disabled = true;
                        manualCheckUpdatesButton.textContent = "Загрузка...";
                    }
                    window.electronAPI?.downloadUpdate?.();
                }
                return;
            }

            if (result.status === "downloading") {
                updateUiBusy = true;
                if (manualCheckUpdatesButton) {
                    manualCheckUpdatesButton.disabled = true;
                    const percent = Number.isFinite(Number(result.percent))
                        ? ` ${Math.round(Number(result.percent))}%`
                        : "";
                    manualCheckUpdatesButton.textContent = `Загрузка...${percent}`;
                }
                if (Number.isFinite(Number(result.percent))) {
                    window.showToast(`Загрузка обновления: ${Math.round(Number(result.percent))}%`);
                } else {
                    window.showToast("Загрузка обновления...");
                }
                return;
            }

            if (result.status === "downloaded") {
                updateUiBusy = true;
                if (manualCheckUpdatesButton) {
                    manualCheckUpdatesButton.disabled = true;
                    manualCheckUpdatesButton.textContent = "Установка...";
                }
                window.showToast("Обновление загружено. Приложение перезапустится...");
                return;
            }

            updateUiBusy = false;
            if (manualCheckUpdatesButton) {
                manualCheckUpdatesButton.disabled = false;
                manualCheckUpdatesButton.textContent = "Проверить обновление";
            }

            if (result.status === "cancelled") {
                window.showToast("Загрузка обновления отменена.");
            } else if (result.status === "up-to-date") {
                window.showToast("Обновлений нет — используется последняя версия.");
            } else if (result.status === "unavailable") {
                window.showToast(
                    `Не удалось проверить обновления: ${result.error || "сервер недоступен или нет интернета."}`
                );
            }
        }
    );
}
