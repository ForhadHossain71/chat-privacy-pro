// Marks text on chat pages with data-cpp-t; mask.css masks marked text and all
// media. Marking happens in a MutationObserver, which runs before the browser
// paints. Text is only compared with a fixed list of the sites' own words. It is
// never stored, logged or sent.
(() => {
    if (globalThis.__cppRunning) return;
    const { load, onChange, validate, effective, isPaused } = CPPSettings;
    const { SITES, SKIP, TYPING, MEDIA, isWord, isGlyph, find } = CPPSites;
    const siteKey = find(location);
    if (!siteKey) return;
    globalThis.__cppRunning = true;

    const site = SITES[siteKey];
    const root = document.documentElement;
    const VERSION = chrome.runtime.getManifest().version;

    let settings = validate({});   // defaults mask everything
    let eff = effective(settings, siteKey);
    let storageError = false;
    let away = false, holding = false, area = "", stopped = false;
    let lastStatus = "", checkTimer = 0, pauseTimer = 0, idleTimer = 0;
    const cleanups = [];

    const alive = () => {
        try { return !stopped && !!chrome.runtime?.id; } catch { return false; }
    };
    const listen = (target, type, fn, opts) => {
        if (!target) return;
        target.addEventListener(type, fn, opts);
        cleanups.push(() => target.removeEventListener(type, fn, opts));
    };

    // ---- Flags ----------------------------------------------------------
    const COVER_TEXT = {
        en: "Screen covered\nUse your cover shortcut or the extension button to uncover",
        bn: "স্ক্রিন ঢাকা আছে\nখুলতে শর্টকাট বা এক্সটেনশন বাটন ব্যবহার করুন",
    };
    function flags() {
        const bn = settings.lang === "bn" || (settings.lang === "auto" && navigator.language.startsWith("bn"));
        const on = eff.mode !== "off";
        return {
            "data-cpp-ready": "",
            "data-cpp-site": siteKey,
            "data-cpp-area": area || null,
            "data-cpp-mode": on ? eff.mode : null,
            "data-cpp-on": on ? eff.categories.join(" ") : null,
            "data-cpp-peek": on ? eff.peek : null,
            "data-cpp-present": on && eff.presentation ? "" : null,
            "data-cpp-hold": holding ? "" : null,
            "data-cpp-cover": eff.cover ? COVER_TEXT[bn ? "bn" : "en"] : null,
        };
    }
    function writeFlags() {
        for (const [name, value] of Object.entries(flags())) {
            if (value === null) { if (root.hasAttribute(name)) root.removeAttribute(name); }
            else if (root.getAttribute(name) !== value) root.setAttribute(name, value);
        }
        const blur = `${eff.strength}px`;
        if (root.style.getPropertyValue("--cpp-blur") !== blur) root.style.setProperty("--cpp-blur", blur);
    }

    function apply() {
        const wasOff = eff.mode === "off";
        eff = effective(settings, siteKey, { away });
        detectArea();
        if (wasOff && eff.mode !== "off") markAll();   // marks first, so nothing shows in between
        writeFlags();
        hideTitle();
        clearTimeout(pauseTimer);
        if (isPaused(settings)) pauseTimer = setTimeout(apply, Math.min(settings.pausedUntil - Date.now() + 50, 2 ** 31 - 1));
        scheduleCheck(0);
    }

    // ---- Where are we: a chat page, a login page or the rest of the site ---
    function readArea() {
        if (site.isLogin(location)) return "login";
        // A stale login page next to a running app must never unmask the app.
        // Looked up by id: this runs on every page change, and a selector would
        // search the whole page each time.
        if (site.LOGIN?.some((id) => document.getElementById(id)) && !document.querySelector(site.APP)) return "login";
        return settings.wholeSite || site.isChat(location) ? "chat" : "other";
    }
    function detectArea() {
        const next = readArea();
        if (next === area) return false;
        area = next;
        markAll();
        writeFlags();
        return true;
    }

    // ---- Shadow roots ---------------------------------------------------------
    // X draws its chats inside them. The page's stylesheets and observers do not
    // reach in, so each one gets its own copy of both.
    const roots = new Set();
    const OBSERVE = { childList: true, subtree: true, characterData: true };
    let sheet = null;
    function dress(shadow) {
        if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(CPPShadowCSS); }
        if (!shadow.adoptedStyleSheets.includes(sheet)) shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    }
    function enter(shadow) {
        if (!shadow || roots.has(shadow)) return;
        roots.add(shadow);
        dress(shadow);
        pageObserver.observe(shadow, OBSERVE);
        if (eff.mode !== "off") { mark(shadow); settle(); }
        shadow.querySelectorAll("*").forEach((el) => enter(el.shadowRoot));
    }
    const shadowOf = (el) => {
        try { return el.shadowRoot || chrome.dom.openOrClosedShadowRoot(el); } catch { return null; }
    };
    function liveRoots() {
        for (const r of roots) if (!r.host.isConnected) roots.delete(r);
        return [...roots];
    }
    listen(document, "cpp-shadow", (e) => {
        const el = e.composedPath()[0];
        if (!stopped && el instanceof HTMLElement) enter(shadowOf(el));
    }, true);

    // ---- Marking ------------------------------------------------------------
    // "list", "messages", or both when the place is unknown.
    const PLACE = [site.LIST, site.CHAT].filter(Boolean).join(", ");
    function kind(el) {
        const place = PLACE && el.closest(PLACE);
        if (!place) return "list messages";
        return site.LIST && place.matches(site.LIST) ? "list" : "messages";
    }
    const IGNORE = `${SKIP}, ${TYPING}${site.UI ? `, ${site.UI}` : ""}`;
    // Menus, headings and icons stay readable. In doubt the answer is no.
    function isPlain(node) {
        const text = node.data.trim();
        if (!text || isGlyph(text)) return true;
        const el = node.parentElement;
        if (!el || !(isWord(text) || (site.WORDS && el.matches(site.WORDS)))) return false;
        return !el.closest(site.PRIVATE);
    }
    function markOne(el) {
        const value = kind(el);
        if (el.getAttribute("data-cpp-t") === value) return;
        el.setAttribute("data-cpp-t", value);
        fresh.push(el);
    }
    // An element with "display: contents" has no box, so no filter can cover it.
    // Telegram puts message text in such elements: mask the nearest real box.
    // Done after all marks are set, so the page's styles are computed only once.
    let fresh = [];
    const boxless = (el) => getComputedStyle(el).display === "contents";
    function boxOf(el) {
        while (el.parentElement && boxless(el)) el = el.parentElement;
        return el;
    }
    // A chat theme is a background picture around the whole message list. Masking
    // it would blur everything inside a second time, dates included.
    const walls = new Set();
    function findWall(marked) {
        for (const w of walls) if (!w.querySelector(site.LOG)) { w.removeAttribute("data-cpp-wall"); walls.delete(w); }
        const inLog = marked.find((el) => el.closest(site.LOG));
        const wall = inLog?.closest(site.LOG).parentElement?.closest('[style*="background-image"]');
        if (wall && !walls.has(wall)) { walls.add(wall); wall.setAttribute("data-cpp-wall", ""); }
    }
    function settle() {
        const marked = fresh;
        fresh = [];
        if (site.LOG && marked.length) findWall(marked);
        const boxes = marked.filter((el) => el.isConnected && boxless(el)).map(boxOf);
        boxes.forEach(markOne);
        fresh = [];
    }
    function markTree(start) {
        if (start.nodeType === Node.TEXT_NODE) {
            const el = start.parentElement;
            if (el && !isPlain(start) && !el.closest(IGNORE)) markOne(el);
            return;
        }
        if (start.nodeType === Node.DOCUMENT_FRAGMENT_NODE) { start.childNodes.forEach(markTree); return; }
        if (start.nodeType !== Node.ELEMENT_NODE || start.closest(IGNORE)) return;
        enter(start.shadowRoot);
        const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => {
            if (n.nodeType === Node.TEXT_NODE) return isPlain(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
            if (n.matches(IGNORE)) return NodeFilter.FILTER_REJECT;
            if (n.shadowRoot) enter(n.shadowRoot);
            return NodeFilter.FILTER_SKIP;
        });
        while (walker.nextNode()) if (walker.currentNode.parentElement) markOne(walker.currentNode.parentElement);
    }
    // Outside chat pages only floating chat windows and chat previews count.
    function mark(node) {
        if (area === "chat") return markTree(node);
        if (area !== "other" || !site.WIDGET) return;
        const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        if (!el?.querySelectorAll) return;
        if (el.closest?.(site.WIDGET)) markTree(node);
        else if (node === el) el.querySelectorAll(site.WIDGET).forEach(markTree);
    }
    function markAll() {
        if (eff.mode === "off" || !document.body) return;
        mark(document.body);
        liveRoots().forEach(mark);
        settle();
    }

    const pageObserver = new MutationObserver((records) => {
        if (stopped) return;
        for (const r of roots) dress(r);   // in case the page replaced its list
        if (!detectArea() && eff.mode !== "off") {
            for (const r of records) {
                if (r.type === "characterData") mark(r.target);
                else r.addedNodes.forEach(mark);
            }
            settle();
        }
        scheduleCheck(400);
    });
    const flagObserver = new MutationObserver(() => { if (!stopped) writeFlags(); });

    // ---- Tab title --------------------------------------------------------
    // Messenger and Instagram put "Name messaged you" in the title of any page.
    let realTitle = "", shownTitle = "";
    function hideTitle() {
        const el = document.querySelector("head > title");
        if (!el) return;
        const wanted = eff.hideTitle && (area === "chat" || (area === "other" && ["messenger", "instagram"].includes(siteKey)));
        if (wanted) {
            if (document.title !== shownTitle) realTitle = document.title;
            shownTitle = area === "other" && siteKey === "messenger" ? "Facebook" : site.title;
            if (document.title !== shownTitle) document.title = shownTitle;
        } else if (realTitle) {
            if (document.title === shownTitle) document.title = realTitle;
            shownTitle = "";
            realTitle = "";
        }
    }
    const titleObserver = new MutationObserver(() => { if (!stopped) hideTitle(); });

    // ---- Peek, idle and window focus --------------------------------------
    function setHold(value) {
        if (holding !== value) { holding = value; writeFlags(); }
    }
    const masksHere = () => eff.mode !== "off" && area !== "login";
    listen(window, "keydown", (e) => {
        if (e.key === "Alt" && !e.ctrlKey && masksHere() && eff.peek !== "never") { setHold(true); e.preventDefault(); }
        else if (holding && e.key !== "Tab") setHold(false);
    }, true);
    listen(window, "keyup", (e) => {
        if (e.key !== "Alt" || !holding) return;
        setHold(false);
        e.preventDefault();
    }, true);

    function setAway(value) {
        if (away !== value) { away = value; apply(); }
    }
    function resetIdle() {
        clearTimeout(idleTimer);
        if (settings.idleSeconds) idleTimer = setTimeout(() => setAway(true), settings.idleSeconds * 1000);
    }
    let lastActive = 0;
    function active() {
        const now = Date.now();
        if (!away && now - lastActive < 500) return;
        lastActive = now;
        if (away && document.hasFocus()) setAway(false);
        resetIdle();
    }
    for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) listen(window, type, active, { capture: true, passive: true });
    listen(window, "blur", () => { setHold(false); if (settings.awayOnBlur) setAway(true); });
    listen(window, "focus", active);
    listen(document, "visibilitychange", () => { if (document.hidden) setHold(false); else scheduleCheck(0); });
    // These sites change page without loading a new document.
    const moved = () => { if (!stopped && detectArea()) { hideTitle(); scheduleCheck(0); } };
    listen(globalThis.navigation, "currententrychange", moved);
    listen(window, "popstate", moved);

    // ---- Live check -------------------------------------------------------
    // Asks the browser which visible items really carry the mask. Counts only.
    // --cpp-m is inherited, like the effect of the mask itself.
    const isMasked = (el) => getComputedStyle(el).getPropertyValue("--cpp-m").trim() === "1";
    const onScreen = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && el.checkVisibility({ visibilityProperty: true });
    };
    const ALL_MEDIA = MEDIA.join(", ");
    function measure() {
        const result = { items: 0, masked: 0 };
        const count = (el) => { if (!onScreen(el)) return; result.items++; if (isMasked(el)) result.masked++; };
        const has = (c) => eff.categories.includes(c);
        const all = [document.body, ...liveRoots()].filter(Boolean);
        const places = area === "chat" ? all : site.WIDGET ? all.flatMap((p) => [...p.querySelectorAll(site.WIDGET)]).filter((e) => !e.parentElement?.closest(site.WIDGET)).slice(0, 40) : [];
        for (const place of places) {
            if (has("list") || has("messages")) {
                const walker = document.createTreeWalker(place, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => {
                    if (n.nodeType === Node.TEXT_NODE) return isPlain(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
                    return n.matches(IGNORE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
                });
                for (let seen = 0; seen < 1500 && result.items < 300 && walker.nextNode(); seen++) {
                    const el = walker.currentNode.parentElement;
                    if (el && kind(el).split(" ").some(has)) count(boxOf(el));
                }
            }
            if (has("media")) [...place.querySelectorAll(ALL_MEDIA)].slice(0, 300).forEach(count);
        }
        return result;
    }

    function status() {
        const base = { version: VERSION, site: siteKey, mode: eff.mode, presentation: eff.presentation, storageError, coverage: null };
        const as = (state) => ({ ...base, state });
        if (eff.cover) return as("covered");
        if (eff.siteOff) return as("siteOff");
        if (eff.paused) return { ...as("paused"), pausedUntil: settings.pausedUntil };
        if (eff.mode === "off") return as("off");
        if (area === "login") return as("login");
        base.coverage = measure();
        const { items, masked } = base.coverage;
        if (masked < items) return as("limited");
        if (area === "other") return as("notChat");
        return as(items ? "active" : "waiting");
    }

    let checkAt = 0, mustCheck = false;
    function scheduleCheck(delay) {
        if (!delay) mustCheck = true;
        const at = Date.now() + delay;
        if (checkTimer && checkAt <= at) return;   // keep the earlier one, never postpone it
        clearTimeout(checkTimer);
        checkAt = at;
        checkTimer = setTimeout(() => {
            checkTimer = 0;
            if (!alive()) return shutdown();
            if (document.hidden && !mustCheck) return;   // background tab: skip page noise, not setting changes
            mustCheck = false;
            const s = status(), key = s.state + s.presentation;
            if (key === lastStatus) return;
            lastStatus = key;
            chrome.runtime.sendMessage({ type: "cpp-status", state: s.state, presentation: s.presentation }).catch(() => {});
        }, delay);
    }

    chrome.runtime.onMessage.addListener((msg, sender, reply) => {
        if (stopped || sender.id !== chrome.runtime.id || msg?.type !== "cpp-get-status") return;
        reply({ ...status(), requestId: msg.requestId });
    });

    // ---- Lifecycle ----------------------------------------------------------
    // After an extension update a fresh copy takes over; masks stay on meanwhile.
    function shutdown() {
        if (stopped) return;
        stopped = true;
        [pageObserver, flagObserver, titleObserver].forEach((o) => o.disconnect());
        cleanups.forEach((fn) => fn());
        [checkTimer, pauseTimer, idleTimer].forEach(clearTimeout);
    }
    document.dispatchEvent(new CustomEvent("cpp-takeover"));
    listen(document, "cpp-takeover", shutdown);

    // Marking starts now, before settings arrive; the page is still hidden.
    detectArea();
    markAll();
    pageObserver.observe(root, OBSERVE);
    document.querySelectorAll("*").forEach((el) => enter(el.shadowRoot));   // a tab that was already open

    function start(loaded) {
        if (loaded) settings = loaded;
        apply();
        resetIdle();
        flagObserver.observe(root, { attributes: true, attributeFilter: Object.keys(flags()) });
        const watchTitle = () => {
            if (!document.head) return;
            titleObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
            hideTitle();
        };
        if (document.head) watchTitle(); else listen(document, "DOMContentLoaded", watchTitle, { once: true });
        cleanups.push(onChange((next) => {
            settings = next;
            storageError = false;
            if (!settings.awayOnBlur && !settings.idleSeconds) away = false;
            apply();
            resetIdle();
        }));
    }

    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500));
    const loading = load();
    Promise.race([loading, timeout]).then(start, () => {
        storageError = true;
        start(null);
        loading.then((s) => { settings = s; storageError = false; apply(); }, () => {});
    });
})();
