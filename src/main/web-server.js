/* =========================
   ЛОКАЛЬНЫЙ СЕРВЕР ДЛЯ OBS
   http://127.0.0.1:3000 отдаёт страницы из public/ для источника
   «Браузер» в OBS: obs.html (чат), music.html (плеер и виджет музыки),
   snow.html (снег).
   Данные в страницы идут через socket.io.
========================= */

const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const PORT = 3000;
const HOST = "127.0.0.1";
const PUBLIC_DIR = path.join(__dirname, "..", "..", "public");

function createWebServer(ctx) {
    let server = null;
    let io = null;

    function start() {
        if (server) return;
        try {
            const web = express();
            web.use(express.static(PUBLIC_DIR));
            server = http.createServer(web);
            io = new Server(server, { cors: { origin: "*" } });
            // Новая страница чата сразу получает текущие настройки.
            io.on("connection", (socket) => socket.emit("overlay-settings", ctx.settings.overlay));
            server.on("error", (error) => console.error("Ошибка сервера для OBS:", error));
            server.listen(PORT, HOST, () => console.log(`OBS Browser Source: ${url("obs.html")}`));
        } catch (error) {
            console.error("Не удалось запустить сервер для OBS:", error);
        }
    }

    /** Событие всем страницам чата в OBS. */
    function broadcast(channel, payload) {
        try {
            io?.emit(channel, payload);
        } catch (error) {
            console.error(`Ошибка отправки «${channel}» в OBS:`, error);
        }
    }

    function url(page) {
        return `http://${HOST}:${PORT}/${page}`;
    }

    return {
        start,
        broadcast,
        url,
        get io() { return io; },
        get running() { return Boolean(server); }
    };
}

module.exports = { createWebServer };
