/* =========================
   БАНВОРДЫ
   Поиск запрещённых слов в названии трека, исполнителе и тексте песни.

   Правила списка (по одному на строку):
     слово     — запрещены слова, которые НАЧИНАЮТСЯ так («пидор» ловит «пидоры»)
     =слово    — запрещено только это слово целиком («=жид» не ловит «жидкий»)
     -слово    — исключение: слова, которые начинаются так, не считаются
                 («-хохлом» спасает «хохлома» от правила «хохл»)
     # текст   — комментарий

   Перед сравнением текст упрощается: регистр, ё→е, цифры-подмены (0→о, 3→е, 4→а…),
   латинские буквы-двойники внутри русских слов, повторы букв («пиииидор»).
========================= */

const DEFAULT_BANWORDS = [
    "# Расовые и национальные оскорбления",
    "нигер", "нигга", "нига", "негр",
    "хохол", "хохл", "-хохлом",
    "=жид", "=жида", "=жиду", "=жидом", "=жиды", "=жидов", "=жидам", "=жидами", "жидовк", "жидовс", "жидяр",
    "чурк", "чурбан", "=хач", "=хача", "=хачи", "=хачей", "хачик", "чучмек", "узкоглаз",
    "# Гомофобные и трансфобные",
    "пидор", "пидар", "пидр", "педик", "педераст", "гомик", "трансух",
    "# English",
    "nigger", "nigga", "niga", "-nigel",
    "faggot", "fagot", "=fag", "=fags",
    "retard", "tranny", "trannie",
    "=chink", "=chinks", "=kike", "=kikes", "=spic", "=spics", "wetback"
].join("\n");

// Подмены, которыми обходят фильтры.
const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "6": "b", "7": "t", "@": "a", "$": "s" };
// Латинские буквы, похожие на русские (в словах, где есть кириллица).
const LATIN_TO_CYR = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у", i: "і" };

function simplifyWord(word) {
    let w = word.toLowerCase().replace(/ё/g, "е");
    w = w.replace(/[0134567@$]/g, (ch) => LEET[ch] || ch);
    if (/[а-я]/.test(w)) w = w.replace(/[a-z]/g, (ch) => LATIN_TO_CYR[ch] || ch).replace(/і/g, "и");
    return w.replace(/(.)\1+/g, "$1");
}

/** Слова текста в упрощённом виде. Цифры и @$ внутри слов считаются буквами. */
function words(text) {
    return (String(text || "").match(/[\p{L}0-9@$]+/gu) || [])
        .filter((w) => /\p{L}/u.test(w))
        .map(simplifyWord);
}

/** Разбирает список правил. */
function compile(list) {
    const lines = Array.isArray(list) ? list : String(list || "").split(/\r?\n/);
    const rules = { prefix: [], exact: new Set(), except: [] };
    for (const raw of lines) {
        const line = String(raw).trim();
        if (!line || line.startsWith("#")) continue;
        const kind = line[0] === "=" ? "exact" : line[0] === "-" ? "except" : "prefix";
        const word = simplifyWord(kind === "prefix" ? line : line.slice(1).trim());
        if (!word) continue;
        if (kind === "exact") rules.exact.add(word);
        else rules[kind].push(word);
    }
    return rules;
}

/**
 * Первое запрещённое слово в тексте (как оно написано) или "".
 * @param {string} text
 * @param {ReturnType<typeof compile>} rules
 */
function findBanword(text, rules) {
    const original = String(text || "").match(/[\p{L}0-9@$]+/gu) || [];
    const simple = words(text);
    let index = 0;
    for (const word of original) {
        if (!/\p{L}/u.test(word)) continue;
        const w = simple[index++];
        if (rules.except.some((e) => w.startsWith(e))) continue;
        if (rules.exact.has(w) || rules.prefix.some((p) => w.startsWith(p))) return word;
    }
    return "";
}

module.exports = { DEFAULT_BANWORDS, compile, findBanword, simplifyWord };
