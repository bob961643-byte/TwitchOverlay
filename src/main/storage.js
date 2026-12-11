/* =========================
   ХРАНЕНИЕ ДАННЫХ
   Все файлы программы лежат в папке данных пользователя
   (%APPDATA%\twitchoverlay). Секреты (пароли, токены) шифруются через
   Electron safeStorage — расшифровывать их можно только после app ready.
========================= */

const { app, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");

/** Полный путь к файлу в папке данных программы. */
function dataPath(name) {
    return path.join(app.getPath("userData"), name);
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

/** JSON-объект из файла или null, если файла нет или он повреждён. */
function readJson(file) {
    try {
        if (!fs.existsSync(file)) return null;
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        return data && typeof data === "object" ? data : null;
    } catch (error) {
        console.error("Не удалось прочитать", file, error?.message || error);
        return null;
    }
}

/** Настройки из файла поверх значений по умолчанию (defaults не меняется). */
function loadJson(file, defaults) {
    return { ...clone(defaults), ...(readJson(file) || {}) };
}

/** Записывает JSON; indent 0 — компактно (для больших файлов). */
function saveJson(file, data, indent = 4) {
    try {
        fs.writeFileSync(file, JSON.stringify(data, null, indent || undefined), "utf8");
        return true;
    } catch (error) {
        console.error("Не удалось сохранить", file, error?.message || error);
        return false;
    }
}

/** Шифрует строку для хранения на диске («enc:…» или запасной «b64:…»). */
function encryptSecret(value) {
    if (!value) return "";
    if (safeStorage.isEncryptionAvailable()) {
        return "enc:" + safeStorage.encryptString(value).toString("base64");
    }
    return "b64:" + Buffer.from(value, "utf8").toString("base64");
}

function decryptSecret(value) {
    try {
        const text = String(value || "");
        if (text.startsWith("enc:")) return safeStorage.decryptString(Buffer.from(text.slice(4), "base64"));
        if (text.startsWith("b64:")) return Buffer.from(text.slice(4), "base64").toString("utf8");
    } catch (error) {
        console.error("Не удалось расшифровать секрет:", error?.message || error);
    }
    return "";
}

module.exports = { dataPath, clone, readJson, loadJson, saveJson, encryptSecret, decryptSecret };
