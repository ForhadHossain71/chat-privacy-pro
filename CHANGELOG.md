# Changelog

## [1.1.0] - 2027-01-01

Updating from 1.0.0: close or reload open chat tabs. A message that arrives during this one update can show for a moment.

### Protection
- A page can no longer stop masking by sending an event, removing or changing marks, or changing the page flags.
- The live check looks at the real effect, not only at our own marker. It also counts typing boxes, ignores what you are peeking at, and says "Partly checked" when there is more on screen than one check covers.
- Masked text cannot be selected or copied. Your own typing still can.
- If starting in an open tab fails, the page is no longer left hidden. After an update, rules of the old version no longer apply.
- After the extension is removed or turned off, open pages become readable again and get their title back.

### Look
- Softer blur. Each name, line and message has its own edges instead of running together, and round pictures stay round.
- Instagram: dates between messages and "View profile" stay readable.
- Season and festival themes in the popup and settings page, with Off and a preview. The old winter setting is carried over.

### Popup and settings
- Resume now, while paused.
- Choices read "Chosen" while masking is off or paused.
- Everything and Custom are both locked during Presentation Mode.
- Missing site access names the site and opens the right browser page.
- A question before all settings are reset.
- Saving in two places at once no longer loses a change.
- Alt is left to the browser unless peeking needs it.
- Name, description and shortcut names in Bangla.

## [1.0.0] - 2027-01-01

First release.

- Masks chats on Messenger (facebook.com/messages), Instagram, X and Telegram Web K and A, including floating chat windows.
- Feeds, posts and stories stay visible.
- Hover to read one message, or use Alt and hover, or never.
- Presentation Mode with solid masks, page cover, pause, and masking when idle or away.
- Custom mode: chat list, messages, media and typing, each on its own. Each site can be turned off.
- Live check: the icon and popup say whether the page is really masked.
- English and Bangla, light and dark.
