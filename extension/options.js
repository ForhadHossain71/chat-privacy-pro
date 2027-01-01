const { CATEGORIES, SITE_KEYS, THEMES, follow, validate } = CPPSettings;
const { $, t, icon, translate, save, toast, celebrate } = CPPUI;

let settings = validate({});

// ---- Rows are built from one list, so labels and behaviour cannot drift ------
const ACCENT = "var(--accent-text)";
const row = ({ id, iconName = id, label = id, color = ACCENT, desc = `${label}Desc`, control }) => `
    <div class="row" id="row-${id}">
        <div class="row-info">
            <div class="row-icon" style="--c:${color}">${icon(iconName)}</div>
            <div>
                <div class="row-label" id="l-${id}" data-t="${label}"></div>
                ${desc ? `<div class="row-desc" id="d-${id}" data-t="${desc}"></div>` : ""}
            </div>
        </div>
        ${control}
    </div>`;
const named = (id, desc = true) => `aria-labelledby="l-${id}"${desc ? ` aria-describedby="d-${id}"` : ""}`;
const toggle = (id, opts = {}) => row({ id, ...opts, control: `<span class="switch"><input type="checkbox" role="switch" id="${id}" ${named(id)}><span class="slider"></span></span>` });
const select = (id, values, prefix, opts = {}) => row({
    id, ...opts,
    control: `<select id="${id}" ${named(id, opts.desc !== null)}>${values.map((v) => `<option value="${v}" data-t="${prefix}_${v}"></option>`).join("")}</select>`,
});
const section = (title, body) => `<section class="group"><h2 class="section-label" data-t="${title}"></h2><div class="card">${body}</div></section>`;

$("sections").innerHTML =
    section("sec_masking",
        toggle("enabled", { iconName: "shield", label: "masking" }) +
        toggle("presentation", { iconName: "screen" }) +
        toggle("everything", { iconName: "lock" }) +
        `<div class="note" id="fullHint" data-t="fullHint"></div>` +
        CATEGORIES.map((c) => toggle(c, { color: `var(--c-${c})` })).join("")) +
    section("sites",
        SITE_KEYS.map((k) => toggle(k, { iconName: "globe" })).join("") +
        toggle("wholeSite", { iconName: "window" })) +
    section("sec_look",
        select("peek", ["hover", "delay", "hold", "never"], "peek", { iconName: "eye" }) +
        row({ id: "strength", iconName: "blur", control: `<input type="range" id="strength" min="6" max="24" step="1" ${named("strength")}>` }) +
        toggle("hideTitle", { iconName: "tab" }) +
        `<div class="demo" id="demo"><div class="demo-title" data-t="demo"></div><b data-t="demoName"></b><span data-t="demoMsg1"></span><span data-t="demoMsg2"></span></div>`) +
    section("sec_auto",
        toggle("awayOnBlur", { iconName: "window" }) +
        select("idleSeconds", [0, 30, 60, 300, 900], "idle", { iconName: "clock", label: "idle" })) +
    section("sec_shortcuts",
        [["toggle-masking", "sc_toggle"], ["toggle-presentation", "sc_present"], ["toggle-cover", "sc_cover"]]
            .map(([id, label]) => row({ id, iconName: "key", label, desc: null, control: `<kbd id="${id}"></kbd>` })).join("") +
        `<div class="foot-row"><button type="button" class="small-btn" id="shortcutsBtn" data-t="changeShortcuts"></button><p class="row-desc"><span data-t="shortcutsHelp"></span> <kbd>chrome://extensions/shortcuts</kbd></p></div>`) +
    section("sec_app",
        select("theme", ["system", "light", "dark"], "theme", { iconName: "sun", desc: null }) +
        row({
            id: "lang", iconName: "globe", desc: null,
            control: `<select id="lang" ${named("lang", false)}><option value="auto" data-t="lang_auto"></option><option value="en" lang="en">English</option><option value="bn" lang="bn">বাংলা</option></select>`,
        }) +
        select("festive", ["auto", "off"], "festive", { iconName: "snow" }) +
        select("themePreview", ["none", ...THEMES], "th", { iconName: "eye" }) +
        `<div class="foot-row"><button type="button" class="small-btn" id="resetBtn" data-t="reset"></button></div>`);

$("version").textContent = chrome.runtime.getManifest().version;
$("welcomeCard").hidden = location.hash !== "#welcome";

let commands = [];
function draw() {
    CPPTheme.set(settings.theme);
    translate(settings.lang);
    celebrate(settings, document.body, 32, $("greeting"));
    $("themePreview").disabled = settings.festive === "off";
    $("row-themePreview").classList.toggle("disabled", settings.festive === "off");
    const full = settings.mode === "full" || settings.presentation;
    $("everything").checked = full;
    $("everything").disabled = settings.presentation;
    $("row-everything").classList.toggle("disabled", settings.presentation);
    $("fullHint").hidden = !full || settings.presentation;
    for (const c of CATEGORIES) {
        $(c).checked = full || settings[c];
        $(c).disabled = full;
        $(`row-${c}`).classList.toggle("disabled", full);
    }
    for (const k of ["enabled", "presentation", "hideTitle", "awayOnBlur", "wholeSite", ...SITE_KEYS]) $(k).checked = settings[k];
    for (const k of ["peek", "idleSeconds", "theme", "lang", "festive", "themePreview", "strength"]) $(k).value = String(settings[k]);
    $("demo").classList.toggle("masked", settings.enabled);
    $("demo").dataset.peek = settings.presentation && settings.peek !== "never" ? "hold" : settings.peek;
    $("demo").style.setProperty("--demo-blur", `${settings.strength}px`);
    for (const c of commands) if ($(c.name)) $(c.name).textContent = c.shortcut || t("notSet");
}

const change = async (patch, message = "saved") => {
    const next = await save(patch, draw);
    if (next) toast(message);   // the change itself comes back through follow()
};

for (const k of [...CATEGORIES, ...SITE_KEYS, "wholeSite", "hideTitle", "awayOnBlur"]) $(k).addEventListener("change", (e) => change({ [k]: e.target.checked }));
$("enabled").addEventListener("change", (e) => change(e.target.checked ? { enabled: true, pausedUntil: 0 } : { enabled: false, presentation: false }));
$("presentation").addEventListener("change", (e) => change(e.target.checked ? { presentation: true, enabled: true, pausedUntil: 0 } : { presentation: false }));
$("everything").addEventListener("change", (e) => change({ mode: e.target.checked ? "full" : "custom" }));
for (const k of ["peek", "theme", "lang", "festive", "themePreview"]) $(k).addEventListener("change", (e) => change({ [k]: e.target.value }));
$("idleSeconds").addEventListener("change", (e) => change({ idleSeconds: Number(e.target.value) }));
$("strength").addEventListener("input", (e) => $("demo").style.setProperty("--demo-blur", `${e.target.value}px`));
$("strength").addEventListener("change", (e) => change({ strength: Number(e.target.value) }));
$("resetBtn").addEventListener("click", () => { $("resetDialog").returnValue = ""; $("resetDialog").showModal(); });
$("resetDialog").addEventListener("close", () => { if ($("resetDialog").returnValue === "yes") change(() => validate({}), "resetDone"); });
$("shortcutsBtn").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));

const readShortcuts = async () => { commands = await chrome.commands.getAll(); draw(); };
window.addEventListener("focus", readShortcuts);
draw();
follow((next) => { settings = next; draw(); }, () => toast("s_storage", true));
readShortcuts();
