/* =========================
   TWITCH HELIX API
   Один клиент для всех запросов к api.twitch.tv/helix.
   При ответе 401 один раз просит проверить и обновить токен и повторяет запрос.
========================= */

const HELIX = "https://api.twitch.tv/helix";

/**
 * @param {object} options
 * @param {string} options.clientId
 * @param {(opts?: {forceValidate?: boolean}) => Promise<{accessToken: string}|null>} options.getAuth
 * @returns {(method: string, pathAndQuery: string, body?: object) => Promise<any>}
 *          Бросает Error со свойством status, если Twitch ответил ошибкой.
 */
function createHelix({ clientId, getAuth }) {
    return async function helix(method, pathAndQuery, body, retried = false) {
        const auth = await getAuth({ forceValidate: retried });
        if (!auth?.accessToken) {
            const error = new Error("Войдите в Twitch");
            error.status = 401;
            throw error;
        }

        const response = await fetch(`${HELIX}${pathAndQuery}`, {
            method,
            headers: {
                "Client-Id": clientId,
                Authorization: `Bearer ${auth.accessToken}`,
                ...(body ? { "Content-Type": "application/json" } : {})
            },
            body: body ? JSON.stringify(body) : undefined
        });

        if (response.status === 401 && !retried) {
            return helix(method, pathAndQuery, body, true);
        }

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(data?.message || `Twitch API ${response.status}`);
            error.status = response.status;
            throw error;
        }
        return data;
    };
}

module.exports = { createHelix };
