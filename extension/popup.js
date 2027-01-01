const { CATEGORIES, SITE_KEYS, load, onChange, isPaused, isWinter, actions, validate } = CPPSettings;
const { $, t, icon, translate, save, snow } = CPPUI;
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
    // Without site access Chrome hides the address, so ask about access first.
    const allowed = await chrome.permissions.contains({ origins: SITE_KEYS.map((k) => `${new URL(SITES[k].home).origin}/*`) });
    if (!tab?.url || !/^https:/.test(tab.url) || !find(new URL(tab.url))) return { state: allowed ? "elsewhere" : "noAccess" };
    const requestId = ++requestNo;
    const late = new Promise((resolve) => setTimeout(resolve, 1200, null));
    const reply = await Promise.race([
        chrome.tabs.sendMessage(tabId, { type: "cpp-get-status", requestId }).catch(() => null), late,
    ]);
    const current = reply?.requestId === requestId && reply.version === chrome.runtime.getManifest().version;
    return current ? reply : { state: "reload" };
}
async function refresh() {
    try { page = await askPage(); } catch { page = { state: "reload" }; }
    drawStatus();
}

const TONES = { active: "ok", covered: "ok", limited: "warn", reload: "warn", noAccess: "warn" };
function drawStatus() {
    const { state } = page;
    let title = t(`s_${state}`), sub = t(`s_${state}Sub`);
    if (state === "active" || state === "limited") {
        const { items, masked } = page.coverage;
        sub = t(`s_${state}Sub`, { m: masked, n: items });
        if (state === "active" && page.presentation) title = t("s_present");
    }
    if (state === "paused") sub = t("s_pausedSub", { t: new Date(page.pausedUntil).toLocaleTimeString(CPPUI.lang(), { hour: "numeric", minute: "2-digit" }) });
    if (state === "siteOff") title = t("s_siteOff", { s: SITES[page.site].title });
    if (page.storageError) sub = t("s_storage");
    $("hero").dataset.tone = TONES[state] || "none";
    $("hero").dataset.state = state;
    // Only touch the live region on a real change, so it is announced once.
    if ($("statusTitle").textContent !== title) $("statusTitle").textContent = title;
    if ($("statusSub").textContent !== sub) $("statusSub").textContent = sub;

    const fix = { reload: "reload", siteOff: "siteOn" }[state];
    $("fixBtn").hidden = !fix;
    $("openSites").hidden = state !== "elsewhere";
    $("mainBtn").hidden = !!fix || state === "elsewhere";
    if (fix) $("fixBtn").textContent = t(fix);
}

function draw() {
    CPPTheme.set(settings.theme);
    translate(settings.lang);
    snow($("hero"), isWinter(settings), 22);
    const on = settings.enabled && !isPaused(settings);
    const full = settings.mode === "full" || settings.presentation;
    $("mainBtn").textContent = t(on ? "turnOff" : "turnOn");
    $("mainBtn").classList.toggle("off", on);
    $("pauseBtn").textContent = t("pause");
    $("pauseBtn").disabled = !on;
    $("pauseBtn").style.opacity = on ? "" : "0.55";
    $("coverBtn").innerHTML = icon(settings.cover ? "eye" : "eyeOff");
    $("coverBtn").append(t(settings.cover ? "uncover" : "coverNow"));
    $("modeFull").setAttribute("aria-pressed", String(full));
    $("modeCustom").setAttribute("aria-pressed", String(!full));
    $("modeCustom").disabled = settings.presentation;
    $("presentation").checked = settings.presentation && on;
    for (const c of CATEGORIES) {
        const chip = $(`chip-${c}`), active = full || settings[c];
        chip.setAttribute("aria-pressed", String(active));
        chip.disabled = full;
        chip.querySelector(".chip-state").textContent = t(active ? "on" : "off");
    }
    for (const k of SITE_KEYS) {
        $(`site-${k}`).setAttribute("aria-pressed", String(settings[k]));
        $(`site-${k}`).querySelector(".chip-state").textContent = t(settings[k] ? "on" : "off");
    }
    drawStatus();
}

const change = async (patch) => {
    const next = await save(patch, draw);
    if (next) { settings = next; draw(); }
    setTimeout(refresh, 120);
};

$("mainBtn").addEventListener("click", () => change(actions.toggleMasking));
$("pauseBtn").addEventListener("click", () => change(actions.pause(10)));
$("coverBtn").addEventListener("click", () => change(actions.toggleCover));
$("presentation").addEventListener("change", () => change(actions.togglePresentation));
$("modeFull").addEventListener("click", () => change({ mode: "full" }));
$("modeCustom").addEventListener("click", () => change({ mode: "custom" }));
$("themeBtn").addEventListener("click", () => change({ theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" }));
$("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("fixBtn").addEventListener("click", async () => {
    if (page.state === "reload") { await chrome.tabs.reload(tabId); setTimeout(refresh, 1500); }
    else change({ [page.site]: true });
});
for (const k of SITE_KEYS) {
    $(`site-${k}`).addEventListener("click", () => change((s) => ({ [k]: !s[k] })));
    $(`open-${k}`).addEventListener("click", () => { chrome.tabs.create({ url: SITES[k].home }); window.close(); });
}
for (const c of CATEGORIES) $(`chip-${c}`).addEventListener("click", () => change((s) => ({ [c]: !s[c] })));

onChange((next) => { settings = next; draw(); });
draw();
load().then((s) => { settings = s; draw(); }, () => CPPUI.toast("s_storage", true));
refresh();
setInterval(refresh, 1500);
