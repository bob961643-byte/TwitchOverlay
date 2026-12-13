(async () => {
    try {
        const version = await window.electronAPI.getAppVersion();
        const versionElement = document.getElementById("appVersion");

        if (versionElement && version) {
            versionElement.textContent = `Версия ${version}`;
        }
    } catch (error) {
        console.error("Не удалось получить версию приложения:", error);
    }
})();
