// Shared by the popup and the settings page.
(() => {
    const ICONS = {
        shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
        lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
        names: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
        list: '<path d="M4 6h16M4 12h10M4 18h7"/>',
        messages: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        media: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
        avatars: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M6.2 18.4a7 7 0 0 1 11.6 0"/>',
        typing: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 15h10"/>',
        screen: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
        eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
        eyeOff: '<path d="M17.9 17.9A10.9 10.9 0 0 1 12 20C5 20 1 12 1 12a19.8 19.8 0 0 1 5.1-5.9M9.9 4.2A10.4 10.4 0 0 1 12 4c7 0 11 8 11 8a19.7 19.7 0 0 1-2.2 3.2M1 1l22 22"/>',
        blur: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 8h8M12 13h9M12 18h6"/>',
        tab: '<path d="M3 20V6a2 2 0 0 1 2-2h5l2 4h7a2 2 0 0 1 2 2v10z"/>',
        window: '<path d="M15 3h6v6M21 3l-8 8M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        key: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M8 14h8"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
        moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
        globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/>',
        info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
        send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/>',
        snow: '<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 3.5 12 6l3-2.5M9 20.5 12 18l3 2.5M3.5 11 7 9.3 6.5 5.500M20.5 13 17 14.700l.5 3.800M20.5 11 17 9.300l.5-3.800M3.5 13 7 14.700l-.5 3.8"/>',
        sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    };
    const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

    let lang = "en";
    const t = (key, vars = {}) => {
        const text = CPPStrings[lang][key] ?? CPPStrings.en[key] ?? key;
        return text.replace(/\{(\w+)\}/g, (_, k) => (typeof vars[k] === "number" ? vars[k].toLocaleString(lang) : vars[k] ?? ""));
    };
    function translate(setting) {
        lang = setting === "auto" ? (navigator.language.startsWith("bn") ? "bn" : "en") : setting;
        document.documentElement.lang = lang;
        document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = t(el.dataset.t); });
        document.querySelectorAll("[data-t-label]").forEach((el) => {
            el.title = t(el.dataset.tLabel);
            el.setAttribute("aria-label", t(el.dataset.tLabel));
        });
    }

    let toastTimer;
    function toast(key, isError = false) {
        const el = document.getElementById("toast");
        el.textContent = t(key);
        el.className = `toast show${isError ? " error" : ""}`;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.className = "toast"; }, isError ? 5000 : 1600);
    }

    // Saves a change. The caller redraws from real stored values either way.
    async function save(change, onFail) {
        try { return await CPPSettings.update(change); }
        catch { toast("saveError", true); onFail?.(); return null; }
    }

    // Season and festival themes. Decoration only: behind the content, never
    // clickable, hidden from readers, and faded out where text stands.
    const SHAPES = {
        dot: '<circle cx="12" cy="12" r="9"/>',
        petal: '<path d="M12 2c6 5 7 13 0 20C5 15 6 7 12 2z"/>',
        leaf: '<path d="M4 20C2 10 9 3 21 3c0 12-7 19-17 17zm0 0L14 10" stroke="currentColor" stroke-width="1.2"/>',
        drop: '<path d="M11.200 1h1.600v22h-1.600z"/>',
        spark: '<path d="M12 1l2.400 8.600L23 12l-8.600 2.400L12 23l-2.400-8.600L1 12l8.600-2.400z"/>',
        star: '<path d="M12 2l3 6.700 7.200.7-5.400 4.900 1.600 7.200L12 17.700l-6.400 3.800 1.600-7.200L1.800 9.400 9 8.700z"/>',
        moon: '<path d="M20 15.500A9.500 9.500 0 1 1 11 2.200a7.800 7.800 0 0 0 9 13.300z"/>',
        lantern: '<path d="M11 1h2v3h3v2H8V4h3zM7 7h10c3 4 3 7 0 11H7C4 14 4 11 7 7zM8 19h8v2h-3v2h-2v-2H8z"/>',
        flame: '<path d="M12 1c1 4 5 6 5 11a5 5 0 0 1-10 0c0-3 3-5 5-11zM4 18h16c-1 3-4 5-8 5s-7-2-8-5z"/>',
        flower: '<circle cx="12" cy="6" r="4"/><circle cx="18" cy="10.500" r="4"/><circle cx="15.700" cy="17.500" r="4"/><circle cx="8.300" cy="17.500" r="4"/><circle cx="6" cy="10.500" r="4"/>',
        heart: '<path d="M12 21C3 14 1 9 3.500 5.500S10 3 12 7c2-4 6-5 8.500-1.500S21 14 12 21z"/>',
        tree: '<path d="M12 1l6 8h-3l5 7h-6.500v5h-3v-5H4l5-7H6z"/>',
        pumpkin: '<path d="M11 2h2.500v4C19 4.500 23 8 23 13.500S19 22 12 22 1 19 1 13.500 5 4.500 11 6z"/>',
        bat: '<path d="M12 9l1.500-2.500.8 2.500C17 6 20 6 23 8c-2 1-3 3-3 5-2-1-4 0-5 2l-3 3-3-3c-1-2-3-3-5-2 0-2-1-4-3-5 3-2 6-2 8.700 1l.8-2.500z"/>',
        burst: '<path d="M12 1v7M12 16v7M1 12h7M16 12h7M4.200 4.200l5 5M14.800 14.800l5 5M19.800 4.200l-5 5M9.200 14.800l-5 5" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"/>',
    };
    const LETTERS = ["অ", "ক", "A", "ñ", "あ", "ع", "अ", "Ж"];
    const SIZE = { dot: [4, 8], drop: [12, 18], spark: [8, 14], star: [8, 14], letter: [12, 17] };
    function decorate(host, theme, count) {
        const old = host.querySelector(":scope > .season");
        if (old?.dataset.theme === (theme || "")) return;
        old?.remove();
        if (!theme) return;
        const [shapes, colors, move, amount = 1] = CPPSeasons.LOOKS[theme], kinds = shapes.split(" ");
        const extra = theme === "ramadan" && CPPSeasons.isLateRamadan(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone) ? 1.4 : 1;
        const layer = document.createElement("div");
        layer.className = `season ${move}`;
        layer.dataset.theme = theme;
        layer.setAttribute("aria-hidden", "true");
        const between = (a, b) => a + Math.random() * (b - a);
        const total = Math.round(count * amount * extra);
        for (let i = 0; i < total; i++) {
            const bit = document.createElement("i"), kind = kinds[i % kinds.length], [small, big] = SIZE[kind] || [10, 17];
            const time = move === "rain" ? between(1.6, 2.6) : move === "glow" ? between(3, 6) : between(9, 16);
            bit.innerHTML = kind === "letter" ? LETTERS[i % LETTERS.length] : `<svg viewBox="0 0 24 24" fill="currentColor">${SHAPES[kind]}</svg>`;
            // Spread evenly, so a few pieces never end up all in one corner.
            bit.style.cssText = `left:${((i + between(0.1, 0.9)) / total) * 100}%;top:${move === "glow" ? between(4, 88) : 0}%;width:${between(small, big)}px;font-size:${between(small, big)}px;color:${colors[i % colors.length]};--drift:${between(-24, 24)}px;--turn:${between(-160, 160)}deg;animation-duration:${time}s;animation-delay:-${between(0, time)}s`;
            layer.append(bit);
        }
        host.prepend(layer);
    }
    // The theme of the day (or the preview), with its greeting.
    function celebrate(settings, host, count, greeting) {
        const theme = CPPSeasons.current(settings);
        decorate(host, theme, count);
        const key = `gr_${theme}`;
        greeting.textContent = theme && key in CPPStrings.en ? t(key) : "";
        greeting.hidden = !greeting.textContent;
        return theme;
    }

    document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));

    globalThis.CPPUI = { icon, celebrate, t, translate, toast, save, lang: () => lang, $: (id) => document.getElementById(id) };
})();
