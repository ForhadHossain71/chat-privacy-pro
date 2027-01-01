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
    const ctx = vm.createContext({ chrome: {} });
    for (const f of ["shared/settings.js", "shared/strings.js", "content/sites.js"]) vm.runInContext(readFileSync(join(EXT, f), "utf8"), ctx);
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
    check("Presentation Mode forces hold to peek", effective({ ...d, presentation: true }, "x").peek, "hold");
    const at = (u) => { const l = new URL(u), k = find(l); return k && `${k}:${S[k].isLogin(l) ? "login" : S[k].isChat(l) ? "chat" : "other"}`; };
    check("addresses are recognised", ["https://www.facebook.com/messages/e2ee/t/1", "https://www.facebook.com/messenger_media/?attachment_id=1", "https://www.facebook.com/messagesfoo", "https://www.messenger.com/t/1", "https://www.instagram.com/direct/t/1/", "https://www.instagram.com/directory", "https://x.com/i/chat/1-2", "https://x.com/messages", "https://x.com/i/flow/login", "https://web.telegram.org/k/#@a", "https://example.com/"].map(at),
        ["messenger:chat", "messenger:chat", "messenger:other", "messenger:chat", "instagram:chat", "instagram:other", "x:chat", "x:chat", "x:login", "telegram:chat", null]);
    const man = JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8"));
    check("manifest covers every site address", Object.values(S).flatMap((s) => s.hosts).every((h) => man.host_permissions.includes(`https://${h}/*`) && man.content_scripts[0].matches.includes(`https://${h}/*`)));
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
            check(`Custom ${c}: all masked`, [open_, await E(`shownItems().length>0`)], [0, true]);
        }
        await E("window.expectMasked=()=>false");
        await reset({});
        await E("document.head.insertAdjacentHTML('beforeend','<style id=zz>#log [data-cpp-t]{--cpp-m:0 !important}</style>')");
        check("limited when an item is not masked", (await status()).state, "limited");
        await E("zz.remove()");
        await E("(()=>{const e=document.querySelector('#log [data-private=messages]');const b=document.createElement('b');b.textContent='no box';b.setAttribute('data-cpp-t','messages list');b.style.display='contents';e.parentElement.before(b)})(),document.querySelector('#log').firstElementChild&&0");
        check("the live check judges text without a box by what covers it", (await status()).coverage.masked === (await status()).coverage.items, await E("masked([...document.querySelectorAll('b')].find(e=>e.textContent==='no box'))"));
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
        await move(null);
        check("leaving masks it again", await shown(0), false);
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
        await reset({ lang: "bn", winter: "on" }); await sleep(300);
        check("Bangla popup: language and size", await P("[document.documentElement.lang,document.documentElement.scrollHeight<=600,document.documentElement.scrollWidth<=330]"), ["bn", true, true]);
        if (SHOTS) {
            await reset({ lang: "bn", theme: "dark", mode: "custom", media: false }); await P("refresh()"); await shot(popup, "popup-dark-bn");
            await reset({ theme: "light" }); await ext.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 1900, deviceScaleFactor: 1, mobile: false }); await shot(ext, "settings-light");
        }
    }
} catch (e) {
    failures.push("group crashed"); console.error(e);
} finally {
    await chrome.close();
}
finish();
