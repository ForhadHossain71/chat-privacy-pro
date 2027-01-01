// Generates content/mask.css and content/shadow-css.js from content/sites.js.
// `node tools/build.mjs` writes it, `--check` only verifies it is current.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const path = (p) => fileURLToPath(new URL(`../extension/${p}`, import.meta.url));
const ctx = vm.createContext({});
vm.runInContext(readFileSync(path("content/sites.js"), "utf8"), ctx);
const { SITES, TYPING, MEDIA } = ctx.CPPSites;

// Solid mask: an opaque background fills the box, then every pixel becomes the
// same grey. Nothing inside keeps a shape, and clicks still work.
const BLOCK = `{
    background: #000 !important;
    filter: brightness(0) invert(.55) !important;
    clip-path: inset(0 round 6px) !important;
    user-select: none !important;
}`;

// `item` is the row or bubble around the target: hovering it shows all of it.
function rules(scope, target, kind, item) {
    const near = (state) => [`${target}${state}`, ...(item ? [`:is(${item})${state} ${target}`] : [])];
    const plain = `${scope}:not([data-cpp-present])`;
    const on = (prefix, list) => list.map((s) => `${prefix} ${s}`).join(",\n");
    const away = `${target}:not(:hover, :focus-within${item ? `, :is(${item}):is(:hover, :focus-within) *` : ""})`;
    return `
${scope} ${target} { --cpp-m: 1; transition: none !important; }
${plain} ${target} { filter: var(--cpp-${kind}) !important; }
${on(plain, near(":hover"))} { filter: var(--cpp-peek-${kind}) !important; transition: var(--cpp-peek-move) !important; }
${on(`${plain}[data-cpp-hold]`, near(":focus-within"))} { filter: none !important; }
${scope}[data-cpp-present]:not([data-cpp-hold]) ${target},
${scope}[data-cpp-present][data-cpp-hold] ${away} ${BLOCK}
`;
}

let css = `/* GENERATED from sites.js by tools/build.mjs. Do not edit by hand. */
html {
    --cpp-blur: 12px;
    --cpp-text: blur(var(--cpp-blur));
    --cpp-media: blur(calc(var(--cpp-blur) * 2));
    /* What hovering does. The default is: nothing. */
    --cpp-peek-text: var(--cpp-text);
    --cpp-peek-media: var(--cpp-media);
    --cpp-peek-move: none;
}
html:is([data-cpp-peek="hover"], [data-cpp-peek="delay"], [data-cpp-hold]) { --cpp-peek-text: none; --cpp-peek-media: none; }
html[data-cpp-peek="hover"] { --cpp-peek-move: filter .12s ease; }
html[data-cpp-peek="delay"]:not([data-cpp-hold]) { --cpp-peek-move: filter .12s ease .6s; }

/* Until settings are read, show nothing. content.js always ends this. */
html:not([data-cpp-ready]) body { visibility: hidden !important; }

/* Emergency cover. */
html[data-cpp-cover] body { visibility: hidden !important; }
html[data-cpp-cover] body * { visibility: hidden !important; }
html[data-cpp-cover]::after {
    content: attr(data-cpp-cover);
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    display: grid;
    place-items: center;
    padding: 24px;
    text-align: center;
    white-space: pre-line;
    font: 600 18px/1.6 system-ui, sans-serif;
    color: #e7ecf5;
    background: #0b1020;
}

/* Browser tooltips would show the full name over a masked one. */
html[data-cpp-area="chat"][data-cpp-mode]:is([data-cpp-present], [data-cpp-peek="hold"], [data-cpp-peek="never"]):not([data-cpp-hold]) span[title] { pointer-events: none !important; }
`;

for (const [key, site] of Object.entries(SITES)) {
    css += `\n/* ---- ${site.title} ---- */`;
    const scope = (area, category) => `html[data-cpp-site="${key}"][data-cpp-area="${area}"][data-cpp-on~="${category}"]`;
    const media = `:is(${MEDIA.join(", ")})`;
    css += rules(scope("chat", "list"), '[data-cpp-t~="list"]', "text", site.ITEM);
    css += rules(scope("chat", "messages"), '[data-cpp-t~="messages"]', "text", site.ITEM);
    css += rules(scope("chat", "media"), media, "media", site.ITEM);
    css += rules(scope("chat", "typing"), TYPING, "text");
    if (!site.WIDGET) continue;
    // Floating chat windows and chat previews on other pages.
    const inside = (target) => `:is(:is(${site.WIDGET}) ${target}, ${target}:is(${site.WIDGET}))`;
    css += rules(scope("other", "list"), inside('[data-cpp-t~="list"]'), "text", site.ITEM);
    css += rules(scope("other", "messages"), inside('[data-cpp-t~="messages"]'), "text", site.ITEM);
    css += rules(scope("other", "media"), inside(media), "media", site.ITEM);
    css += rules(scope("other", "typing"), inside(TYPING), "text");
}

// Inside a shadow root "html[...]" matches nothing; :host-context() looks outward.
const inner = css.slice(css.indexOf("/* Browser tooltips")).replace(/^html((?:\[[^\]]*\]|:not\(\[[^\]]*\]\)|:is\([^)]*\))+)/gm, (m) => `:host-context(${m})`)
    + "\n:host-context(html[data-cpp-cover]) * { visibility: hidden !important; }\n";
if (/^html/m.test(inner)) throw new Error("a rule was not converted for shadow roots");
const files = {
    [path("content/mask.css")]: css,
    [path("content/shadow-css.js")]: `// GENERATED from sites.js by tools/build.mjs. Do not edit by hand.\nglobalThis.CPPShadowCSS = ${JSON.stringify(inner)};\n`,
};
if (process.argv.includes("--check")) {
    for (const [file, text] of Object.entries(files)) {
        let now = "";
        try { now = readFileSync(file, "utf8"); } catch {}
        if (now.replace(/\r/g, "") !== text) { console.error(`${file} is out of date. Run: node tools/build.mjs`); process.exit(1); }
    }
    console.log("generated files are current");
} else {
    for (const [file, text] of Object.entries(files)) writeFileSync(file, text);
    console.log(`mask.css and shadow-css.js written (${css.length} bytes)`);
}
