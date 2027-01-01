const { CATEGORIES, SITE_KEYS, follow, isPaused, actions, validate } = CPPSettings;
const { $, t, icon, translate, save, celebrate } = CPPUI;
const { SITES, find } = CPPSites;

let settings = validate({});
let page = { state: "checking" };
let tabId = null;

$("chips").innerHTML = CATEGORIES.map((c) => `
    <button type="button" class="chip" id="chip-${c}" style="--c:var(--c-${c})">
        ${icon(c)}<span data-t="${c}"></span><span class="chip-state"></span>
    </button>`).join("");

$("sites").innerHTML = SITE_KEYS.map((k) => `
    <button type="button" class="chip" id="site-${k}"><span>${SITES[k].title}</span><span class="chip-state"></span></button>`).join("");
$("openSites").innerHTML = SITE_KEYS.map((k) => `<button type="button" class="small-btn" id="open-${k}">${SITES[k].title}</button>`).join("");

// ---- What this tab is really doing ------------------------------------------
let requestNo = 0;
async function askPage() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id ?? null;
    if (!tab?.url) {
        // Chrome hides the address of a site this extension may not read. So it is
        // either some other page, or one of our sites without access.
        const access = await Promise.all(SITE_KEYS.map((k) => chrome.permissions.contains({ origins: [`${new URL(SITES[k].home).origin}/*`] })));
        const missing = SITE_KEYS.filter((_, i) => !access[i]);
        return missing.length ? { state: "noAccess", missing } : { state: "elsewhere" };
    }
    if (!/^https:/.test(tab.url) || !find(new URL(tab.url))) return { state: "elsewhere" };
    const requestId = ++requestNo;
    const late = new Promise((resolve) => setTimeout(resolve, 1200, null));
    const reply = await Promise.race([
        chrome.tabs.sendMessage(tabId, { type: "cpp-get-status", requestId }).catch(() => null), late,
    ]);
    const current = reply?.requestId === requestId && reply.version === chrome.runtime.getManifest().version;
    return current ? reply : { state: "reload" };
}
let refreshNo = 0;
async function refresh() {
    const mine = ++refreshNo;
    let answer;
    try { answer = await askPage(); } catch { answer = { state: "reload" }; }
    if (mine !== refreshNo) return;   // a newer question is on its way
    page = answer;
    drawStatus();
}

const TONES = { active: "ok", covered: "ok", limited: "warn", partial: "warn", reload: "warn", noAccess: "warn" };
function drawStatus() {
    const { state } = page;
    let title = t(`s_${state}`), sub = t(`s_${state}Sub`);
    if (["active", "limited", "partial"].includes(state)) {
        const { items, masked } = page.coverage;
        sub = t(`s_${state}Sub`, { m: masked, n: items });
        if (state === "active" && page.presentation) title = t("s_present");
    }
    if (state === "paused") sub = t("s_pausedSub", { t: new Date(page.pausedUntil).toLocaleTimeString(CPPUI.lang(), { hour: "numeric", minute: "2-digit" }) });
    if (state === "siteOff") title = t("s_siteOff", { s: SITES[page.site].title });
    if (state === "noAccess") {
        const s = page.missing.map((k) => SITES[k].title).join(", ");
        title = t("s_noAccess", { s });
        sub = t("s_noAccessSub", { s });
    }
    if (page.storageError) sub = t("s_storage");
    $("hero").dataset.tone = TONES[state] || "none";
    $("hero").dataset.state = state;
    // Only touch the live region on a real change, so it is announced once.
    if ($("statusTitle").textContent !== title) $("statusTitle").textContent = title;
    if ($("statusSub").textContent !== sub) $("statusSub").textContent = sub;

    const fix = { reload: "reload", siteOff: "siteOn", noAccess: "openAccess" }[state];
    $("fixBtn").hidden = !fix;
    $("openSites").hidden = state !== "elsewhere";
    $("mainBtn").hidden = !!fix || state === "elsewhere";
    if (fix) $("fixBtn").textContent = t(fix);
}

function draw() {
    CPPTheme.set(settings.theme);
    translate(settings.lang);
    celebrate(settings, $("hero"), 14, $("greeting"));
    $("tagline").hidden = !$("greeting").hidden;
    const paused = isPaused(settings), on = settings.enabled && !paused;
    const full = settings.mode === "full" || settings.presentation;
    $("mainBtn").textContent = t(on ? "turnOff" : "turnOn");
    $("mainBtn").classList.toggle("off", on);
    $("pauseBtn").textContent = t(paused ? "resume" : "pause");
    $("pauseBtn").disabled = !on && !paused;
    $("pauseBtn").style.opacity = on || paused ? "" : "0.55";
    $("coverBtn").innerHTML = icon(settings.cover ? "eye" : "eyeOff");
    $("coverBtn").append(t(settings.cover ? "uncover" : "coverNow"));
    $("modeFull").setAttribute("aria-pressed", String(full));
    $("modeCustom").setAttribute("aria-pressed", String(!full));
    $("modeFull").disabled = $("modeCustom").disabled = settings.presentation;   // it masks everything anyway
    $("presentation").checked = settings.presentation && on;
    // "On" only when it masks right now. A choice that is kept for later is "Chosen".
    const word = (chosen, masking) => t(!chosen ? "off" : masking ? "on" : "chosen");
    for (const c of CATEGORIES) {
        const chip = $(`chip-${c}`), active = full || settings[c];
        chip.setAttribute("aria-pressed", String(active));
        chip.disabled = full;
        chip.querySelector(".chip-state").textContent = word(active, on);
    }
    for (const k of SITE_KEYS) {
        $(`site-${k}`).setAttribute("aria-pressed", String(settings[k]));
        $(`site-${k}`).querySelector(".chip-state").textContent = word(settings[k], on);
    }
    drawStatus();
}

const change = async (patch) => {
    await save(patch, draw);   // a saved change comes back through follow()
    setTimeout(refresh, 120);
};

$("mainBtn").addEventListener("click", () => change(actions.toggleMasking));
$("pauseBtn").addEventListener("click", () => change(isPaused(settings) ? actions.resume : actions.pause(10)));
$("coverBtn").addEventListener("click", () => change(actions.toggleCover));
$("presentation").addEventListener("change", () => change(actions.togglePresentation));
$("modeFull").addEventListener("click", () => change({ mode: "full" }));
$("modeCustom").addEventListener("click", () => change({ mode: "custom" }));
$("themeBtn").addEventListener("click", () => change({ theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" }));
$("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("fixBtn").addEventListener("click", async () => {
    if (page.state === "reload") { await chrome.tabs.reload(tabId); setTimeout(refresh, 1500); }
    else if (page.state === "noAccess") chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    else change({ [page.site]: true });
});
for (const k of SITE_KEYS) {
    $(`site-${k}`).addEventListener("click", () => change((s) => ({ [k]: !s[k] })));
    $(`open-${k}`).addEventListener("click", () => { chrome.tabs.create({ url: SITES[k].home }); window.close(); });
}
for (const c of CATEGORIES) $(`chip-${c}`).addEventListener("click", () => change((s) => ({ [c]: !s[c] })));

draw();
follow((next) => { settings = next; draw(); }, () => CPPUI.toast("s_storage", true));
refresh();
setInterval(refresh, 1500);
