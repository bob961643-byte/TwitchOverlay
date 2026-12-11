/* =========================
   EMOTE PAGE
========================= */
const emotesTwitchEnabled = document.getElementById("emotesTwitchEnabled");
const emotesBttvEnabled = document.getElementById("emotesBttvEnabled");
const emotes7tvEnabled = document.getElementById("emotes7tvEnabled");
const emotesSize = document.getElementById("emotesSize");
const gifSizePage = document.querySelector("#page-emotes #gifSize");
const emotesAnimatedEnabled = document.getElementById("emotesAnimatedEnabled");
const emotesUnicodeEnabled = document.getElementById("emotesUnicodeEnabled");
const emotesStatus = document.getElementById("emotesStatus");
function emoteState(el, fallback=true) { return el ? el.classList.contains("on") : fallback; }
function applyEmotePage(settings) { if (!settings) return; if (emotesSize) emotesSize.value=String(settings.emoteSize||30); if (gifSizePage) gifSizePage.value=String(settings.gifSize||64); if (gifSize) gifSize.value=String(settings.gifSize||64); [[emotesTwitchEnabled,settings.showTwitchEmotes!==false],[emotesBttvEnabled,settings.showBttvEmotes!==false],[emotes7tvEnabled,settings.show7tvEmotes!==false],[emotesAnimatedEnabled,settings.animatedEmotes!==false],[emotesUnicodeEnabled,settings.showUnicodeEmotes!==false]].forEach(([e,v])=>e?.classList.toggle("on",Boolean(v))); }
function sendEmotePage() { sendOverlaySettings(); }
[emotesTwitchEnabled,emotesBttvEnabled,emotes7tvEnabled,emotesAnimatedEnabled,emotesUnicodeEnabled].filter(Boolean).forEach(e=>e.addEventListener("click",()=>{e.classList.toggle("on");sendEmotePage();}));
gifSizePage?.addEventListener("change", () => { if (gifSize) gifSize.value = gifSizePage.value; sendOverlaySettings(); });
emotesSize?.addEventListener("change", () => {
    // Размер на странице «Эмодзи» и размер в настройках сообщений
    // используют одно значение overlaySettings.emoteSize.
    if (emoteSize) emoteSize.value = emotesSize.value;
    sendOverlaySettings();
});
window.electronAPI?.onOverlaySettings?.(applyEmotePage);
if (window.electronAPI?.getOverlaySettings) window.electronAPI.getOverlaySettings().then(applyEmotePage).catch(console.error);
window.electronAPI?.onThirdPartyEmotesLoaded?.(data=>{ if(emotesStatus) { emotesStatus.innerHTML=`<span class="status-dot" style="background:#35c46a"></span>BTTV: ${data?.bttv || 0} · 7TV: ${data?.sevenTv || 0}`; } });


/* =========================
   OVERLAY CHAT SETTINGS
========================= */
const opacitySlider = document.getElementById("opacitySlider");
const opacityValue = document.getElementById("opacityValue");
const chatFontSize = document.getElementById("chatFontSize");
const chatMaxMessages = document.getElementById("chatMaxMessages");
const chatMessageDuration = document.getElementById("chatMessageDuration");
const chatUsernameColor = document.getElementById("chatUsernameColor");
const useTwitchUsernameColor = document.getElementById("useTwitchUsernameColor");
const readableUsernameColors = document.getElementById("readableUsernameColors");
const chatUsernameStyle = document.getElementById("chatUsernameStyle");
const chatHorizontal = document.getElementById("chatHorizontal");
const chatVertical = document.getElementById("chatVertical");
const messageBackgroundEnabled = document.getElementById("messageBackgroundEnabled");
const messageBackgroundOpacity = document.getElementById("messageBackgroundOpacity");
const messageBorderRadius = document.getElementById("messageBorderRadius");
const messagePadding = document.getElementById("messagePadding");
const messageGap = document.getElementById("messageGap");
const textShadowEnabled = document.getElementById("textShadowEnabled");
const emoteSize = document.getElementById("emoteSize");
const gifSize = document.getElementById("gifSizeMessages");
const badgeSize = document.getElementById("badgeSize");
const emoteSpacing = document.getElementById("emoteSpacing");
const showTwitchEmotes = document.getElementById("showTwitchEmotes");
const showBadges = document.getElementById("showBadges");
const messageEnterEnabled = document.getElementById("messageEnterEnabled");
const messageEnterType = document.getElementById("messageEnterType");
const messageEnterDuration = document.getElementById("messageEnterDuration");
const messageExitEnabled = document.getElementById("messageExitEnabled");
const messageExitType = document.getElementById("messageExitType");
const messageExitDuration = document.getElementById("messageExitDuration");
function switchState(el, fallback=false){ return el ? el.classList.contains("on") : fallback; }
function collectOverlaySettings(){ return {
fontSize:Number(chatFontSize?.value)||20,
opacity: Number.isFinite(Number(opacitySlider?.value)) ? Number(opacitySlider.value) : 85,
maxMessages:Number(chatMaxMessages?.value)||10,
messageDuration:Number(chatMessageDuration?.value)||30,
usernameColor:chatUsernameColor?.value||"#ffffff",
useTwitchUsernameColor:switchState(useTwitchUsernameColor,true),
readableUsernameColors:switchState(readableUsernameColors,true),
usernameStyle:chatUsernameStyle?.value||"bold",
chatHorizontal:chatHorizontal?.value||"left", chatVertical:chatVertical?.value||"top",
messageBackgroundEnabled:switchState(messageBackgroundEnabled,false), messageBackgroundOpacity:Number(messageBackgroundOpacity?.value)||70,
messageBorderRadius:Number(messageBorderRadius?.value)||6, messagePadding:Number(messagePadding?.value)||2, messageGap:Number(messageGap?.value)||5,
textShadowEnabled:switchState(textShadowEnabled,true), emoteSize:Number(emoteSize?.value)||30, gifSize:Number(gifSize?.value)||64, badgeSize:Number(badgeSize?.value)||20,
emoteSpacing:Number(emoteSpacing?.value)||2, showTwitchEmotes:switchState(showTwitchEmotes,true), showBadges:switchState(showBadges,true),
showBttvEmotes:switchState(emotesBttvEnabled,true), show7tvEmotes:switchState(emotes7tvEnabled,true), animatedEmotes:switchState(emotesAnimatedEnabled,true), showUnicodeEmotes:switchState(emotesUnicodeEnabled,true),
messageEnterEnabled:switchState(messageEnterEnabled,true), messageEnterType:messageEnterType?.value||"fade",
messageEnterDuration:Number(messageEnterDuration?.value)||0.2, messageExitEnabled:switchState(messageExitEnabled,true),
messageExitType:messageExitType?.value||"fade", messageExitDuration:Number(messageExitDuration?.value)||0.25
}; }
function applySettingsToPanel(settings){ if(!settings)return; const setN=(e,v,min,max,d)=>{if(!e)return;let n=Number(v);if(!Number.isFinite(n))n=d;e.value=Math.max(min,Math.min(max,n));};
setN(chatFontSize,settings.fontSize,10,100,20);setN(opacitySlider,settings.opacity,0,100,85);setN(chatMaxMessages,settings.maxMessages,1,100,10);setN(chatMessageDuration,settings.messageDuration,1,600,30);
setN(messageEnterDuration,settings.messageEnterDuration,0.1,2,0.2);setN(messageExitDuration,settings.messageExitDuration,0.1,2,0.25);
if(messageEnterType)messageEnterType.value=["fade","left","right","top","bottom","scale","none"].includes(settings.messageEnterType)?settings.messageEnterType:"fade";
if(messageExitType)messageExitType.value=["fade","left","right","top","bottom","scale","none"].includes(settings.messageExitType)?settings.messageExitType:"fade";
[messageEnterEnabled,messageExitEnabled].forEach((e)=>{if(e)e.classList.toggle("on",settings[e===messageEnterEnabled?"messageEnterEnabled":"messageExitEnabled"]!==false);});
setN(messageBackgroundOpacity,settings.messageBackgroundOpacity,0,100,70);setN(messageBorderRadius,settings.messageBorderRadius,0,50,6);setN(messagePadding,settings.messagePadding,0,50,2);setN(messageGap,settings.messageGap,0,50,5);
setN(emoteSize,settings.emoteSize,16,100,30);setN(gifSize,settings.gifSize,20,160,64);setN(badgeSize,settings.badgeSize,12,60,20);setN(emoteSpacing,settings.emoteSpacing,0,20,2);
if(opacityValue&&opacitySlider){opacityValue.textContent=opacitySlider.value+"%";opacitySlider.style.setProperty("--value",opacitySlider.value+"%");}
if(chatUsernameColor)chatUsernameColor.value=settings.usernameColor||"#ffffff";
if(useTwitchUsernameColor)useTwitchUsernameColor.classList.toggle("on",settings.useTwitchUsernameColor!==false);
if(readableUsernameColors)readableUsernameColors.classList.toggle("on",settings.readableUsernameColors!==false);
if(chatUsernameStyle)chatUsernameStyle.value=settings.usernameStyle||"bold";if(chatHorizontal)chatHorizontal.value=settings.chatHorizontal||"left";if(chatVertical)chatVertical.value=settings.chatVertical||"top";
[[messageBackgroundEnabled,settings.messageBackgroundEnabled],[textShadowEnabled,settings.textShadowEnabled!==false],[showTwitchEmotes,settings.showTwitchEmotes!==false],[showBadges,settings.showBadges!==false]].forEach(([e,v])=>{if(e)e.classList.toggle("on",Boolean(v));});
[[emotesTwitchEnabled,settings.showTwitchEmotes!==false],[emotesBttvEnabled,settings.showBttvEmotes!==false],[emotes7tvEnabled,settings.show7tvEmotes!==false],[emotesAnimatedEnabled,settings.animatedEmotes!==false],[emotesUnicodeEnabled,settings.showUnicodeEmotes!==false]].forEach(([e,v])=>{if(e)e.classList.toggle("on",Boolean(v));});
if(emotesSize)emotesSize.value=String(settings.emoteSize||30); if(gifSizePage)gifSizePage.value=String(settings.gifSize||64); if(gifSize)gifSize.value=String(settings.gifSize||64); }
function sendOverlaySettings(){ if(window.electronAPI?.setOverlaySettings) window.electronAPI.setOverlaySettings(collectOverlaySettings()); }
[opacitySlider,chatFontSize,chatMaxMessages,chatMessageDuration,chatUsernameColor,chatUsernameStyle,chatHorizontal,chatVertical,messageBackgroundOpacity,messageBorderRadius,messagePadding,messageGap,emoteSize,gifSize,badgeSize,emoteSpacing,messageEnterType,messageEnterDuration,messageExitType,messageExitDuration].filter(Boolean).forEach(e=>{e.addEventListener("input",()=>{if(e===opacitySlider&&opacityValue){opacityValue.textContent=e.value+"%";e.style.setProperty("--value",e.value+"%");}sendOverlaySettings();});e.addEventListener("change",sendOverlaySettings);});
[messageBackgroundEnabled,textShadowEnabled,showTwitchEmotes,showBadges,messageEnterEnabled,messageExitEnabled,useTwitchUsernameColor,readableUsernameColors].filter(Boolean).forEach(e=>e.addEventListener("click",()=>{e.classList.toggle("on");sendOverlaySettings();}));
if(window.electronAPI?.getOverlaySettings)window.electronAPI.getOverlaySettings().then(applySettingsToPanel).catch(e=>console.error("Ошибка загрузки настроек Overlay:",e));
if(window.electronAPI?.onOverlaySettings)window.electronAPI.onOverlaySettings(applySettingsToPanel);
