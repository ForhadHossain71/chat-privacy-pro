// Needed for three things only: shortcuts, the toolbar badge, and starting
// protection in tabs that were already open at install or update.
importScripts("shared/settings.js", "content/build-id.js");

const { update, actions } = CPPSettings;

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason !== "install" && reason !== "update") return;
    try { await update({}); } catch {}   // stores the defaults
    const tabs = await chrome.tabs.query({ url: chrome.runtime.getManifest().content_scripts[0].matches });
    await Promise.all(tabs.map(async ({ id }) => {
        if (await protect(id)) return;
        await new Promise((r) => setTimeout(r, 1000));
        await protect(id);   // still no: sleeping or restricted tab, the popup asks for a reload
    }));
    if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("options.html#welcome") });
});

// Order: stylesheet first, script second. The new stylesheet does nothing until the
// new script names it in data-cpp-v, and that same step switches the old one off. So
// an already masked page goes from one to the other without a readable moment.
async function protect(tabId) {
    const target = { tabId };
    let added = null;
    try {
        for (const s of chrome.runtime.getManifest().content_scripts) {
            if (s.css && !(await hasStyles(target))) {
                await chrome.scripting.insertCSS({ target, files: s.css });
                added = s.css;
            }
            await chrome.scripting.executeScript({ target, files: s.js, world: s.world || "ISOLATED" });
        }
        return true;
    } catch {
        // The stylesheet hides a page until the script says it is ready. Without the
        // script that would be for ever.
        if (added) await chrome.scripting.removeCSS({ target, files: added }).catch(() => {});
        return false;
    }
}
// Chrome keeps old stylesheets after an update. Do not add the same one again.
async function hasStyles(target) {
    const [{ result }] = await chrome.scripting.executeScript({ target, args: [`--cpp-v-${CPPBuild}`], func: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() === "1" });
    return result;
}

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
    partial: ["!", "#b45309"],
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
