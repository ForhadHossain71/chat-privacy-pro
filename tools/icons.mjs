// Renders icons/icon.svg to the PNG sizes Chrome needs: node tools/icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launch } from "../tests/cdp.mjs";

const at = (name) => fileURLToPath(new URL(`../extension/icons/${name}`, import.meta.url));
const svg = readFileSync(at("icon.svg")).toString("base64");
const chrome = await launch();
try {
    const page = await chrome.newPage();
    for (const size of [16, 32, 48, 128]) {
        const png = await page.evaluate(`(async()=>{const i=new Image();i.src="data:image/svg+xml;base64,${svg}";await i.decode();const c=document.createElement("canvas");c.width=c.height=${size};c.getContext("2d").drawImage(i,0,0,${size},${size});return c.toDataURL("image/png").split(",")[1]})()`);
        writeFileSync(at(`icon${size}.png`), Buffer.from(png, "base64"));
        console.log(`icon${size}.png`);
    }
} finally { await chrome.close(); }
