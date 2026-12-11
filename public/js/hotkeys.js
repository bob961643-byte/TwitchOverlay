/* =========================
   HOTKEYS
========================= */
const hotkeyElements = {
    toggleOverlay: document.getElementById("hotkeyToggleOverlay"),
    showSettings: document.getElementById("hotkeyShowSettings"),
    editOverlay: document.getElementById("hotkeyEditOverlay"),
    toggleMessageBackdrop: document.getElementById("hotkeyToggleMessageBackdrop"),
    toggleSnow: document.getElementById("hotkeyToggleSnow")
};
let hotkeyState = { toggleOverlay: "CommandOrControl+Shift+O", showSettings: "CommandOrControl+Shift+S", editOverlay: "CommandOrControl+Shift+M", toggleMessageBackdrop: "CommandOrControl+Shift+B", toggleSnow: "CommandOrControl+Shift+N" };
function acceleratorToDisplay(accelerator) {
    return String(accelerator || "").replaceAll("CommandOrControl", "Ctrl").replaceAll("Control", "Ctrl").replaceAll("Alt", "Alt").replaceAll("Shift", "Shift").replaceAll("Plus", "+").split("+").map(p => p === "SPACE" ? "Space" : p.length === 1 ? p.toUpperCase() : p).join(" + ");
}
function eventToAccelerator(event) {
    const parts = [];
    if (event.ctrlKey || event.metaKey) parts.push("CommandOrControl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    const ignored = ["Control","Shift","Alt","Meta","OS","CapsLock","NumLock","ScrollLock","Fn"];
    let key = event.key;
    if (ignored.includes(key)) return null;
    if (key === " ") key = "Space";
    else if (key.startsWith("F") && /^F([1-9]|1[0-9]|2[0-4])$/.test(key)) {}
    else if (key.startsWith("Arrow")) key = key.replace("Arrow", "");
    else if (key === "Escape") key = "Esc";
    else if (key === "Enter") key = "Enter";
    else if (key === "Backspace") key = "Backspace";
    else if (key === "Delete") key = "Delete";
    else if (key === "Tab") key = "Tab";
    else if (key.length === 1) key = key.toUpperCase();
    else if (!/^[A-Za-z0-9]+$/.test(key)) return null;
    if (!parts.length) return null;
    parts.push(key);
    return parts.join("+");
}
function applyHotkeys(settings) { hotkeyState = { ...settings }; Object.entries(hotkeyElements).forEach(([action, el]) => { if (el) el.textContent = acceleratorToDisplay(hotkeyState[action]); }); }
Object.entries(hotkeyElements).forEach(([action, el]) => {
    el?.addEventListener("keydown", (event) => {
        event.preventDefault(); event.stopPropagation();
        if (event.key === "Escape") { applyHotkeys(hotkeyState); el.classList.remove("recording"); return; }
        const accelerator = eventToAccelerator(event);
        if (!accelerator) return;
        const duplicate = Object.entries(hotkeyState).some(([a, v]) => a !== action && v === accelerator);
        if (duplicate) {
            applyHotkeys(hotkeyState);
            el.classList.remove("recording");
            window.showToast("Эта комбинация уже используется");
            return;
        }
        hotkeyState[action] = accelerator; el.textContent = acceleratorToDisplay(accelerator); el.classList.remove("recording");
        window.electronAPI?.setHotkeys?.(hotkeyState);
    });
    el?.addEventListener("click", () => { el.classList.add("recording"); el.focus(); el.textContent = "Нажмите комбинацию…"; });
});
window.electronAPI?.getHotkeys?.().then(applyHotkeys).catch(console.error);
window.electronAPI?.onHotkeys?.(applyHotkeys);
window.electronAPI?.onHotkeysSaveResult?.(result => { if (!result.success) {
        window.showToast(result.error || "Не удалось сохранить горячую клавишу");
        // Возвращаем фактически зарегистрированные комбинации.
        window.electronAPI?.getHotkeys?.().then(applyHotkeys).catch(console.error);
        Object.values(hotkeyElements).forEach((el) => el?.classList.remove("recording"));
    } else {
        applyHotkeys(result.settings || hotkeyState);
        window.showToast("Горячая клавиша сохранена");
    }
});
document.getElementById("resetHotkeysButton")?.addEventListener("click", () => { hotkeyState = { toggleOverlay: "CommandOrControl+Shift+O", showSettings: "CommandOrControl+Shift+S", editOverlay: "CommandOrControl+Shift+M" }; applyHotkeys(hotkeyState); window.electronAPI?.setHotkeys?.(hotkeyState); });
