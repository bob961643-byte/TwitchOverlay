/* =========================
   АВТОПОДКЛЮЧЕНИЕ ЧАТА
   Если в «Общих» включено, раз в 30 секунд проверяем, идёт ли стрим.
   Когда стрим начался — открываем оверлей и подключаем свой чат.
========================= */

const CHECK_MS = 30000;

function createAutoChat(ctx) {
    let timer = null;
    let wasLive = false;

    async function check() {
        const { auth } = ctx;
        if (!ctx.settings.general.autoChatStatus || !auth.loggedIn || !auth.userId) return;
        try {
            const data = await auth.helix("GET", `/streams?user_id=${encodeURIComponent(auth.userId)}`);
            const live = Array.isArray(data?.data) && data.data.length > 0;
            if (live && !wasLive) {
                ctx.overlay.create();
                await ctx.chat.connect(auth.username).catch((error) => {
                    console.error("Не удалось автоматически подключить чат:", error);
                });
            }
            wasLive = live;
        } catch (error) {
            console.error("Ошибка проверки статуса стрима:", error?.message || error);
        }
    }

    function stop() {
        clearInterval(timer);
        timer = null;
    }

    /** Перезапуск после смены настроек или входа в Twitch. */
    function restart() {
        stop();
        if (!ctx.settings.general.autoChatStatus) {
            wasLive = false;
            return;
        }
        check();
        timer = setInterval(check, CHECK_MS);
    }

    return { restart, stop };
}

module.exports = { createAutoChat };
