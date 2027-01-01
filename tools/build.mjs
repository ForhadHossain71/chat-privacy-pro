// Generates content/mask.css, content/shadow-css.js and content/build-id.js from
// content/sites.js. `node tools/build.mjs` writes them, `--check` only verifies
// that they are current.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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
    clip-path: var(--cpp-solid-clip, inset(0 round 6px)) !important;
    user-select: none !important;
}`;

// Marked text inside marked text is already covered: blurring it again would only
// smear the sections together. That counts only if the outer one has a box.
const outer = (all) => (all.includes("data-cpp-t") ? `${all}:not(${all}[data-cpp-edge] *)` : all);
const PLAIN = ":not([data-cpp-present])";
const peek = (kind, clip, text) => `{ filter: var(--cpp-peek-${kind}) !important; clip-path: var(--cpp-peek-clip, var(--cpp-clip-${clip})) !important;${text ? " user-select: var(--cpp-peek-select, none) !important;" : ""} transition: var(--cpp-peek-move) !important; }`;
const OPEN = "{ filter: none !important; clip-path: none !important; user-select: auto !important; }";

// The masks themselves. They are the same on every site.
function masks(scope, all, kind, clip = kind) {
    const target = outer(all), own = clip !== "typing";   // what the user types stays selectable
    return `
${scope} ${all} { --cpp-m: 1; transition: none !important; }
${scope}${PLAIN} ${target} { filter: var(--cpp-${kind}) !important; clip-path: var(--cpp-clip-${clip}) !important;${own ? " user-select: none !important;" : ""} }
${scope}${PLAIN} ${target}:hover ${peek(kind, clip, own)}
${scope}${PLAIN}[data-cpp-hold] ${target}:focus-within ${OPEN}
${scope}[data-cpp-present]:not([data-cpp-hold]) ${all} ${BLOCK}
`;
}
// `item` is the row or bubble around the target: hovering it shows all of it.
function items(scope, all, kind, item) {
    const target = outer(all), row = (state) => (item ? `:is(${item})${state}` : "");
    return `${item ? `${scope}${PLAIN} ${row(":hover")} ${target} ${peek(kind, kind, true)}
${scope}${PLAIN}[data-cpp-hold] ${row(":focus-within")} ${target} ${OPEN}
` : ""}${scope}[data-cpp-present][data-cpp-hold] ${all}:not(:hover, :focus-within${item ? `, ${row(":is(:hover, :focus-within)")} *` : ""}) ${BLOCK}
`;
}

let css = `/* GENERATED from sites.js by tools/build.mjs. Do not edit by hand. */
html { --cpp-v-@V@: 1; }
html[data-cpp-v="@V@"] {
    /* --cpp-blur is set by content.js */
    /* Soft, but at least .55em: large headings need more to stay unreadable. */
    --cpp-text: blur(max(var(--cpp-blur, 12px) * .65, .55em));
    --cpp-media: blur(calc(var(--cpp-blur, 12px) * 2));
    /* Each section keeps its own edges instead of running into the next one. */
    --cpp-clip-text: none;
    --cpp-clip-typing: border-box;
    --cpp-clip-media: border-box;
    /* What hovering does. The default is: nothing. */
    --cpp-peek-text: var(--cpp-text);
    --cpp-peek-media: var(--cpp-media);
    --cpp-peek-move: none;
}
html[data-cpp-v="@V@"]:is([data-cpp-peek="hover"], [data-cpp-peek="delay"], [data-cpp-hold]) { --cpp-peek-text: none; --cpp-peek-media: none; --cpp-peek-clip: none; --cpp-peek-select: auto; }
html[data-cpp-v="@V@"][data-cpp-peek="hover"] { --cpp-peek-move: filter .12s ease; }
html[data-cpp-v="@V@"][data-cpp-peek="delay"]:not([data-cpp-hold]) { --cpp-peek-move: filter .12s ease .6s; }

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
html[data-cpp-area="chat"][data-cpp-mode]:is([data-cpp-present], [data-cpp-peek="delay"], [data-cpp-peek="hold"], [data-cpp-peek="never"]):not([data-cpp-hold]) span[title] { pointer-events: none !important; }

/* "round" has round corners of its own, such as an avatar or a bubble. */
[data-cpp-t] { --cpp-clip-text: none; --cpp-solid-clip: none; }
[data-cpp-edge="box"] { --cpp-clip-text: inset(0 -3px round 6px); --cpp-solid-clip: inset(0 round 6px); }
[data-cpp-edge="round"] { --cpp-clip-text: border-box; --cpp-solid-clip: border-box; }
`;

const scope = (area, category) => `html[data-cpp-v="@V@"][data-cpp-area="${area}"][data-cpp-on~="${category}"]`;
const media = `:is(${MEDIA.join(", ")})`;
const LIST = '[data-cpp-t~="list"]', MESSAGES = '[data-cpp-t~="messages"]';
css += "\n/* ---- Chat pages ---- */";
css += masks(scope("chat", "list"), LIST, "text");
css += masks(scope("chat", "messages"), MESSAGES, "text");
css += masks(scope("chat", "media"), media, "media");
css += masks(scope("chat", "typing"), TYPING, "text", "typing") + items(scope("chat", "typing"), TYPING, "text", "");
for (const [key, site] of Object.entries(SITES)) {
    css += `\n/* ---- ${site.title} ---- */\n`;
    const here = (area, category) => `${scope(area, category)}[data-cpp-site="${key}"]`;
    css += items(here("chat", "list"), LIST, "text", site.ITEM);
    css += items(here("chat", "messages"), MESSAGES, "text", site.ITEM);
    css += items(here("chat", "media"), media, "media", site.ITEM);
    if (!site.WIDGET) continue;
    // Floating chat windows and chat previews on other pages.
    const inside = (target) => `:is(:is(${site.WIDGET}) ${target}, ${target}:is(${site.WIDGET}))`;
    for (const [category, target, kind] of [["list", LIST, "text"], ["messages", MESSAGES, "text"], ["media", media, "media"]]) {
        css += masks(here("other", category), inside(target), kind) + items(here("other", category), inside(target), kind, site.ITEM);
    }
    css += masks(here("other", "typing"), inside(TYPING), "text", "typing") + items(here("other", "typing"), inside(TYPING), "text", "");
}

// Inside a shadow root "html[...]" matches nothing; :host-context() looks outward.
const inner = css.slice(css.indexOf("/* Browser tooltips")).replace(/^html((?:\[[^\]]*\]|:not\(\[[^\]]*\]\)|:is\([^)]*\))+)/gm, (m) => `:host-context(${m})`)
    + "\n:host-context(html[data-cpp-cover]) * { visibility: hidden !important; }\n";
if (/^html/m.test(inner)) throw new Error("a rule was not converted for shadow roots");
// The id changes with every change of the rules. Rules of another version, which
// Chrome leaves in open pages after an update, no longer match.
const id = createHash("sha256").update(css + inner).digest("hex").slice(0, 8);
const stamp = (text) => text.replaceAll("@V@", id);
const files = {
    [path("content/mask.css")]: stamp(css),
    [path("content/build-id.js")]: `// GENERATED by tools/build.mjs. Do not edit by hand.\nglobalThis.CPPBuild = "${id}";\n`,
    [path("content/shadow-css.js")]: `// GENERATED from sites.js by tools/build.mjs. Do not edit by hand.\nglobalThis.CPPShadowCSS = ${JSON.stringify(stamp(inner))};\n`,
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
    console.log(`written: mask.css ${stamp(css).length} bytes, shadow-css.js ${stamp(inner).length} bytes, build ${id}`);
}
