// Marks text on chat pages with data-cpp-t; mask.css masks marked text and all
// media. Marking happens in a MutationObserver, which runs before the browser
// paints. Text is only compared with a fixed list of the sites' own words. It is
// never stored, logged or sent.
(() => {
    if (globalThis.__cppRunning) return;
    const { follow, validate, effective, isPaused } = CPPSettings;
    const { SITES, SKIP, TYPING, MEDIA, isWord, isGlyph, isStamp, isProfileLink, find } = CPPSites;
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
            "data-cpp-v": CPPBuild,   // only this version's stylesheet applies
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
    const OBSERVE = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-cpp-t", "data-cpp-edge", "data-cpp-wall"] };
    let sheet = null;
    function dress(shadow) {
        if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(CPPShadowCSS); }
        if (!shadow.adoptedStyleSheets.includes(sheet)) shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    }
    function enter(shadow) {
        if (!(shadow instanceof ShadowRoot) || roots.has(shadow)) return;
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
    // The page can send this event too. It is only a hint where to look: whether
    // there is a shadow root is asked from the browser, so a false one does nothing.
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
        if (el && site.BUBBLE && (isStamp(text) || isProfileLink(text, el)) && el.closest(site.LOG) && !el.closest(site.BUBBLE)) return true;
        if (!el || !(isWord(text) || (site.WORDS && el.matches(site.WORDS)))) return false;
        return !el.closest(site.PRIVATE);
    }
    // What we wrote, so that a mark the page removes or changes can be put back.
    const marks = new WeakMap(), edges = new WeakMap();
    function markOne(el) {
        const value = kind(el), same = el.getAttribute("data-cpp-t") === value;
        if (same && marks.get(el) === value) return;
        marks.set(el, value);
        if (!same) el.setAttribute("data-cpp-t", value);
        fresh.push(el);
    }
    // Our own writes arrive here as well. They already are as wanted, so this ends.
    function repair(el, name) {
        const wanted = name === "data-cpp-wall" ? (walls.has(el) ? "" : null) : (name === "data-cpp-t" ? marks : edges).get(el) ?? null;
        if (el.getAttribute(name) === wanted) return;
        if (wanted === null) el.removeAttribute(name); else el.setAttribute(name, wanted);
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
    // What the blur is cut to. Text that flows over several lines has no single
    // box: cutting it would leave only its first line. Without any edge (no box)
    // the mark does not count as covering what is inside it.
    function edgeOf(el) {
        const { display, borderRadius } = getComputedStyle(el);
        if (!display || display === "contents" || display === "none") return "";
        if (display === "inline") return "line";
        return /^(0px)?$/.test(borderRadius) ? "box" : "round";
    }
    function settle() {
        const marked = fresh;
        fresh = [];
        if (site.LOG && marked.length) findWall(marked);
        const boxes = marked.filter((el) => el.isConnected && boxless(el)).map(boxOf);
        boxes.forEach(markOne);
        fresh = [];
        // All reading before all writing, so styles are still computed only once.
        const found = [...marked, ...boxes].map((el) => [el, edgeOf(el)]);
        for (const [el, edge] of found) {
            if (!edge) { edges.delete(el); if (el.hasAttribute("data-cpp-edge")) el.removeAttribute("data-cpp-edge"); continue; }
            edges.set(el, edge);
            if (el.getAttribute("data-cpp-edge") !== edge) el.setAttribute("data-cpp-edge", edge);
        }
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
        for (const r of records) if (r.type === "attributes") repair(r.target, r.attributeName);
        if (!detectArea() && eff.mode !== "off") {
            for (const r of records) {
                if (r.type === "attributes") continue;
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
        if (e.key === "Alt" && !e.ctrlKey && masksHere() && eff.peek === "hold") { setHold(true); e.preventDefault(); }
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
    // Asks the browser which visible items are really hidden. Counts only.
    const MAX_ITEMS = 1000, MAX_TEXTS = 8000;
    const hides = (s) => parseFloat(/blur\(([\d.]+)px/.exec(s.filter)?.[1] ?? 0) >= 3 || s.filter.includes("brightness(0)") || s.visibility === "hidden" || s.opacity === "0";
    // Our marker alone proves nothing: the page may have overridden the blur. The
    // effect itself must be there, on the item or on something around it.
    function isMasked(el, known) {
        if (getComputedStyle(el).getPropertyValue("--cpp-m").trim() !== "1") return false;
        const path = [];
        let hidden = false;
        for (let n = el; n && !hidden; n = n.parentElement || n.getRootNode().host) {
            if (known.has(n)) { hidden = known.get(n); break; }
            path.push(n);
            hidden = hides(getComputedStyle(n));
        }
        path.forEach((n) => known.set(n, hidden));
        return hidden;
    }
    // Something the user is looking at on purpose is not a leak.
    function isPeeked(el) {
        const states = holding ? [":hover", ":focus-within"] : ["hover", "delay"].includes(eff.peek) ? [":hover"] : [];
        return states.some((s) => el.matches(s) || el.closest(`[data-cpp-t]${s}, :is(${site.ITEM})${s}`));
    }
    const onScreen = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && el.checkVisibility({ visibilityProperty: true });
    };
    const ALL_MEDIA = MEDIA.join(", ");
    function measure() {
        const result = { items: 0, masked: 0, partial: false };
        const seen = new Set(), known = new Map();
        const count = (el) => {
            if (result.partial || seen.has(el) || !onScreen(el)) return;
            if (result.items >= MAX_ITEMS) { result.partial = true; return; }
            seen.add(el);
            if (isMasked(el, known)) { result.items++; result.masked++; }
            else if (!isPeeked(el)) result.items++;
        };
        let texts = 0;
        const has = (c) => eff.categories.includes(c);
        const all = [document.body, ...liveRoots()].filter(Boolean);
        const places = area === "chat" ? all : site.WIDGET ? all.flatMap((p) => [...p.querySelectorAll(site.WIDGET)]).filter((e) => !e.parentElement?.closest(site.WIDGET)) : [];
        const within = (place, selector) => [...(place.matches?.(selector) ? [place] : []), ...place.querySelectorAll(selector)];
        for (const place of places) {
            if (has("list") || has("messages")) {
                const walker = document.createTreeWalker(place, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => {
                    if (n.nodeType === Node.TEXT_NODE) return isPlain(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
                    return n.matches(IGNORE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
                });
                while (!result.partial && walker.nextNode()) {
                    if (++texts > MAX_TEXTS) { result.partial = true; break; }
                    const el = walker.currentNode.parentElement;
                    if (el && kind(el).split(" ").some(has)) count(boxOf(el));
                }
            }
            if (has("media")) within(place, ALL_MEDIA).forEach(count);
            if (has("typing")) within(place, TYPING).forEach(count);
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
        const { items, masked, partial } = base.coverage;
        if (masked < items) return as("limited");
        if (partial) return as("partial");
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
            if (!alive()) return;   // see "Lifecycle"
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
    // While the extension runs, nothing stops this copy. After an update or removal
    // Chrome cuts it off (runtime.id is gone), which a page can neither cause nor
    // fake. Messages cannot reach a copy in that state, so a fresh copy announces
    // itself with an event, and the event is ignored unless Chrome has cut us off.
    function shutdown(replaced) {
        if (stopped) return;
        stopped = true;
        [pageObserver, flagObserver, titleObserver].forEach((o) => o.disconnect());
        cleanups.forEach((fn) => fn());
        [checkTimer, pauseTimer, idleTimer].forEach(clearTimeout);
        clearInterval(heart);
        if (realTitle && document.title === shownTitle) document.title = realTitle;
        const all = [document, ...liveRoots()];
        for (const r of roots) r.adoptedStyleSheets = r.adoptedStyleSheets.filter((s) => s !== sheet);
        if (replaced) return;   // the masks now belong to the fresh copy
        for (const name of ["data-cpp-t", "data-cpp-edge", "data-cpp-wall"]) for (const r of all) r.querySelectorAll(`[${name}]`).forEach((el) => el.removeAttribute(name));
        // "ready" stays: Chrome leaves mask.css in the page, which hides a page without it.
        for (const name of Object.keys(flags())) if (name !== "data-cpp-ready") root.removeAttribute(name);
        root.style.removeProperty("--cpp-blur");
    }
    // Removed or turned off: wait for a fresh copy first, so an update never uncovers.
    const heart = setInterval(() => {
        if (alive()) return;
        clearInterval(heart);
        setTimeout(() => shutdown(false), 6000);
    }, 2000);

    // Marking starts now, before settings arrive; the page is still hidden.
    detectArea();
    markAll();
    document.dispatchEvent(new CustomEvent("cpp-takeover"));   // an older copy gives back the tab title and stops
    hideTitle();
    listen(document, "cpp-takeover", () => { if (!alive()) shutdown(true); });
    flagObserver.observe(root, { attributes: true, attributeFilter: [...Object.keys(flags()), "style"] });
    pageObserver.observe(root, OBSERVE);
    document.querySelectorAll("*").forEach((el) => enter(el.shadowRoot));   // a tab that was already open

    let started = false;
    function start() {
        started = true;
        apply();
        resetIdle();
        const watchTitle = () => {
            if (!document.head) return;
            titleObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
            hideTitle();
        };
        if (document.head) watchTitle(); else listen(document, "DOMContentLoaded", watchTitle, { once: true });
    }

    const failed = () => { if (!started && !stopped) { storageError = true; start(); } };
    cleanups.push(follow((next) => {
        if (stopped) return;
        settings = next;
        storageError = false;
        if (!settings.awayOnBlur && !settings.idleSeconds) away = false;
        if (!started) return start();
        apply();
        resetIdle();
    }, failed));
    setTimeout(failed, 1500);
})();
