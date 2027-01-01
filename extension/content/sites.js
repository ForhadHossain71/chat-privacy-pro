// The only place that knows the sites.
//
// Messenger, Instagram and X use random class names and change often. So on a
// chat page nothing here is needed for masking to work:
// on a chat page ALL text and media is masked, and these lists only
//   - tell the chat list from the open chat (unknown text counts as both),
//   - find chat windows that float over other pages,
//   - decide how much one hover shows.
// All markers were seen on the real signed-in pages on 2027-01-01.
(() => {
    if (globalThis.CPPSites) return;

    const starts = (...list) => (path) => list.some((p) => path === p || path.startsWith(`${p}/`));
    const SITES = {
        messenger: {
            title: "Messenger",
            hosts: ["www.facebook.com", "www.messenger.com"],
            home: "https://www.facebook.com/messages/",
            isChat: (l) => (l.hostname === "www.messenger.com" ? !starts("/login")(l.pathname) : starts("/messages", "/messenger_media")(l.pathname)),
            isLogin: (l) => starts("/login", "/login.php", "/checkpoint", "/recover", "/two_step_verification")(l.pathname),
            LIST: '[role="navigation"]',
            CHAT: '[role="main"]',
            // Not every row: the Stories on the home page are rows too.
            WIDGET: '[data-mw-file-dropzone], [data-pagelet^="MW"], [role="log"], [role="dialog"] [role="row"], a[href*="/messages/t/"], a[href*="/messages/e2ee/"]',
            ITEM: '[role="row"], a[href*="/messages/"], a[href*="/t/"]',
            UI: '[role="row"] abbr, [data-scope="date_break"]',
            LOG: '[role="log"]',
            PRIVATE: '[role="row"], [role="log"]',
        },
        instagram: {
            title: "Instagram",
            hosts: ["www.instagram.com"],
            home: "https://www.instagram.com/direct/inbox/",
            isChat: (l) => starts("/direct")(l.pathname),
            isLogin: (l) => starts("/accounts/login", "/accounts/emailsignup", "/challenge")(l.pathname),
            LIST: '[data-pagelet^="IGDInbox"], a[href^="/direct/t/"]:has(img)',
            CHAT: '[data-pagelet^="IGDMessagesList"]',
            LOG: '[data-pagelet^="IGDMessagesList"]',
            // Messages are articles. The date lines and "View profile" above them are not.
            BUBBLE: '[role="article"], [role="group"], [role="presentation"], [role="row"], [role="listitem"]',
            WIDGET: '[data-pagelet^="IGD"], [role="log"], a[href^="/direct/t/"]',
            ITEM: '[role="row"], [role="listitem"], [role="button"], a[href^="/direct/t/"]',
            UI: 'abbr, time',
            PRIVATE: '[role="row"], [role="listitem"], [role="button"]:has(img), a[href^="/direct/t/"], [data-pagelet^="IGDMessagesList"]',
        },
        x: {
            title: "X",
            hosts: ["x.com", "chat.x.com"],
            home: "https://x.com/i/chat",
            isChat: (l) => l.hostname === "chat.x.com" || starts("/i/chat", "/messages", "/chat")(l.pathname),
            isLogin: (l) => starts("/login", "/i/flow", "/logout", "/account/access")(l.pathname),
            // Seen on the signed-in page on 2027-01-01, inside a shadow root.
            LIST: '[data-testid="dm-inbox-panel"]',
            CHAT: '[data-testid="dm-conversation-panel"]',
            WIDGET: '[data-testid^="dm-"], a[href^="/i/chat/"], a[href^="/messages/"]',
            ITEM: '[role="row"], [role="listitem"], li, a[href^="/i/chat/"], [data-testid^="dm-conversation-item"], [data-testid^="message-"]',
            UI: 'time, [data-testid^="dm-empty-"], [data-testid="dm-inbox-title"], [data-testid="dm-inbox-dropdown-trigger"], [data-testid="dm-new-chat-button"]',
            PRIVATE: '[role="row"], [role="listitem"], li, a[href^="/i/chat/"], [data-testid^="dm-conversation-item"], [data-testid^="message-"]',
        },
        telegram: {
            title: "Telegram",
            hosts: ["web.telegram.org"],
            home: "https://web.telegram.org/",
            isChat: () => true,
            isLogin: () => false,
            LOGIN: ["auth-pages", "auth-qr-form", "auth-phone-number-form", "auth-code-form", "auth-password-form", "auth-registration-form"],
            APP: '#LeftColumn, #column-left .chatlist-chat',
            LIST: "#column-left, #LeftColumn",
            CHAT: "#column-center, #column-right, #MiddleColumn, #RightColumn",
            WIDGET: "",
            ITEM: ".chatlist-chat, .bubble-content, .ListItem, .message-content",
            // Times, unread counts and icons. Version K marks its own words with
            // i18n and puts people's names in a separate element.
            UI: "archive-dialog [class*='_Title_'], .bubble.is-date .i18n, .TabList, .chat-item-archive .fullName, .unread-count, .sticky-date-text, .tgico, .badge, .dialog-time-pill, .message-time, .bubble .time:not(:has(.post-author)), .ChatBadge, .LastMessageMeta, .MessageMeta:not(:has(.message-signature)), .icon",
            WORDS: ".i18n",
            PRIVATE: ".chatlist-chat, .bubble, .ListItem, .Message, .reply, .pinned-message, .pinned-container, .popup, .toast, .topbar",
        },
    };

    // Fixed page links. Their text is only the site's own menu.
    const SAFE = ["/", "/home", "/explore", "/explore/", "/reels/", "/notifications", "/direct/inbox/", "/i/chat", "/messages", "/messages/", "/i/grok", "/i/bookmarks", "/i/premium_sign_up"]
        .map((h) => `a[href="${h}"]`).join(", ");
    // Plain menu entries, but not ones that show a person.
    const MENU = ':is([role="menuitem"], .btn-menu-item, .MenuItem):not(:has(img, image, .avatar, .Avatar))';
    const TYPING = ':is([contenteditable]:not([contenteditable="false"]), textarea:not(:placeholder-shown), input:not([type="password"], [type="checkbox"], [type="radio"], [type="submit"], [type="button"], [type="range"], [type="file"], [type="hidden"], :placeholder-shown))';

    // The sites' own words, in English and Bangla. Only an exact match outside a
    // chat row or message stays visible; anything else is masked.
    const WORDS = new Set(`Messenger|Chats|Chat|Messages|Message|Message...|Message…|Aa|Search|Search Messenger|Inbox|All|Unread|Groups|Communities|Requests|Message requests|Archived chats|Marketplace|Restricted accounts|No chats selected|No chat selected|Select a chat|New message|New chat|More|To:|Create new|Your messages|Send message|Send private photos and messages to a friend or group.|Send a message to start a chat.|Primary|General|Telegram|Archived Chats|Saved Messages|Settings|Chat info|Customize chat|Customise chat|Chat members|Media and files|Media & files|Media, files and links|Files|Links|Media|Members|Privacy & support|Privacy and support|Details|Mute|Unmute|Mute notifications|Mute messages|Profile|End-to-end encrypted|Block|Report|Delete chat|Leave group|Add people|Reply|Forward|Copy|Edit|Delete|Pin|Cancel|Send|Save|Done|Back|Close|Next|Start Conversation|Empty inbox|Message someone|Create a group|Name, handle, or number|Group|Notes|Your note|See all in Messenger|See All in Messenger|Help|Home|Explore|Notifications|Friends|Reels|Video|Watch|Gaming|Menu|Account|Your profile|Skip to main content|Skip to messages|Skip to compose
চ্যাট|চ্যাটগুলি|মেসেজ|মেসেজগুলি|খুঁজুন|সার্চ করুন|সব|অপঠিত|গ্রুপ|কমিউনিটি|অনুরোধ|মেসেজ রিকোয়েস্ট|নতুন মেসেজ|আপনার মেসেজ|মেসেজ পাঠান|সেটিংস|মিডিয়া|ফাইল|লিঙ্ক|সদস্য|উত্তর দিন|বাতিল করুন|পাঠান|সেভ করুন|মুছুন`.split(/[|\n]/));
    // "Requests (2)" and "Requests 2" are fine too.
    const isWord = (text) => WORDS.has(text) || WORDS.has(text.replace(/\s*\(?\d+\)?$/, ""));
    // Icon font characters and separators, never letters or numbers.
    const isGlyph = (text) => /^[\uE000-\uF8FF\u200B-\u200F\u2060\uFEFF·•|\s]+$/.test(text);

    // A full date with a time, and nothing else: "12/31/2026, 10:42".
    const isStamp = (text) => /^\d{1,2}\/\d{1,2}\/\d{2,4}, \d{1,2}:\d{2}(\s?[AP]M)?$/.test(text);
    const isProfileLink = (text, el) => /^(View profile|প্রোফাইল দেখুন)$/i.test(text) && el.matches('a[role="link"]');

    globalThis.CPPSites = {
        SITES, TYPING, isWord, isGlyph, isStamp, isProfileLink,
        SKIP: `script, style, noscript, template, title, ${SAFE}, ${MENU}, [role="tab"]:not(:has(img, image))`,
        // No :has() here or in WIDGET and ITEM: in the stylesheet it made every new
        // message in a long chat take 400 ms. Sprite icons are not private.
        MEDIA: [
            `img:not(:is(${SAFE}) *, [role="button"]:not([role="row"] *) > [src*="/images/emoji.php"])`, "video", "canvas:not(.chat-background *)", "iframe", "image",
            ':is([style*="background-image: url("], [style*="background-image:url("]):not([data-visualcompletion="css-img"], [data-cpp-wall])',
        ],
        find: (l) => Object.keys(SITES).find((k) => SITES[k].hosts.includes(l.hostname)) || null,
    };
})();
