// Needed for three things only: shortcuts, the toolbar badge, and starting
// protection in tabs that were already open at install or update.
importScripts("shared/settings.js");

const { update, actions } = CPPSettings;

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason !== "install" && reason !== "update") return;
    try { await update({}); } catch {}   // stores the defaults
    const scripts = chrome.runtime.getManifest().content_scripts;
    for (const tab of await chrome.tabs.query({ url: scripts[0].matches })) {
        const target = { tabId: tab.id };
        try {
            for (const s of scripts) {
                if (s.css) await chrome.scripting.insertCSS({ target, files: s.css });
                await chrome.scripting.executeScript({ target, files: s.js, world: s.world || "ISOLATED" });
            }
        } catch {}   // sleeping or restricted tab: the popup asks for a reload
    }
    if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("options.html#welcome") });
});

chrome.commands.onCommand.addListener((command) => {
    const action = {
        "toggle-masking": actions.toggleMasking,
        "toggle-presentation": actions.togglePresentation,
        "toggle-cover": actions.toggleCover,
    }[command];
    if (action) update(action).catch(() => {});
});

const BADGES = {
    active: ["ON", "#15803d"],
    limited: ["!", "#b45309"],
    covered: ["●", "#4338ca"],
    paused: ["II", "#475569"],
    off: ["OFF", "#475569"],
    siteOff: ["OFF", "#475569"],
};
chrome.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== "cpp-status" || !sender.tab) return;
    const [text, color] = BADGES[msg.state] || ["", "#475569"];
    const tabId = sender.tab.id;
    chrome.action.setBadgeText({ tabId, text: msg.state === "active" && msg.presentation ? "PRE" : text }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
    chrome.action.setBadgeTextColor?.({ tabId, color: "#ffffff" })?.catch(() => {});
});
