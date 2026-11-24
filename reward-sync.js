/* =========================
   КАКИЕ НАГРАДЫ ПРОГРАММЫ ВКЛЮЧИТЬ
   Награда программы включена, только если её реакция сейчас сработает:
   программа запущена и связана с Twitch (EventSub), реакции включены,
   а для правила подключено нужное — OBS для эффекта, veadotube для
   состояния. Все остальные награды программы — выключены.
========================= */

/** Сработает ли реакция правила при текущих подключениях. */
function ruleCanRun(rule, { obsReady, veadoReady }) {
    if (!rule.state && !rule.effect) return false;
    if (rule.effect && !obsReady) return false;
    if (rule.state && !veadoReady) return false;
    return true;
}

/**
 * @param {object} input
 * @param {Iterable<string>} input.manageableIds — награды, созданные программой
 * @param {Array} input.rules — правила реакций
 * @param {boolean} input.ready — программа работает, EventSub подключён, реакции включены
 * @param {boolean} input.obsReady — OBS подключён и выбран источник аватара
 * @param {boolean} input.veadoReady — veadotube mini подключён
 * @returns {Map<string, boolean>} id награды → должна ли быть включена
 */
function computeWantedRewards({ manageableIds, rules, ready, obsReady, veadoReady }) {
    const wanted = new Map();
    for (const id of manageableIds) wanted.set(id, false);
    if (!ready) return wanted;
    for (const rule of rules || []) {
        if (rule.type !== "reward" || !wanted.has(rule.rewardId)) continue;
        if (ruleCanRun(rule, { obsReady, veadoReady })) wanted.set(rule.rewardId, true);
    }
    return wanted;
}

module.exports = { computeWantedRewards, ruleCanRun };
