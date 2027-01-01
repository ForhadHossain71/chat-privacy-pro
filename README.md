<img src="extension/icons/icon128.png" alt="" width="72">

# Chat Privacy Pro

Chrome extension that blurs your chats on the web, so people nearby or watching a shared screen cannot read them.

| Site | Where it works |
|---|---|
| Messenger | `facebook.com/messages`, and chat windows floating over Facebook. Messenger.com closed in April 2026 |
| Instagram | `instagram.com/direct`, and floating chats |
| X | `x.com/i/chat` and `x.com/messages` |
| Telegram | `web.telegram.org`, versions K and A |

Feeds and posts stay visible, unless you turn on "Mask the whole site".

| Popup | Dark, with a theme | Settings |
|---|---|---|
| <img src="docs/popup.png" alt="Popup: masking is active, 28 of 28 visible items checked" width="220"> | <img src="docs/popup-dark.png" alt="Popup in dark mode with the Ramadan theme" width="220"> | <img src="docs/settings.png" alt="Settings page" width="330"> |

## Install

1. Download the ZIP from the [latest release](https://github.com/ForhadHossain71/chat-privacy-pro/releases/latest) and unzip it into its own folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder (or `extension` in this repository).

## Use

- Hover a row or message to read it. Settings can change this to a short wait, to Alt and hover, or to never.
- The icon shows ON only after the page was really checked. It shows `!` if something visible is not masked, or if there is more on screen than one check covers.
- **Presentation Mode** uses solid masks. Hovering shows nothing. Hold Alt and hover to read, unless you chose "Never".
- **Cover now** hides the whole page.

Good to know:

- Cover and Presentation Mode stay on until you turn them off, also after a browser restart.
- "Mask when I leave the window" and "Mask when idle" also work while the main switch is off. They do not work during a pause or on a site you turned off.

### Shortcuts

| Keys | What it does |
|---|---|
| Alt+Shift+X | Masking on or off |
| Alt+Shift+P | Presentation Mode |
| Alt+Shift+C | Cover the page |

Another extension may already use the same keys, for example WA Privacy Pro if you set similar ones there. Chrome gives a shortcut to one extension only, and the other shows "Not set". To change them, open `chrome://extensions/shortcuts` (in Edge `edge://extensions/shortcuts`), click the pencil and press the new keys.

### Season and festival themes

The popup and settings page follow the seasons and festivals: snow, monsoon rain, Ramadan, Eid, Durga Puja, Diwali, Christmas, Pohela Boishakh and more. They never appear on chat pages. The day is worked out on your computer from its date and time zone. Moon based festivals can differ by a day between countries. Turn themes off or preview any of them in settings.

## How it works

On a chat page all text and media is masked, except icons, times and the site's own words such as "Chats" or "Requests" (English and Bangla). The same word inside a message is masked. The extension does not need to recognise a site's design for this, so a redesign should not uncover chats. Everything the extension knows about the sites is in `extension/content/sites.js`.

## Limits

- It does not encrypt chats, hide system notifications or block screenshots.
- Blur hides text from eyes, not from software. Masked text cannot be selected or copied, but "Find in page" and screen readers can still reach it.
- Calls in a separate window are not covered.
- A page could notice the extension, and a page that works against it on purpose could get round it. It is made for people looking at your screen.
- X chats have only been tested with made-up pages so far, not with real conversations. Check yours before sharing your screen.
- After you remove or turn off the extension, open chat tabs become readable within about 10 seconds. Turn it on again and reload those tabs to mask them.

## Browsers

Tested in Chrome 159 on Windows, and on Linux for each release. The Messenger tests and the popup and settings tests also pass in Edge 159. Other Chromium browsers such as Brave should work, but are not tested. Chrome 111 is the oldest version it installs on.

## Develop

```
node tools/build.mjs     # after editing sites.js or build.mjs: writes mask.css, shadow-css.js and build-id.js
node tests/run.mjs       # all tests, in a real browser with made-up pages
node tests/run.mjs x     # one group: logic, ui, messenger, instagram, x, telegram, telegramA
```

The tests use Chrome, or else Edge, Brave or Chromium. Set `CHROME_PATH` to choose one.

## Contact and license

Telegram [@forhad71](https://t.me/forhad71) · [Issues](https://github.com/ForhadHossain71/chat-privacy-pro/issues)

[MIT](LICENSE) © Forhad Hossain · [Privacy](PRIVACY.md) · [Changelog](CHANGELOG.md)

Not affiliated with Meta, X or Telegram.
