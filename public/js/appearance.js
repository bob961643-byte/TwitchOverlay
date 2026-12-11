/* =========================
   APPEARANCE
========================= */
const appearancePrimaryColor = document.getElementById("appearancePrimaryColor");
const appearanceTextScale = document.getElementById("appearanceTextScale");
const appearanceTheme = document.getElementById("appearanceTheme");
const appearanceEditBorder = document.getElementById("appearanceEditBorder");
const appearanceColorPreview = document.getElementById("appearanceColorPreview");
let appearanceState = { primaryColor: "#9147ff", textScale: "medium", theme: "dark", overlayEditBorder: true };
function applyAppearanceSettings(settings) {
    if (!settings) return;
    appearanceState = { ...appearanceState, ...settings };
    if (appearancePrimaryColor) appearancePrimaryColor.value = appearanceState.primaryColor || "#9147ff";
    if (appearanceTextScale) appearanceTextScale.value = appearanceState.textScale || "medium";
    if (appearanceTheme) appearanceTheme.value = appearanceState.theme || "dark";
    if (appearanceEditBorder) appearanceEditBorder.classList.toggle("on", appearanceState.overlayEditBorder !== false);
    const color = appearanceState.primaryColor || "#9147ff";
    document.documentElement.style.setProperty("--purple", color);
    if (appearanceColorPreview) appearanceColorPreview.style.background = color;
    document.documentElement.style.setProperty("--ui-scale", appearanceState.textScale === "small" ? "0.92" : appearanceState.textScale === "large" ? "1.08" : "1");
    document.body.style.zoom = appearanceState.textScale === "small" ? "0.92" : appearanceState.textScale === "large" ? "1.08" : "1";
    document.body.classList.toggle("theme-light", appearanceState.theme === "light" || (appearanceState.theme === "system" && window.matchMedia("(prefers-color-scheme: light)").matches));
    if (typeof restartBackgroundThemeCheck === "function") restartBackgroundThemeCheck();
}
function collectAppearanceSettings() { return { primaryColor: appearancePrimaryColor?.value || "#9147ff", textScale: appearanceTextScale?.value || "medium", theme: appearanceTheme?.value || "dark", overlayEditBorder: appearanceEditBorder?.classList.contains("on") !== false }; }
function sendAppearanceSettings() { window.electronAPI?.setAppearanceSettings?.(collectAppearanceSettings()); }
[appearancePrimaryColor, appearanceTextScale, appearanceTheme].filter(Boolean).forEach(el => el.addEventListener("input", sendAppearanceSettings));
[appearancePrimaryColor, appearanceTextScale, appearanceTheme].filter(Boolean).forEach(el => el.addEventListener("change", sendAppearanceSettings));
appearanceEditBorder?.addEventListener("click", () => { appearanceEditBorder.classList.toggle("on"); sendAppearanceSettings(); });
document.getElementById("resetAppearanceButton")?.addEventListener("click", () => { applyAppearanceSettings({ primaryColor:"#9147ff", textScale:"medium", theme:"dark", overlayEditBorder:true }); sendAppearanceSettings(); window.showToast("Оформление сброшено"); });
window.electronAPI?.getAppearanceSettings?.().then(applyAppearanceSettings).catch(console.error);
window.electronAPI?.onAppearanceSettings?.(applyAppearanceSettings);
