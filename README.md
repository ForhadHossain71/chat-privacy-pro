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

## Install

1. Download the ZIP from the [latest release](https://github.com/ForhadHossain71/chat-privacy-pro/releases/latest) and unzip it into its own folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder (or `extension` in this repository).

## Use

- Hover a row or message to read it. Settings can change this to Alt and hover, or never.
- **Alt+Shift+X** masking on or off, **Alt+Shift+P** Presentation Mode, **Alt+Shift+C** cover the page. If one is not set, set it at `chrome://extensions/shortcuts`.
- The icon shows ON only after the page was really checked, and `!` if something visible is not masked.

## How it works

On a chat page all text and media is masked, except icons, times and the site's own words such as "Chats" or "Requests" (English and Bangla). The same word inside a message is masked. The extension does not need to recognise a site's design for this, so a redesign should not uncover chats. Everything the extension knows about the sites is in `extension/content/sites.js`.

## Limits

- It does not encrypt chats, hide system notifications or block screenshots.
- Calls in a separate window are not covered.
- X chats have only been tested with made-up pages so far, not with real conversations. Check yours before sharing your screen.

## Develop

```
node tools/build.mjs     # after editing sites.js: writes content/mask.css and shadow-css.js
node tests/run.mjs       # all tests, in real Chrome with made-up pages
```

## License

[MIT](LICENSE) © Forhad Hossain · [Privacy](PRIVACY.md) · [Changelog](CHANGELOG.md)

Not affiliated with Meta, X or Telegram.
