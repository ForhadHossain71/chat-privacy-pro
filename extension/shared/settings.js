// One settings schema for the page script, popup, settings page and service worker.
(() => {
    if (globalThis.CPPSettings) return;

    const KEY = "settings";
    const CATEGORIES = ["list", "messages", "media", "typing"];
    const SITE_KEYS = ["messenger", "instagram", "x", "telegram"];
    const THEMES = ["winter", "spring", "summer", "monsoon", "autumn",
        "ramadan", "eid", "hijri", "ashura", "mawlid", "christmas", "easter", "diwali", "holi", "durga", "vesak", "hanukkah", "lunar", "boishakh",
        "newyear", "valentine", "language", "earth", "halloween", "independence", "victory"];

    const bool = (v) => typeof v === "boolean";
    const oneOf = (...list) => (v) => list.includes(v);
    const SCHEMA = {
        enabled: [true, bool],
        mode: ["full", oneOf("full", "custom")],
        list: [true, bool],
        messages: [true, bool],
        media: [true, bool],
        typing: [true, bool],
        messenger: [true, bool],
        instagram: [true, bool],
        x: [true, bool],
        telegram: [true, bool],
        wholeSite: [false, bool],
        presentation: [false, bool],
        cover: [false, bool],
        pausedUntil: [0, (v) => Number.isFinite(v) && v >= 0],
        peek: ["hover", oneOf("hover", "delay", "hold", "never")],
        strength: [12, (v) => Number.isInteger(v) && v >= 6 && v <= 24],
        hideTitle: [true, bool],
        awayOnBlur: [false, bool],
        idleSeconds: [0, oneOf(0, 30, 60, 300, 900)],
        theme: ["system", oneOf("system", "light", "dark")],
        lang: ["auto", oneOf("auto", "en", "bn")],
        festive: ["auto", oneOf("auto", "off")],
        themePreview: ["none", oneOf("none", ...THEMES)],
    };

    // Missing or damaged values fall back to the default, and defaults mask.
    function validate(raw) {
        const src = raw && typeof raw === "object" ? raw : {};
        const out = {};
        for (const [key, [fallback, ok]] of Object.entries(SCHEMA)) out[key] = ok(src[key]) ? src[key] : fallback;
        // 1.0.0 had "winter": auto, on or off.
        if (!("festive" in src) && src.winter === "off") out.festive = "off";
        if (!("festive" in src) && src.winter === "on") out.themePreview = "winter";
        return out;
    }

    const load = async () => validate((await chrome.storage.local.get(KEY))[KEY]);

    // Each write reads the newest value first. The queue keeps one page in order; the
    // lock does the same between popup, settings page and service worker.
    const locked = (job) => (globalThis.navigator?.locks ? navigator.locks.request("cpp-settings", job) : job());
    let queue = Promise.resolve();
    function update(change) {
        const job = queue.then(() => locked(async () => {
            const current = await load();
            const patch = typeof change === "function" ? change(current) : change;
            const next = validate({ ...current, ...patch });
            await chrome.storage.local.set({ [KEY]: next });
            return next;
        }));
        queue = job.catch(() => {});
        return job;
    }

    function onChange(fn) {
        const listener = (changes, area) => {
            if (area === "local" && changes[KEY]) fn(validate(changes[KEY].newValue));
        };
        chrome.storage.onChanged.addListener(listener);
        return () => chrome.storage.onChanged.removeListener(listener);
    }

    // Calls fn with the settings now and after every change. A change that arrives
    // while the first read is still under way is newer, so that read is dropped.
    function follow(fn, onError) {
        let changed = false;
        const stop = onChange((next) => { changed = true; fn(next); });
        load().then((first) => { if (!changed) fn(first); }, (e) => { if (!changed) onError?.(e); });
        return stop;
    }

    const isPaused = (s, now = Date.now()) => s.enabled && s.pausedUntil > now;

    // What should be masked right now on one site.
    function effective(s, site, { away = false, now = Date.now() } = {}) {
        const siteOff = !s[site];
        const paused = isPaused(s, now);
        const on = s.enabled && !paused && !siteOff;
        const presentation = on && s.presentation;
        let mode = "off";
        if (presentation || (on && s.mode === "full")) mode = "full";
        else if (on && CATEGORIES.some((c) => s[c])) mode = "custom";
        if (away && !paused && !siteOff) mode = "full";
        return {
            mode, paused, siteOff, presentation, cover: s.cover,
            categories: mode === "full" ? [...CATEGORIES] : mode === "custom" ? CATEGORIES.filter((c) => s[c]) : [],
            peek: presentation && s.peek !== "never" ? "hold" : s.peek,
            strength: s.strength,
            hideTitle: s.hideTitle && mode !== "off",
        };
    }

    const actions = {
        toggleMasking: (s) => (s.enabled && !isPaused(s)
            ? { enabled: false, presentation: false, pausedUntil: 0 }
            : { enabled: true, pausedUntil: 0 }),
        togglePresentation: (s) => (s.enabled && !isPaused(s) && s.presentation
            ? { presentation: false }
            : { presentation: true, enabled: true, pausedUntil: 0 }),
        toggleCover: (s) => ({ cover: !s.cover }),
        pause: (minutes) => () => ({ pausedUntil: Date.now() + minutes * 60000, presentation: false }),
        resume: () => ({ pausedUntil: 0, enabled: true }),
    };

    globalThis.CPPSettings = { KEY, CATEGORIES, SITE_KEYS, THEMES, validate, load, update, onChange, follow, isPaused, effective, actions };
})();
