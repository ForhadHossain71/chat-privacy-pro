// Runs in the page itself. X draws its chats inside shadow roots, and nothing
// else tells an extension when one is created. So this replaces one page function,
// Element.prototype.attachShadow: it works as before, and then announces "a shadow
// root was made here". It reads no page content.
// A page can notice the replacement, or get round it with an untouched copy from
// an iframe. Then only open shadow roots are found, when they are added.
(() => {
    const real = Element.prototype.attachShadow;
    if (real.cppWatched) return;
    const announce = (host) => host.dispatchEvent(new CustomEvent("cpp-shadow", { bubbles: true, composed: true }));
    // Not on the page yet: wait, and announce before the frame that shows it.
    const whenShown = (host, tries = 600) => {
        if (host.isConnected) announce(host);
        else if (tries) requestAnimationFrame(() => whenShown(host, tries - 1));
    };
    const attachShadow = { attachShadow(...args) {
        const root = Reflect.apply(real, this, args);
        try { whenShown(this); } catch {}
        return root;
    } }.attachShadow;
    Object.defineProperty(attachShadow, "cppWatched", { value: true });
    Element.prototype.attachShadow = attachShadow;
})();
