// Loads the real extension in real Chrome and serves a made-up page at each
// site's address. No account, no network, no npm packages.
//   node tests/run.mjs              all groups, two Chromes at a time
//   node tests/run.mjs x            one group: logic, ui, messenger, instagram, x, telegram, telegramA
//   node tests/run.mjs ui --shots   also save screenshots to tests/shots
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";
import { launch, sleep } from "./cdp.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const EXT = join(here, "../extension");
const HTML = readFileSync(join(here, "fixture.html"), "utf8");
const SHOTS = process.argv.includes("--shots");
const SITES = {
    messenger: { chat: "https://www.facebook.com/messages/t/1/", feed: "https://www.facebook.com/", title: "Messenger" },
    instagram: { chat: "https://www.instagram.com/direct/inbox/", feed: "https://www.instagram.com/", title: "Instagram" },
    x: { chat: "https://x.com/i/chat", feed: "https://x.com/home", title: "X" },
    telegram: { chat: "https://web.telegram.org/k/", title: "Telegram" },
    telegramA: { chat: "https://web.telegram.org/a/", title: "Telegram" },
};
let passed = 0; const failures = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function check(name, actual, expected = true) {
    const ok = typeof expected === "function" ? expected(actual) : same(actual, expected);
    if (ok) passed++; else failures.push(name);
    console.log(`${ok ? "  ok  " : " FAIL "} ${name}${ok ? "" : `\n        got ${JSON.stringify(actual)}`}`);
}
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; let v; do { v = await fn(); if (v) return v; await sleep(40); } while (Date.now() < end); return v; };
function finish() {
    console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? `:\n - ${failures.join("\n - ")}` : ""}`);
    process.exit(failures.length ? 1 : 0);
}

const GROUPS = ["logic", "ui", ...Object.keys(SITES)];
const only = process.argv.slice(2).find((a) => GROUPS.includes(a));
if (!only) {
    const queue = [...GROUPS]; let bad = 0;
    const worker = async () => {
        for (let g; (g = queue.shift());) await new Promise((resolve) => {
            let text = "";
            const p = spawn(process.execPath, [fileURLToPath(import.meta.url), g, ...process.argv.slice(2)]);
            for (const io of [p.stdout, p.stderr]) io.on("data", (d) => { text += d; });
            p.on("exit", (code) => { console.log(`\n===== ${g}\n${text}`); if (code) bad++; resolve(); });
        });
    };
    await Promise.all([worker(), worker()]);
    console.log(bad ? `\n${bad} group(s) FAILED` : "\nALL GROUPS PASSED");
    process.exit(bad ? 1 : 0);
}

if (only === "logic") {
    const ctx = vm.createContext({ chrome: {}, Intl });
    for (const f of ["shared/settings.js", "shared/strings.js", "shared/seasons.js", "content/sites.js"]) vm.runInContext(readFileSync(join(EXT, f), "utf8"), ctx);
    const { validate, effective, actions, SITE_KEYS } = ctx.CPPSettings;
    const { find, SITES: S } = ctx.CPPSites;
    const d = validate({});
    check("defaults mask everything on all four sites", SITE_KEYS.map((k) => effective(d, k).mode), ["full", "full", "full", "full"]);
    check("damaged values fall back to defaults", validate({ enabled: "no", strength: 999, peek: "x", mode: null, x: 3 }), d);
    check("one site off leaves the others on", SITE_KEYS.map((k) => effective({ ...d, x: false }, k).mode), ["full", "full", "off", "full"]);
    check("a site turned off stays off when idle", effective({ ...d, x: false }, "x", { away: true }).mode, "off");
    check("away masks even when the main switch is off", effective({ ...d, enabled: false }, "x", { away: true }).mode, "full");
    const paused = { ...d, ...actions.pause(10)(d) };
    check("pause, then back by itself", [effective(paused, "x").mode, effective(paused, "x", { now: Date.now() + 601000 }).mode], ["off", "full"]);
    check("resume ends a pause at once", effective({ ...paused, ...actions.resume(paused) }, "x").mode, "full");
    check("Presentation Mode forces hold to peek, but respects never", ["hover", "never"].map((peek) => effective({ ...d, peek, presentation: true }, "x").peek), ["hold", "never"]);

    // The first read answers late; a change that came meanwhile must win.
    {
        let answer, listener; const got = [];
        ctx.chrome.storage = { local: { get: () => new Promise((r) => { answer = r; }) }, onChanged: { addListener: (f) => { listener = f; }, removeListener() {} } };
        ctx.CPPSettings.follow((s) => got.push(s.strength));
        listener({ settings: { newValue: { strength: 20 } } }, "local");
        answer({ settings: { strength: 8 } }); await sleep(5);
        check("a slow first read never overwrites a newer change", got, [20]);
    }

    console.log("\nSeason and festival themes");
    const { choose, current, easter, orthodoxEaster, LOOKS } = ctx.CPPSeasons, THEMES = ctx.CPPSettings.THEMES;
    const on = (day, zone = "Europe/Berlin") => choose(new Date(`${day}T10:00:00Z`), zone);
    const days = (...list) => list.map((x) => on(x));
    check("seasons in the north", days("2026-01-15", "2025-04-10", "2026-07-15", "2026-10-05"), ["winter", "spring", "summer", "autumn"]);
    check("seasons in the south", ["2026-01-15", "2025-04-10", "2026-07-15", "2026-10-05"].map((x) => on(x, "Australia/Sydney")), ["summer", "autumn", "winter", "spring"]);
    check("monsoon in Dhaka, June to September", ["2026-05-20", "2026-06-10", "2026-07-15", "2026-09-15", "2026-10-05"].map((x) => on(x, "Asia/Dhaka")), ["spring", "monsoon", "monsoon", "monsoon", "autumn"]);
    check("Ramadan", days("2025-03-05", "2026-02-25", "2027-02-20"), ["ramadan", "ramadan", "ramadan"]);
    check("Eid al-Fitr and Eid al-Adha", days("2025-03-31", "2026-03-20", "2026-03-21", "2025-06-06", "2026-05-27", "2026-05-28"), Array(6).fill("eid"));
    check("Hijri new year, Ashura, Rabi al-Awwal", days("2026-06-16", "2026-06-25", "2026-08-25"), ["hijri", "ashura", "mawlid"]);
    const iso = (x) => new Date(x).toISOString().slice(0, 10);
    check("Easter, Western", [2024, 2025, 2026, 2027, 2038].map((y) => iso(easter(y))), ["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"]);
    check("Easter, Orthodox", [2024, 2025, 2026, 2027].map((y) => iso(orthodoxEaster(y))), ["2024-05-05", "2025-04-20", "2026-04-12", "2027-05-02"]);
    check("Lunar New Year, also 2027", days("2025-01-29", "2026-02-17", "2027-02-06"), ["lunar", "lunar", "lunar"]);
    check("Hanukkah, first and last day", days("2025-12-15", "2025-12-22", "2026-12-05", "2026-12-12", "2026-12-13"), ["hanukkah", "hanukkah", "hanukkah", "hanukkah", "winter"]);
    check("Diwali, published dates 2023 to 2027", days("2023-11-12", "2024-10-31", "2025-10-20", "2026-11-08", "2027-10-29"), Array(5).fill("diwali"));
    check("Holi, published dates 2023 to 2027", days("2023-03-08", "2024-03-25", "2025-03-14", "2026-03-04", "2027-03-22"), Array(5).fill("holi"));
    check("Durga Puja, the eighth day 2023 to 2027", days("2023-10-22", "2024-10-11", "2025-09-30", "2026-10-19", "2027-10-07"), Array(5).fill("durga"));
    check("Vesak, published dates 2023 to 2027", days("2023-05-05", "2024-05-23", "2025-05-12", "2026-05-01", "2027-05-20"), Array(5).fill("vesak"));
    check("fixed days", days("2026-12-31", "2027-01-01", "2025-02-14", "2025-02-21", "2026-04-22", "2026-10-31", "2026-12-24", "2026-12-25", "2026-04-14"), ["newyear", "newyear", "valentine", "language", "earth", "halloween", "christmas", "christmas", "boishakh"]);
    check("no fixed day a day early or late", days("2026-12-30", "2027-01-02", "2025-02-13", "2025-02-15", "2026-12-23", "2026-12-26"), Array(6).fill("winter"));
    check("Bangladesh days only in Dhaka", [on("2026-03-26", "Asia/Dhaka"), on("2026-12-16", "Asia/Dhaka"), on("2026-03-26"), on("2026-12-16")], ["independence", "victory", "spring", "winter"]);
    check("a festival wins over a fixed day, and both over the season", [on("2026-06-25", "Asia/Dhaka"), on("2029-02-14"), on("2026-02-21")], ["ashura", "eid", "ramadan"]);
    check("the day is the local one", [choose(new Date("2026-12-31T20:00:00Z"), "Asia/Dhaka"), choose(new Date("2027-01-02T03:00:00Z"), "America/New_York")], ["newyear", "newyear"]);
    check("old winter setting: auto, off, on", ["auto", "off", "on"].map((winter) => { const s = validate({ winter }); return [s.festive, s.themePreview, "winter" in s]; }), [["auto", "none", false], ["off", "none", false], ["auto", "winter", false]]);
    check("migration happens once", validate({ winter: "on", festive: "auto", themePreview: "none" }).themePreview, "none");
    const july = [new Date("2026-07-15T10:00:00Z"), "Europe/Berlin"];
    check("Auto, preview, and Off for everything", [current(d, ...july), current({ ...d, themePreview: "eid" }, ...july), current({ ...d, festive: "off", themePreview: "eid" }, ...july)], ["summer", "eid", null]);
    check("every theme has a look and a name", THEMES.filter((k) => !LOOKS[k] || !ctx.CPPStrings.en[`th_${k}`]), []);
    check("greetings are one short line", Object.values(ctx.CPPStrings).flatMap((s) => Object.keys(s).filter((k) => k.startsWith("gr_") && s[k].length > 32)), []);
    check("themes never reach the chat pages", JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8")).content_scripts.flatMap((s) => s.js).filter((f) => /season|ui\.js|strings/.test(f)), []);
    console.log("");
    const at = (u) => { const l = new URL(u), k = find(l); return k && `${k}:${S[k].isLogin(l) ? "login" : S[k].isChat(l) ? "chat" : "other"}`; };
    check("addresses are recognised", ["https://www.facebook.com/messages/e2ee/t/1", "https://www.facebook.com/messenger_media/?attachment_id=1", "https://www.facebook.com/messagesfoo", "https://www.messenger.com/t/1", "https://www.instagram.com/direct/t/1/", "https://www.instagram.com/directory", "https://x.com/i/chat/1-2", "https://x.com/messages", "https://x.com/i/flow/login", "https://web.telegram.org/k/#@a", "https://example.com/"].map(at),
        ["messenger:chat", "messenger:chat", "messenger:other", "messenger:chat", "instagram:chat", "instagram:other", "x:chat", "x:chat", "x:login", "telegram:chat", null]);
    const man = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));
    check("manifest covers every site address", Object.values(S).flatMap((s) => s.hosts).every((h) => man.host_permissions.includes(`https://${h}/*`) && man.content_scripts[0].matches.includes(`https://${h}/*`)));
    {
        const text = JSON.stringify(man), names = [...text.matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]);
        const [en, bn] = ["en", "bn"].map((l) => JSON.parse(readFileSync(join(EXT, `_locales/${l}/messages.json`), "utf8")));
        check("manifest texts exist in English and Bangla", [names.length, names.every((n) => en[n]?.message && bn[n]?.message), Object.keys(en).length === Object.keys(bn).length, en.description.message.length <= 132 && bn.description.message.length <= 132], [5, true, true, true]);
        check("permissions are the same as in 1.0.0", [man.permissions, man.host_permissions.length, man.optional_permissions], [["storage", "scripting"], 6, undefined]);
    }
    check("English and Bangla have the same strings", Object.keys(ctx.CPPStrings.bn).sort(), Object.keys(ctx.CPPStrings.en).sort());
    const used = new Set(["popup.html", "popup.js", "options.html", "options.js"].flatMap((f) => [...readFileSync(join(EXT, f), "utf8").matchAll(/data-t(?:-label)?="([\w]+)"|\bt\("(\w+)"/g)].map((m) => m[1] || m[2])));
    check("every text used in the pages exists", [...used].filter((k) => !(k in ctx.CPPStrings.en)), []);
    execFileSync(process.execPath, [join(here, "../tools/build.mjs"), "--check"], { stdio: "inherit" });
    finish();
}

const chrome = await launch();
const targets = async () => (await chrome.send("Target.getTargets")).targetInfos;
async function open(url) {
    const page = await chrome.newPage();
    page.on((m) => {
        if (m.method !== "Fetch.requestPaused") return;
        const { requestId, resourceType } = m.params, isPage = resourceType === "Document";
        page.send("Fetch.fulfillRequest", { requestId, responseCode: isPage ? 200 : 404, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(isPage ? HTML : "").toString("base64") }).catch(() => {});
    });
    await page.send("Page.enable");
    await page.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    page.goto = async (u) => { await page.send("Page.navigate", { url: u }); await until(() => page.evaluate(`document.readyState==='complete'&&location.href.startsWith(${JSON.stringify(u.split("?")[0])})`).catch(() => false)); await sleep(250); };
    await page.goto(url);
    return page;
}

try {
    const early = await open(SITES[only]?.chat || SITES.x.chat);   // a tab older than the extension
    const { id } = await chrome.send("Extensions.loadUnpacked", { path: EXT });
    const base = `chrome-extension://${id}/`;
    const ext = await chrome.newPage(`${base}options.html`);
    await sleep(400);
    let page = early;
    const set = async (patch, whole = false) => {
        await ext.evaluate(whole ? `chrome.storage.local.set({settings:${JSON.stringify(patch)}}).then(()=>1)` : `CPPSettings.update(${JSON.stringify(patch)}).then(()=>1)`);
        await sleep(150);
    };
    const reset = (patch = {}) => set(patch, true);
    const status = () => ext.evaluate(`(async()=>{for(const t of await chrome.tabs.query({})){const r=await chrome.tabs.sendMessage(t.id,{type:"cpp-get-status",requestId:7}).catch(()=>null);if(r)return r}})()`);
    const E = (e) => page.evaluate(e);
    const shot = async (p, name) => { mkdirSync(join(here, "shots"), { recursive: true }); writeFileSync(join(here, "shots", `${name}.png`), Buffer.from((await p.send("Page.bringToFront").then(() => sleep(500)).then(() => p.send("Page.captureScreenshot", { format: "png" }))).data, "base64")); };
    await until(async () => (await targets()).some((t) => t.url.endsWith("#welcome")), 10000);

    if (SITES[only]) {
        const site = SITES[only];
        check("already open tab is masked without a reload", await until(() => early.evaluate("document.documentElement.dataset.cppMode==='full'&&!shownItems().length")));
        await page.send("Page.bringToFront");
        const controls = () => E("[...document.querySelectorAll('[data-control]')].filter(masked).map(e=>e.textContent||e.tagName)");

        console.log("\nLeaks (every frame sampled)");
        await page.goto(site.chat);
        check("cold load: nothing private in any frame", await E("leaks"), []);
        check("frames were really sampled", await until(() => E("frames_>5")));
        check("still nothing after those frames", await E("leaks"), []);
        for (let i = 0; i < 3; i++) await page.goto(site.chat);
        check("three reloads: no leak", await E("leaks"), []);
        await page.goto(`${site.chat}?page=slow`); await sleep(600);
        check("slow start: no leak", [await E("leaks"), await E("!!document.querySelector('[data-private]')")], [[], true]);
        await E("(async()=>{for(let i=0;i<60;i++){say('live '+i);await new Promise(r=>setTimeout(r,16))}})()");
        check("60 fast messages: no leak", await E("leaks"), []);
        await E("(async()=>{const e=document.querySelector('#log [data-private=messages]');e.firstChild.data='edited in place';document.querySelectorAll('[data-private=list]')[1].textContent='Recycled';await new Promise(r=>setTimeout(r,80))})()");
        check("edited and recycled text: no leak", await E("leaks"), []);
        await E("(async()=>{mount.innerHTML='<section><p data-private=messages>new design with a secret</p>loose <em data-private=messages>words</em><img width=40 height=40 data-private=media src=\"'+PIC+'\"></section>';await new Promise(r=>setTimeout(r,80))})()");
        check("site redesigned with no known marker: still masked", [await E("leaks"), (await status()).state], [[], "active"]);
        await E("(async()=>{const h=document.createElement('div');h.attachShadow({mode:'open'}).innerHTML='<p data-private=messages>shadow secret</p>';mount.append(h);await new Promise(r=>setTimeout(r,80))})()");
        check("text in a shadow root: masked", await E("leaks"), []);

        await E("(async()=>{mount.insertAdjacentHTML('beforeend','<div><p style=\"display:contents\"><i style=\"display:contents\" data-private=messages>text without a box</i></p></div>');await new Promise(r=>setTimeout(r,80))})()");
        check("text in elements without a box: masked", [await E("leaks"), (await status()).state], [[], "active"]);

        console.log("\nChat inside a shadow root");
        for (const [name, call] of [["made late", "shadowChat('open')"], ["closed", "shadowChat('closed')"], ["made before it is on the page", "shadowChat('open',true)"]]) {
            await E(`${call},new Promise(r=>setTimeout(r,250))`);
            await E("(async()=>{for(let i=0;i<20;i++){slog_().insertAdjacentHTML('beforeend',P.msg('live '+i));await new Promise(r=>setTimeout(r,16))}})()".replace("slog_()", "sroot.getElementById('slog')"));
            check(`${name}: no leak in any frame`, [await E("leaks"), await E("deep('[data-private]').length>30"), (await status()).state], [[], true, "active"]);
        }
        await E("sroot.adoptedStyleSheets=[],sroot.getElementById('slog').insertAdjacentHTML('beforeend',P.msg('after')),new Promise(r=>setTimeout(r,80))");
        check("page replacing its styles there: no leak after the next change", await E("shownItems()"), []);
        await E("leaks.length=0");
        await E("(async()=>{for(const a of ['mode','area','on'])document.documentElement.removeAttribute('data-cpp-'+a);await new Promise(r=>setTimeout(r,80))})()");
        check("page removing our flags: no leak", await E("leaks"), []);

        console.log("\nThe page tries to switch it off");
        await page.goto(site.chat);
        await E("(async()=>{for(const n of ['cpp-takeover','cpp-shadow'])for(const e of [document,document.body,log])e.dispatchEvent(new CustomEvent(n,{bubbles:true,composed:true}));for(let i=0;i<20;i++){say('after the event '+i);await new Promise(r=>setTimeout(r,16))}})()");
        check("forged takeover event: new messages still masked in every frame", [await E("leaks"), await E("shownItems()"), (await status()).state], [[], [], "active"]);
        await E("(async()=>{const f=document.createElement('div');Object.defineProperty(f,'shadowRoot',{value:document.createElement('p')});mount.append(f);f.dispatchEvent(new CustomEvent('cpp-shadow',{bubbles:true,composed:true}));f.remove();say('after the fake');await new Promise(r=>setTimeout(r,60))})()");
        check("forged shadow root: nothing breaks", [await E("leaks"), (await status()).state], [[], "active"]);
        await E("(async()=>{for(let i=0;i<10;i++){document.querySelectorAll('[data-cpp-t]').forEach(e=>{e.removeAttribute('data-cpp-t');e.removeAttribute('data-cpp-edge')});await new Promise(r=>setTimeout(r,20))}})()");
        check("marks removed from messages and list: back before any frame", [await E("leaks"), await E("shownItems()")], [[], []]);
        await E("(async()=>{document.querySelectorAll('[data-cpp-t]').forEach(e=>e.setAttribute('data-cpp-t','none'));document.querySelectorAll('img,video,canvas').forEach(e=>e.setAttribute('data-cpp-wall',''));await new Promise(r=>setTimeout(r,60))})()");
        check("marks changed, photos declared wallpaper: no frame shows them", [await E("leaks"), await E("shownItems()")], [[], []]);
        await E("(async()=>{const r=document.documentElement;for(const a of [...r.attributes].map(a=>a.name).filter(n=>n.startsWith('data-cpp')))r.removeAttribute(a);r.style.setProperty('--cpp-blur','0px');await new Promise(r=>setTimeout(r,60))})()");
        check("all page flags removed: back before any frame", [await E("leaks"), await E("shownItems()"), (await status()).state, await E("document.documentElement.style.getPropertyValue('--cpp-blur')")], [[], [], "active", "12px"]);

        console.log("\nNot too much");
        await page.goto(site.chat);
        // The sites' own words stay readable, the same words in a message do not.
        await E(`(async()=>{mount.insertAdjacentHTML('afterbegin','<h1 class=w>Messages</h1><a class=w>Requests (2)</a><h3 class=w>No chats selected</h3><span class=w>·</span><input class=w placeholder="Search">'+(P===PAGES.telegram?'<span class="i18n w">Enable notifications to stay updated.</span><span class="tgico w">\\ue901</span>':''));
          mount.insertAdjacentHTML('beforeend','<h1 class=s>Messages from Ann</h1><span class=s>Requests are odd</span>');say('Delete');await new Promise(r=>setTimeout(r,80))})()`);
        check("the site's own words, icons and empty search box stay readable", await E("[...document.querySelectorAll('.w')].filter(masked).map(e=>e.outerHTML)"), []);
        check("similar text is still masked", await E("[...document.querySelectorAll('.s')].every(masked)"));
        check("the same word inside a message is masked", await E("masked([...document.querySelectorAll('#log [data-private=messages]')].findLast(e=>e.textContent.startsWith('Delete')))"));
        await E("document.querySelector('input.w').value='a secret',0");
        check("search box is masked as soon as it has text", await E("masked(document.querySelector('input.w'))"));

        // Small sections next to or inside each other: one blur each, with its own edges.
        await E(`(async()=>{mount.insertAdjacentHTML('beforeend','<section id=sec style="width:220px;font-size:14px"><div data-private=messages>Name of someone</div><div data-private=messages>loose <b data-private=messages>bold <i data-private=messages>both</i></b></div><div><span data-private=messages>a long message that goes over several lines until it is at the end, with <b>bold</b> in it</span></div><div data-private=messages style="border-radius:14px;background:#06c">bubble</div><h1 data-private=messages style="font-size:40px">Big</h1></section>');await new Promise(r=>setTimeout(r,80))})()`);
        const look = () => E(`[...sec.querySelectorAll('[data-private]')].map(e=>{let n=0;for(let p=e;p;p=p.parentElement)if(getComputedStyle(p).filter!=='none')n++;return n})`);
        check("sections are blurred once each, never twice", [await look(), await E("[...sec.querySelectorAll('[data-private]')].every(masked)")], [[1, 1, 1, 1, 1, 1, 1], true]);
        check("each section has its own edges, round ones keep their shape", await E("[sec.children[0],sec.children[1],sec.children[3]].map(e=>getComputedStyle(e).clipPath)"), (c) => /^inset/.test(c[0]) && /^inset/.test(c[1]) && c[2] === "border-box");
        check("a message of several lines is not cut to its first line", await E("(s=>[s.getClientRects().length>1,getComputedStyle(s).clipPath])(sec.querySelector('span'))"), [true, "none"]);
        await reset({ presentation: true });
        check("Presentation Mode: solid on every line", await E("(s=>[getComputedStyle(s).clipPath,getComputedStyle(s).filter.includes('brightness(0)'),getComputedStyle(sec.children[0]).clipPath.startsWith('inset')])(sec.querySelector('span'))"), ["none", true, true]);
        await reset({});
        check("blur grows with the text, so big text stays unreadable", await E("[sec.children[0],sec.children[4]].map(e=>parseFloat(getComputedStyle(e).filter.slice(5)))"), ([small, big]) => small >= 7 && big >= 21);
        if (SHOTS) { await E("sec.style.cssText+=';position:fixed;left:700px;top:200px;z-index:9;background:#fff;padding:20px',scrollTo(0,0)"); await shot(page, `${only}-sections`); }
        console.log("\nCoverage and choices");
        await page.goto(site.chat);
        check("menus and icons are not masked", await controls(), []);
        const s = await status();
        check("status: active and every item counted", [s.state, s.coverage.items > 10, s.coverage.items === s.coverage.masked], ["active", true, true]);
        check("status carries no page text", JSON.stringify(s), (j) => !/secret|Person|Ann/.test(j));
        check("tab title hidden", await E("document.title"), site.title);
        const NONE = { mode: "custom", list: false, messages: false, media: false, typing: false };
        for (const c of ["list", "messages", "media", "typing"]) {
            await reset({ ...NONE, [c]: true });
            const open_ = await E(`shownItems().filter(x=>x.startsWith('${c}')).length`);
            const s1 = await status();
            check(`Custom ${c}: all masked, and the status says so`, [open_, await E(`shownItems().length>0`), s1.state, s1.coverage.items > 0], [0, true, "active", true]);
        }
        await E("window.expectMasked=()=>false");
        await reset({});
        await E("document.head.insertAdjacentHTML('beforeend','<style id=zz>#log [data-cpp-t]{--cpp-m:0 !important}</style>')");
        check("limited when an item is not masked", (await status()).state, "limited");
        await E("zz.textContent='html:not(#a#b) [data-cpp-t],html:not(#a#b) :not(#c){filter:none !important}'");
        check("limited when the page overrides the blur but our marker is still there", [(await status()).state, await E("getComputedStyle(document.querySelector('#log [data-cpp-t]')).getPropertyValue('--cpp-m')")], ["limited", "1"]);
        await E("zz.remove(),0");
        await E("(()=>{const e=document.querySelector('#log [data-private=messages]');const b=document.createElement('b');b.textContent='no box';b.setAttribute('data-cpp-t','messages list');b.style.display='contents';e.parentElement.before(b)})(),document.querySelector('#log').firstElementChild&&0");
        check("the live check judges text without a box by what covers it", (await status()).coverage.masked === (await status()).coverage.items, await E("masked([...document.querySelectorAll('b')].find(e=>e.textContent==='no box'))"));
        await E("mount.insertAdjacentHTML('beforeend','<div id=many style=\"position:fixed;inset:0;line-height:0\">'+'<b style=\"display:inline-block;width:7px;height:7px;overflow:hidden;font-size:4px\">q7</b>'.repeat(1100)+'</div>'),new Promise(r=>setTimeout(r,150))");
        { const s2 = await status(); check("more on screen than one check covers: says partly", [s2.state, s2.coverage.items, s2.coverage.masked], ["partial", 1000, 1000]); }
        await E("many.remove(),0");

        // Copying: masked text cannot be selected, what the user types can.
        await E("(()=>{const e=document.querySelector('#log [data-private=messages]');getSelection().selectAllChildren(document.body)})()");
        check("masked text cannot be selected or copied", await E("getSelection().toString()"), (s) => !/first|second|Person|preview/.test(s));
        check("the typing box still can", await E("(()=>{const b=document.querySelector('[contenteditable]');b.focus();document.execCommand('selectAll');const s=getSelection().toString();document.execCommand('insertText',false,'new draft');const r=[s.trim(),b.textContent.trim()];b.textContent='secret draft';b.blur();return r})()"), ["secret draft", "new draft"]);

        await reset({ enabled: false });
        check("turned off: everything visible", [await E("shownItems().length===document.querySelectorAll('[data-private]').length"), (await status()).state], [true, "off"]);
        await E("say('came while off')"); await reset({});
        check("turned on again: also what came meanwhile", await E("shownItems()"), []);
        await reset({ [only === "telegramA" ? "telegram" : only]: false });
        check("this site off: visible and says so", [await E("shownItems().length>0"), (await status()).state], [true, "siteOff"]);
        await reset({ cover: true });
        check("cover hides the page", [await E("getComputedStyle(document.body).visibility"), (await status()).state], ["hidden", "covered"]);
        await reset({});

        await E("shadowChat('open'),new Promise(r=>setTimeout(r,250))");
        await reset({ ...NONE, messages: true });
        check("Custom messages in a shadow root", await E("[shownItems().some(x=>x.startsWith('messages')),shownItems().length>0]"), [false, true]);
        await reset({ enabled: false });
        check("turned off: a shadow root is visible too", await E("shownItems().length===deep('[data-private]').length"));
        await reset({ presentation: true });
        check("Presentation Mode is solid in a shadow root", await E("getComputedStyle(sroot.querySelector('[data-private=list]')).filter"), (f) => f.includes("brightness(0)"));
        await reset({});
        { const [x, y] = await E("(()=>{const r=sroot.querySelector('[data-private=list]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
          await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); }
        const pair = () => E("[...sroot.querySelectorAll('[data-private=list]')].slice(0,3).map(e=>!masked(e))");
        await until(async () => (await pair())[0]);
        check("hover in a shadow root shows one row", await pair(), only === "x" ? [true, true, false] : ([a, , c]) => a && !c);
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1190, y: 790 });
        await page.goto(site.chat); await E("window.expectMasked=()=>false");

        console.log("\nPeek");
        const move = async (sel, n = 0) => { const [x, y] = sel ? await E(`(()=>{const r=document.querySelectorAll(${JSON.stringify(sel)})[${n}].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`) : [1190, 790]; await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await sleep(260); };
        const key = (type) => page.send("Input.dispatchKeyEvent", { type, key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18, modifiers: type === "keyDown" ? 1 : 0 });
        const L = "[data-private=list]", shown = (n) => E(`!masked(document.querySelectorAll('${L}')[${n}])`);
        await move(L, 0);
        await until(() => shown(0));
        check("hover shows that row, with its preview, and no other", [await shown(0), await shown(1), await shown(2)], [true, true, false]);
        check("looking on purpose is not reported as a leak", (await status()).state, "active");
        await key("keyDown"); await sleep(60);
        check("Alt is left to the browser when hovering is enough", await E("document.documentElement.hasAttribute('data-cpp-hold')"), false);
        await key("keyUp");
        await move(null);
        check("leaving masks it again", await shown(0), false);
        // The real mouse over every kind of item: clear while it is there, masked when it leaves.
        const clear = (sel, n = 0) => E(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${n}];for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.filter!=='none'||/inset|border-box/.test(s.clipPath))return false}return true})()`);
        for (const [name, sel] of [["a name", L], ["a message", "#log [data-private=messages]"], ["a photo", "#log img[data-private=media]"], ["the typing box", "[data-private=typing]"]]) {
            const before = await clear(sel);
            await move(sel); await until(() => clear(sel));
            const during = await clear(sel), others = await E("shownItems().length");
            await move(null);
            check(`cursor on ${name}: clear, then masked again`, [before, during, others < 6, await clear(sel), await E("shownItems()")], [false, true, true, false, []]);
        }
        await reset({ peek: "delay" });
        check("delayed peek: no browser tooltip over a masked name", await E("(()=>{const s=document.createElement('span');s.title='Full Name';mount.append(s);const r=getComputedStyle(s).pointerEvents;s.remove();return r})()"), "none");
        await reset({ peek: "never" }); await move(L, 0);
        check("peek never: the cursor shows nothing", await E("shownItems()"), []);
        await reset({ peek: "hold" }); await move(L, 0); const noAlt = await shown(0);
        await key("keyDown"); await until(() => shown(0)); const withAlt = await shown(0); await key("keyUp"); await sleep(80);
        check("peek with Alt: the cursor shows it only while Alt is down", [noAlt, withAlt, await shown(0)], [false, true, false]);
        await reset({}); await move(null);
        await reset({ presentation: true }); await move(L, 0);
        check("Presentation Mode: hover does nothing", await shown(0), false);
        check("Presentation Mode: masks are solid", await E(`getComputedStyle(document.querySelectorAll('${L}')[2]).filter`), (f) => f.includes("brightness(0)"));
        await key("keyDown"); await sleep(80);
        await until(() => shown(0));
        check("Presentation Mode: Alt and hover shows one row", [await shown(0), await shown(2)], [true, false]);
        await key("keyUp"); await sleep(80);
        check("releasing Alt masks at once", await shown(0), false);
        if (SHOTS) { await move(null); await shot(page, `${only}-presentation`); }
        await reset({}); await move(null);
        if (SHOTS) await shot(page, `${only}-everything`);

        console.log("\nSpeed with 1,000 messages on the page");
        const speed = async () => {
            await page.goto(site.chat);
            return E(`(async()=>{window.expectMasked=()=>false;log.innerHTML=Array.from({length:1000},(_,i)=>P.msg('m'+i)).join('');await new Promise(r=>setTimeout(r,900));const d=[];
              for(let i=0;i<40;i++){const a=performance.now();say('n'+i);await Promise.resolve();document.body.offsetHeight;d.push(performance.now()-a);await new Promise(r=>setTimeout(r,8))}
              d.sort((a,b)=>a-b);return [d[20],masked(log.lastElementChild.querySelector('[data-private]'))]})()`);
        };
        const fast = await speed(); await reset({ enabled: false }); const plain = await speed(); await reset({});
        console.log(`        one new message, median: ${fast[0].toFixed(1)} ms, without masking ${plain[0].toFixed(1)} ms`);
        // GitHub's shared computers are too uneven to judge time by; there only the masking counts.
        check("one new message fits in a 16 ms frame, and is masked", [fast[0] < 16 || !!process.env.GITHUB_ACTIONS, fast[1], plain[1]], [true, true, false]);

        if (site.feed) {
            console.log("\nRest of the site");
            await page.goto(site.feed);
            check("posts stay visible, floating chat masked in every frame", [await E("[...document.querySelectorAll('[data-post]')].some(masked)"), await E("leaks"), await E("document.querySelectorAll('[data-private]').length>0")], [false, [], true]);
            check("status says this is not a chat page", (await status()).state, "notChat");
            const path = new URL(site.chat).pathname, feed = new URL(site.feed).pathname;
            await E(`go('${path}'),new Promise(r=>setTimeout(r,100))`);
            check("moving to chats without a reload: no leak", [await E("leaks"), (await status()).state], [[], "active"]);
            await E(`go('${feed}'),new Promise(r=>setTimeout(r,100))`);
            check("and back: posts visible again", [await E("[...document.querySelectorAll('[data-post]')].some(masked)"), await E("leaks")], [false, []]);
            await E(`go('${path}',200),new Promise(r=>setTimeout(r,400))`);
            check("address first, chat later: no leak", await E("leaks"), []);
            await set({ wholeSite: true }); await page.goto(site.feed);
            check("whole site option masks posts too", await E("[...document.querySelectorAll('[data-post]')].every(masked)"));
        } else {
            console.log("\nSign-in page");
            await page.goto(`${site.chat}?page=login`);
            check("QR code and text usable", [await controls(), (await status()).state], [[], "login"]);
            await E("history.replaceState(null,'',location.pathname),mount.insertAdjacentHTML('beforeend',P.chat()),new Promise(r=>setTimeout(r,100))");
            check("chats appearing beside the sign-in page: masked in every frame", await E("leaks"), []);
        }
    }

    if (only === "ui") {
        console.log("\nShortcuts, badge, automatic");
        await page.goto(SITES.x.chat); await page.send("Page.bringToFront");
        const sw = await chrome.attach((await until(async () => (await targets()).find((t) => t.type === "service_worker" && t.url.startsWith(base)))).targetId);
        const press = async (c) => { await sw.evaluate(`chrome.commands.onCommand.dispatch("${c}")`); await sleep(300); return ext.evaluate("CPPSettings.load()"); };
        check("shortcut: masking off then on", [(await press("toggle-masking")).enabled, (await press("toggle-masking")).enabled], [false, true]);
        check("shortcuts: presentation and cover", [(await press("toggle-presentation")).presentation, (await press("toggle-cover")).cover], [true, true]);
        const badge = () => ext.evaluate(`(async()=>{const [t]=await chrome.tabs.query({url:"https://x.com/*"});return chrome.action.getBadgeText({tabId:t.id})})()`);
        await reset({});
        check("badge ON", await until(async () => (await badge()) === "ON"));
        await reset({ enabled: false });
        check("badge OFF", await until(async () => (await badge()) === "OFF"));
        await reset({ enabled: false, awayOnBlur: true });
        await E("window.dispatchEvent(new Event('blur')),new Promise(r=>setTimeout(r,80))");
        check("leaving the window masks everything", await E("shownItems()"), []);
        await reset({});

        await E("mount.insertAdjacentHTML('beforeend','<div id=many style=\"position:fixed;inset:0;line-height:0\">'+'<b style=\"display:inline-block;width:7px;height:7px;overflow:hidden;font-size:4px\">q7</b>'.repeat(1100)+'</div>')");
        check("badge ! when only partly checked", await until(async () => (await badge()) === "!"));
        await E("many.remove(),0");
        // Popup, settings page and service worker write at the same moment.
        const other = await chrome.newPage(`${base}options.html`); await sleep(300);
        await Promise.all([ext, other, sw].map((c, i) => c.evaluate(`(async()=>{for(let n=0;n<8;n++)await CPPSettings.update([{strength:7+n},{idleSeconds:n%2?30:60},{peek:n%2?"hold":"delay"}][${i}])})()`)));
        check("three places saving at once: nothing is lost", await ext.evaluate("CPPSettings.load().then(s=>[s.strength,s.idleSeconds,s.peek])"), [14, 30, "hold"]);
        await other.close(); await reset({});

        console.log("\nPopup");
        const popup = await chrome.newPage(`${base}popup.html`);
        await popup.send("Emulation.setDeviceMetricsOverride", { width: 330, height: 600, deviceScaleFactor: 2, mobile: false });
        await sleep(600);
        const P = (e) => popup.evaluate(e);
        check("other tab: never claims active, offers the four sites", await P("[hero.dataset.state,openSites.checkVisibility(),openSites.children.length]"), ["elsewhere", true, 4]);
        check("fits Chrome's 600 px limit", await P("document.documentElement.scrollHeight"), (h) => h <= 600);
        const pointAt = (url) => P(`(async()=>{const real=window.realQuery??=chrome.tabs.query.bind(chrome.tabs);chrome.tabs.query=async()=>real({url:${JSON.stringify(url)}});await refresh();return hero.dataset.state})()`);
        check("on X: shows the page's own answer", await pointAt("https://x.com/*"), "active");
        check("no error text or missing label", await P("document.body.innerText"), (t) => !/\bs_\w+|undefined|\{\w\}/.test(t));
        if (SHOTS) { await set({ theme: "light" }); await shot(popup, "popup-light"); }
        await P("document.getElementById('site-x').click(),new Promise(r=>setTimeout(r,500))");
        await until(() => P("hero.dataset.state==='siteOff'"));
        check("site chip turns X off", await P("[hero.dataset.state,document.getElementById('fixBtn').checkVisibility()]"), ["siteOff", true]);
        await P("fixBtn.click()");
        await until(() => P("hero.dataset.state==='active'")); // a busy computer answers at the popup's next check, 1.5 s later
        check("button turns X on again", await P("hero.dataset.state"), "active");
        await P("pauseBtn.click()"); await until(() => P("hero.dataset.state==='paused'"));
        const chips = "[...document.querySelectorAll('#chips .chip,#sites .chip')].map(c=>c.getAttribute('aria-pressed')+c.querySelector('.chip-state').textContent)";
        check("paused: Resume now, and choices read Chosen, not On", [await P("[pauseBtn.textContent,pauseBtn.disabled]"), await P(`[...new Set(${chips})]`)], [["Resume now", false], ["trueChosen"]]);
        await P("pauseBtn.click()"); await until(() => P("hero.dataset.state==='active'"));
        check("resume: masks at once", [await P("[hero.dataset.state,pauseBtn.textContent]"), await E("shownItems()"), await P(`[...new Set(${chips})]`)], [["active", "Pause 10 min"], [], ["trueOn"]]);
        await set({ presentation: true });
        check("Presentation Mode locks Everything and Custom", await P("[modeFull.disabled,modeCustom.disabled]"), [true, true]);
        await set({ presentation: false });
        await P("(async()=>{const real=askPage;let n=0;askPage=()=>{const mine=++n;return new Promise(r=>setTimeout(r,mine===1?400:20,{state:mine===1?'off':'waiting'}))};await Promise.all([refresh(),refresh()]);askPage=real})()");
        check("two questions at once: the newer answer stays", await P("hero.dataset.state"), "waiting");
        await P("(async()=>{window.realHas=chrome.permissions.contains;window.q2=chrome.tabs.query;chrome.tabs.query=async()=>[{id:1}];chrome.permissions.contains=async(o)=>!o.origins[0].includes('telegram');await refresh()})()");
        check("no access: names the one site and offers the extension page", await P("[hero.dataset.state,statusTitle.textContent,fixBtn.checkVisibility(),fixBtn.textContent,/Telegram/.test(statusSub.textContent)]"), ["noAccess", "No access to Telegram", true, "Open extension page", true]);
        check("and still fits 600 px", await P("document.documentElement.scrollHeight"), (h) => h <= 600);
        await P("fixBtn.click()");
        check("that button really opens the extension page", await until(async () => (await targets()).some((x) => x.url.includes("://extensions/?id="))));
        await P("(async()=>{chrome.permissions.contains=realHas;chrome.tabs.query=q2;await refresh()})()");
        await page.send("Page.bringToFront"); await popup.send("Page.bringToFront");
        await P("modeCustom.click(),new Promise(r=>setTimeout(r,250))"); await P("document.getElementById('chip-media').click(),new Promise(r=>setTimeout(r,250))");
        check("Custom: a chip click is saved", await ext.evaluate("CPPSettings.load().then(s=>[s.mode,s.media,s.list])"), ["custom", false, true]);
        await P("(()=>{window.realSet=chrome.storage.local.set;chrome.storage.local.set=()=>Promise.reject(new Error('disk'));document.getElementById('presentation').click()})(),new Promise(r=>setTimeout(r,300))");
        check("failed save: error shown, switch goes back", await P("[toast.classList.contains('error'),document.getElementById('presentation').checked]"), [true, false]);
        await P("chrome.storage.local.set=realSet,toast.className='toast'");

        console.log("\nAccessibility and settings page");
        const A11Y = `(()=>{const bad=[];const lum=(c)=>{const v=c.map(x=>x/255).map(x=>x<=.03928?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2]};
          const ctx=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true});const px=(layers)=>{ctx.clearRect(0,0,1,1);for(const l of layers){ctx.fillStyle=l;ctx.fillRect(0,0,1,1)}return [...ctx.getImageData(0,0,1,1).data].slice(0,3)};
          const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(w.nextNode()){const e=w.currentNode.parentElement;if(!w.currentNode.data.trim()||!e.checkVisibility()||e.closest('script,style,.toast,option,:disabled,.disabled'))continue;
          const layers=[];let grad=false;for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n);if(/gradient/.test(s.backgroundImage)&&n!==document.body)grad=true;layers.unshift(s.backgroundColor)}if(grad)continue;
          const bg=px(['#fff',...layers]);const fg=px([\`rgb(\${bg})\`,getComputedStyle(e).color]);const a=lum(bg),b=lum(fg);const r=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(r<4.5)bad.push(e.textContent.trim().slice(0,24)+' '+r.toFixed(2))}
          for(const i of document.querySelectorAll('input,select,button')){const n=(i.getAttribute('aria-labelledby')||'').split(' ').map(x=>document.getElementById(x)?.textContent).join('')||i.getAttribute('aria-label')||i.textContent.trim();if(!n&&!i.hidden)bad.push('no name: '+i.id)}return [...new Set(bad)]})()`;
        for (const [name, p] of [["popup", popup], ["settings", ext]]) for (const theme of ["light", "dark"]) {
            await reset({ theme, mode: "custom" }); await sleep(450);
            check(`${name}, ${theme}: contrast 4.5:1 and names on all controls`, await p.evaluate(A11Y), []);
        }
        await ext.evaluate("document.getElementById('telegram').click(),new Promise(r=>setTimeout(r,250))");
        check("settings: a site switch is saved", await ext.evaluate("CPPSettings.load().then(s=>s.telegram)"), false);
        await ext.send("Page.bringToFront");
        await ext.evaluate("shortcutsBtn.click()");
        check("Change shortcuts really opens the browser's shortcuts page", await until(async () => (await targets()).some((x) => x.url.endsWith("://extensions/shortcuts"))));
        await ext.send("Page.bringToFront"); await set({ strength: 20 });
        const press1 = async (k, code) => { for (const type of ["keyDown", "keyUp"]) await ext.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code, text: type === "keyDown" && k === "Enter" ? "\r" : undefined }); await sleep(250); };
        await ext.evaluate("resetBtn.focus(),0"); await press1("Enter", 13);
        check("reset asks first, with Cancel chosen", await ext.evaluate("[resetDialog.open,document.activeElement.value]"), [true, "no"]);
        await press1("Escape", 27);
        check("Escape keeps the settings", await ext.evaluate("CPPSettings.load().then(s=>[resetDialog.open,s.strength,s.telegram])"), [false, 20, false]);
        await ext.evaluate("resetBtn.focus(),0"); await press1("Enter", 13); await press1("Tab", 9); await press1("Enter", 13);
        check("with the keyboard only: Tab, Enter resets", await ext.evaluate("CPPSettings.load().then(s=>[resetDialog.open,s.strength,s.telegram,s.enabled,s.mode])"), [false, 12, true, true, "full"]);

        console.log("\nThemes");
        const layer = "document.querySelector('.season')";
        await reset({ themePreview: "eid" }); await sleep(200);
        check("preview shows in popup and settings, Auto stays saved", [await P(`[${layer}.dataset.theme,greeting.textContent]`), await ext.evaluate(`[${layer}.dataset.theme,greeting.textContent,festive.value]`)], [["eid", "Eid Mubarak"], ["eid", "Eid Mubarak", "auto"]]);
        check("few pieces, hidden from screen readers", [await P(`[${layer}.children.length,${layer}.getAttribute('aria-hidden')]`), await ext.evaluate(`${layer}.children.length`)], ([a, b]) => a[0] <= 20 && a[1] === "true" && b <= 46);
        const unreachable = `[...document.querySelectorAll('button,input,select,a')].filter(e=>e.checkVisibility()&&!e.disabled&&!e.closest('dialog')).filter(e=>{e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !h||h.closest('.season')||!(e===h||e.contains(h)||h.contains(e)||h.closest('.switch'))}).map(e=>e.id||e.textContent)`;
        check("a theme never blocks a click", [await P(unreachable), await ext.evaluate(unreachable)], [[], []]);
        // Pieces fade out at 66 px in the popup and 300 px from the middle in settings.
        check("no text stands on a theme", [await P("[...hero.querySelectorAll('h1,p,button')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().top-hero.getBoundingClientRect().top<66).length"), await ext.evaluate("(r=>r.width<=600)(document.querySelector('.page').getBoundingClientRect())")], [0, true]);
        for (const theme of ["light", "dark"]) {
            const bad = {};
            for (const themePreview of ["ramadan", "holi", "christmas"]) { await reset({ theme, themePreview, mode: "custom" }); await sleep(250); for (const p of [popup, ext]) Object.assign(bad, await p.evaluate(A11Y)); }
            check(`${theme} with a theme: contrast still 4.5:1`, bad, {});
        }
        for (const [name, p] of [["popup", popup], ["settings", ext]]) {
            await p.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
            check(`${name}: reduced motion stops all movement`, await p.evaluate(`[${layer}.checkVisibility(),document.getAnimations().filter(a=>a.playState==='running').length]`), [false, 0]);
            await p.send("Emulation.setEmulatedMedia", { features: [] });
        }
        await reset({ festive: "off", themePreview: "eid" }); await sleep(200);
        check("Off: no theme, no greeting, no preview", [await P(`[!${layer},greeting.hidden,tagline.checkVisibility()]`), await ext.evaluate(`[!${layer},themePreview.disabled]`)], [[true, true, true], [true, true]]);

        await reset({ lang: "bn", themePreview: "winter" }); await sleep(300);
        check("Bangla popup: language and size", await P("[document.documentElement.lang,document.documentElement.scrollHeight<=600,document.documentElement.scrollWidth<=330]"), ["bn", true, true]);
        if (SHOTS) {
            await reset({ lang: "bn", theme: "dark", mode: "custom", media: false }); await P("refresh()"); await shot(popup, "popup-dark-bn");
            await reset({ theme: "light", themePreview: "eid" }); await shot(popup, "popup-eid");
            await reset({ theme: "dark", themePreview: "ramadan" }); await shot(popup, "popup-ramadan");
            await reset({ theme: "light", themePreview: "eid" }); await ext.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1100, deviceScaleFactor: 1, mobile: false }); await ext.evaluate("scrollTo(0,0)"); await shot(ext, "settings-light");
        }

        console.log("\nUpdate and removal");
        await reset({}); await popup.close(); await page.goto(SITES.x.chat);
        // Starting in an open tab fails after the stylesheet went in.
        const bare = await open(SITES.x.chat);
        await bare.evaluate("document.documentElement.dataset.cppV");
        const tab = await sw.evaluate("chrome.tabs.query({url:'https://x.com/*'}).then(t=>t.at(-1).id)");
        const failing = (id) => `(async()=>{const real=chrome.scripting.executeScript;let n=0;chrome.scripting.executeScript=async(o)=>{if(o.files)throw new Error('no');return [{result:false}]};chrome.runtime.getManifest=()=>({content_scripts:[{css:['content/mask.css'],js:['x']}]});const r=await protect(${id});chrome.scripting.executeScript=real;delete chrome.runtime.getManifest;return r})()`;
        await bare.evaluate("window.expectMasked=()=>false");
        const blank = await chrome.newPage("about:blank");
        check("failed start is reported", await sw.evaluate(failing(tab)), false);
        await blank.close();
        check("and the page is not left hidden", await bare.evaluate("getComputedStyle(document.body).visibility"), "visible");
        await bare.close();

        await page.send("Page.bringToFront"); await E("leaks.length=0,window.sheets=()=>document.documentElement.dataset.cppV");
        const probe = "getComputedStyle(document.documentElement).getPropertyValue('--cpp-v-'+document.documentElement.dataset.cppV).trim()";
        // Messages keep coming all through it.
        const busy = E("(async()=>{for(let i=0;i<200;i++){say('live '+i);await new Promise(r=>setTimeout(r,16))}})()");
        await chrome.send("Extensions.loadUnpacked", { path: EXT });   // the same as the reload button
        await busy;
        await E("(async()=>{for(let i=0;i<20;i++){say('during the update '+i);await new Promise(r=>setTimeout(r,16))}})()");
        check("extension updated: masked in every frame, before and after", [await E("leaks"), await E("shownItems()"), await E(probe)], [[], [], "1"]);
        const again = await until(async () => { const w = (await targets()).find((x) => x.type === "service_worker" && x.url.startsWith(base)); return w && chrome.attach(w.targetId); });
        const answers = () => again.evaluate("(async()=>{const [t]=await chrome.tabs.query({url:'https://x.com/*'});return chrome.tabs.sendMessage(t.id,{type:'cpp-get-status',requestId:1}).then(r=>r.state,e=>String(e))})()");
        check("the fresh copy answers", await until(async () => (await answers()) === "active"));
        await again.evaluate("CPPSettings.update({enabled:false}).then(()=>1)"); await sleep(300);
        check("only one copy is in charge: off is off, on is on", [await E("shownItems().length>0"), (await again.evaluate("CPPSettings.update({enabled:true}).then(()=>1)"), await sleep(300), await E("shownItems()"))], [true, []]);
        check("the same stylesheet is not added twice", await again.evaluate("(async()=>{const [t]=await chrome.tabs.query({url:'https://x.com/*'});return hasStyles({tabId:t.id})})()"), true);
        check("the real tab title survived the update", await E("document.title"), "X");

        await E("window.expectMasked=()=>false");
        await chrome.send("Extensions.uninstall", { id });
        await until(() => E("!document.querySelector('[data-cpp-t]')"), 12000);
        check("extension removed: page readable again, title back, nothing left", [await E("shownItems().length===document.querySelectorAll('[data-private]').length"), await E("document.title"), await E("[...document.documentElement.attributes].map(a=>a.name).filter(n=>n.startsWith('data-cpp'))"), await E("getComputedStyle(document.body).visibility")], [true, "(3) Ann Secret messaged you", ["data-cpp-ready"], "visible"]);
    }
} catch (e) {
    failures.push("group crashed"); console.error(e);
} finally {
    await chrome.close();
}
finish();
