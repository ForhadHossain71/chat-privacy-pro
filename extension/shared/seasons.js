// Which season or festival theme belongs to a day. Only the popup and the settings
// page load this. Everything is worked out on this computer from its date and time
// zone: no location, no network. Moon based days can differ by a day between
// countries, so those themes run a little longer and never name a date.
(() => {
    const SOUTH = new RegExp("^(Australia|Antarctica)/|^America/(Argentina/|Buenos_Aires|Sao_Paulo|Santiago|Punta_Arenas|Coyhaique|Montevideo|Asuncion|La_Paz|Lima|Campo_Grande|Cuiaba)"
        + "|^Africa/(Johannesburg|Maseru|Mbabane|Maputo|Harare|Gaborone|Windhoek|Lusaka)|^Indian/(Antananarivo|Mauritius|Reunion)|^Pacific/(Auckland|Chatham|Noumea|Norfolk)|^Atlantic/Stanley");
    const MONSOON = /^Asia\/(Dhaka|Dacca|Kolkata|Calcutta|Kathmandu|Katmandu|Thimphu|Thimbu|Karachi|Colombo)$/;
    const DHAKA = /^Asia\/(Dhaka|Dacca)$/;
    const DAY = 86400000;

    // ---- Calendars Chrome knows ---------------------------------------------
    // A day is handled as noon UTC of its local date, so no time zone can move it.
    const localDay = (date, zone) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat("en-u-ca-gregory-nu-latn", { timeZone: zone || undefined, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date).map((x) => [x.type, x.value]));
        return Date.UTC(p.year, p.month - 1, p.day, 12);
    };
    const formats = {};
    function inCalendar(day, calendar, month = "numeric") {
        const f = formats[calendar + month] ??= new Intl.DateTimeFormat(`en-u-ca-${calendar}-nu-latn`, { timeZone: "UTC", month, day: "numeric" });
        if (!f.resolvedOptions().calendar.startsWith(calendar)) return null;
        const p = Object.fromEntries(f.formatToParts(day).map((x) => [x.type, x.value]));
        return { month: p.month, day: Number(p.day) };
    }
    function hijri(day) {
        const p = inCalendar(day, "islamic-umalqura") || inCalendar(day, "islamic");
        return p ? { m: Number(p.month), d: p.day } : { m: 0, d: 0 };
    }
    function isHanukkah(day) {
        for (let k = 0; k < 8; k++) {
            const p = inCalendar(day - k * DAY, "hebrew", "long");
            if (p?.month === "Kislev" && p.day === 25) return true;
        }
        return false;
    }
    // From the evening before. That also covers 2027, when the new moon is minutes
    // before midnight in Beijing and Chrome's calendar starts a day late.
    const isLunarNewYear = (day) => [day, day + DAY].some((x, eve) => { const p = inCalendar(x, "chinese"); return !!p && p.month === "1" && (eve ? p.day === 1 : p.day <= 3); });

    // ---- Easter: Western (Gregorian) and Orthodox (Julian, 1900 to 2099) -------
    function easter(year) {
        const a = year % 19, b = Math.floor(year / 100), c = year % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
        const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
        return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1, 12);
    }
    function orthodoxEaster(year) {
        const d = (19 * (year % 19) + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7, n = d + e + 114;
        return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1 + 13, 12);
    }

    // ---- Hindu and Buddhist days ------------------------------------------------
    // Chrome's "indian" calendar is the civil solar one and does not give these, so
    // the moon and sun are calculated (Meeus, main terms: good to a few minutes).
    const rad = Math.PI / 180, turn = (x) => ((x % 360) + 360) % 360;
    function sky(time) {
        const t = (time / DAY + 2440587.5 + 70 / 86400 - 2451545) / 36525, s = (x) => Math.sin(x * rad);
        const M = 357.5291 + 35999.0503 * t, D = 297.8502 + 445267.1115 * t, N = 134.9634 + 477198.8676 * t, F = 93.2721 + 483202.0175 * t;
        const sun = 280.46646 + 36000.76983 * t + 1.9146 * s(M) + 0.02 * s(2 * M);
        const moon = 218.3165 + 481267.8813 * t + 6.2888 * s(N) + 1.274 * s(2 * D - N) + 0.6583 * s(2 * D) + 0.2136 * s(2 * N) - 0.1851 * s(M) - 0.1143 * s(2 * F)
            + 0.0588 * s(2 * D - 2 * N) + 0.0571 * s(2 * D - M - N) + 0.0533 * s(2 * D + N) + 0.0458 * s(2 * D - M) - 0.0409 * s(M - N) - 0.0347 * s(D) - 0.0304 * s(M + N);
        // The star-based zodiac of the Indian calendars (Lahiri).
        return { apart: turn(moon - sun), sign: Math.floor(turn(sun - 23.853 - 1.397 * t) / 30) };
    }
    const newMoon = (near) => { let t = near; for (let i = 0; i < 5; i++) { const a = sky(t).apart; t -= ((a > 180 ? a - 360 : a) / 12.19) * DAY; } return t; };
    // The lunar day (1 to 30) at a moment, and the month: the sun's sign at its first
    // new moon. A month in which the sun changes no sign is an extra one: no festivals.
    function lunar(time) {
        const { apart } = sky(time), first = newMoon(time - (apart / 12.19) * DAY), sign = sky(first).sign;
        const next = newMoon(first + 29.53 * DAY);
        return { month: sky(next).sign === sign ? -1 : sign, day: Math.floor(apart / 12) + 1 };
    }
    const sunrise = (day) => lunar(day - 11.5 * 3600000), sunset = (day) => lunar(day);   // in India and Bangladesh
    const ASHVIN = 5, PHALGUN = 10, VAISAKH = 0;
    const between = (x, a, b) => x >= a && x <= b;
    function indian(day) {
        const month = new Date(day).getUTCMonth();
        if (between(month, 8, 10)) {
            const e = sunset(day), m = sunrise(day);
            if (e.month === ASHVIN && e.day === 30) return "diwali";
            if (m.month === ASHVIN && between(m.day, 6, 10)) return "durga";
        }
        if (between(month, 1, 2)) { const m = sunrise(day); if (m.month === PHALGUN && between(m.day, 15, 16)) return "holi"; }
        if (between(month, 3, 4)) {
            const m = sunrise(day);
            if (m.month === VAISAKH && (m.day === 15 || (m.day === 14 && sunrise(day + DAY).day === 16))) return "vesak";
        }
        return null;
    }

    // ---- The choice: religious and cultural festivals, then fixed days, then season
    function choose(date = new Date(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "") {
        const day = localDay(date, zone), g = new Date(day), year = g.getUTCFullYear(), m = g.getUTCMonth() + 1, d = g.getUTCDate();
        const on = (month, first, last = first) => m === month && between(d, first, last);
        const h = hijri(day);
        if (h.m === 10 && h.d <= 4) return "eid";
        if (h.m === 12 && between(h.d, 10, 13)) return "eid";
        if (h.m === 1 && between(h.d, 10, 11)) return "ashura";
        if (h.m === 1 && h.d <= 2) return "hijri";
        if (h.m === 3 && between(h.d, 12, 13)) return "mawlid";
        if (on(12, 24, 25)) return "christmas";
        if ([easter(year), orthodoxEaster(year)].some((e) => day === e || day === e + DAY)) return "easter";
        const i = indian(day);
        if (i) return i;
        if (isHanukkah(day)) return "hanukkah";
        if (isLunarNewYear(day)) return "lunar";
        if (on(4, 14)) return "boishakh";
        if (h.m === 12 && h.d === 14) return "eid";   // the extra day, where Eid starts later
        // A whole month, so after the single days.
        if (h.m === 9 || hijri(day + DAY).m === 9) return "ramadan";

        if (on(12, 31) || on(1, 1)) return "newyear";
        if (on(2, 14)) return "valentine";
        if (on(2, 21)) return "language";
        if (on(4, 22)) return "earth";
        if (on(10, 31)) return "halloween";
        if (DHAKA.test(zone) && on(3, 26)) return "independence";
        if (DHAKA.test(zone) && on(12, 16)) return "victory";

        if (MONSOON.test(zone) && between(m, 6, 9)) return "monsoon";
        return ["winter", "spring", "summer", "autumn"][Math.floor(((SOUTH.test(zone) ? m + 6 : m) % 12) / 3)];
    }
    // "Off" switches off everything, a preview too.
    const current = (s, date, zone) => (s.festive === "off" ? null : s.themePreview !== "none" ? s.themePreview : choose(date, zone));
    const isLateRamadan = (date = new Date(), zone = "") => { const h = hijri(localDay(date, zone)); return h.m === 9 && h.d > 20; };

    // ---- How each one looks: shapes, colours, movement, amount --------------------
    const LOOKS = {
        winter: ["dot", ["#8fa8ee", "#b9c8f8"], "fall"],
        spring: ["petal leaf", ["#f08bb5", "#f6b1cd", "#7cc47a"], "fall"],
        summer: ["spark dot", ["#f5a623", "#f8cf5b"], "glow"],
        monsoon: ["drop", ["#4f93d6", "#7fb4e6"], "rain"],
        autumn: ["leaf", ["#dd7a36", "#c6512f", "#d8a233"], "fall"],
        ramadan: ["moon star star", ["#7b83dc", "#dba93c"], "glow"],
        eid: ["moon lantern star", ["#17a07c", "#dfa52e"], "rise"],
        hijri: ["moon star", ["#4f9a9a", "#8fbcbc"], "glow", 0.7],
        ashura: ["dot", ["#7d8797"], "glow", 0.5],
        mawlid: ["star flower", ["#48a37a", "#c2b25f"], "glow", 0.7],
        christmas: ["tree star dot", ["#2c9a58", "#d9473f", "#e6b237"], "fall"],
        easter: ["flower petal", ["#c79be8", "#f3b83f", "#7cc47a"], "fall"],
        diwali: ["flame spark", ["#f29a1f", "#e8692c", "#d4509a"], "glow"],
        holi: ["dot", ["#e5468f", "#f0ae1c", "#25b276", "#4484ee"], "rise"],
        durga: ["flower petal lantern", ["#d9473f", "#f0a030", "#e98aa0"], "fall"],
        vesak: ["flower lantern", ["#e7a63a", "#e98aa8", "#6f9fe0"], "rise"],
        hanukkah: ["flame spark", ["#3f80e8", "#e0b040"], "glow"],
        lunar: ["lantern spark", ["#d83c30", "#e6b237"], "rise"],
        boishakh: ["flower petal", ["#d9473f", "#f0a030"], "fall"],
        newyear: ["burst spark", ["#e6b237", "#8f6df0", "#e5468f", "#3fa9e0"], "glow"],
        valentine: ["heart", ["#e5557f", "#f08bb0"], "rise"],
        language: ["letter flower", ["#d9473f", "#5b6b85"], "fall"],
        earth: ["leaf", ["#3c9f58", "#7cc47a"], "fall"],
        halloween: ["pumpkin bat", ["#ec7d22", "#8a6fc9"], "rise"],
        independence: ["dot spark", ["#0f8a5f", "#e5404f"], "rise"],
        victory: ["dot spark", ["#0f8a5f", "#e5404f"], "rise"],
    };

    globalThis.CPPSeasons = { LOOKS, choose, current, isLateRamadan, easter, orthodoxEaster, lunar };
})();
