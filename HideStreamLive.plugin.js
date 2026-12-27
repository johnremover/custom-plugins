/**
 * @name HideStreamLive
 * @author mytho
 * @version 1.0.0
 * @description Hide the red LIVE badge in the upper-right corner of stream tiles.
 */
module.exports = class HideStreamLive {
    start() {
        this.api = new BdApi("HideStreamLive");
        this.api.DOM.addStyle("[data-hide-stream-live] {opacity:0 !important;pointer-events:none !important}");
        this.hidden = new Set();
        this.update();
        this.timer = setInterval(() => this.update(), 400);
    }

    update() {
        const next = new Set();
        for (const video of document.querySelectorAll("video")) {
            if (!video.srcObject || !video.clientWidth) continue;
            const bounds = video.getBoundingClientRect();
            // Stop before the surrounding grid, chat or channel list.
            let tile = video;
            for (let el = video.parentElement; el && el !== document.body; el = el.parentElement) {
                const r = el.getBoundingClientRect();
                if (r.width > bounds.width + 32 || r.height > bounds.height + 32 ||
                    el.querySelectorAll("video").length > 1) break;
                tile = el;
            }
            for (const el of tile.querySelectorAll('[class*="live" i], [class*="badge" i], [aria-label="live" i], span, div')) {
                if (el.childElementCount > 3 || el.closest(".stream-name-label, #stream-light-controls")) continue;
                const named = /(?:^|\s)live(?:indicator|badge|pill|icon)?[_-]/i.test(el.getAttribute("class") || "");
                if (!named && (el.childElementCount || el.textContent.trim().toUpperCase() !== "LIVE") &&
                    el.getAttribute("aria-label")?.toUpperCase() !== "LIVE") continue;
                // The red pill may wrap the text. Never hide the whole toolbar.
                for (let badge = el; badge && badge !== tile; badge = badge.parentElement) {
                    const r = badge.getBoundingClientRect();
                    if (!r.width || r.width > 130 || r.height > 42 || r.top < bounds.top - 8 ||
                        r.top > bounds.top + Math.min(85, bounds.height * .35) ||
                        r.right < bounds.left + bounds.width * .5 || r.right > bounds.right + 8) break;
                    const color = getComputedStyle(badge).backgroundColor.match(/[\d.]+/g)?.map(Number);
                    const red = color && color[0] > 120 && color[0] > Math.max(color[1], color[2]) * 1.4;
                    if (red || (named && badge === el && !badge.querySelector("button,video"))) {
                        next.add(badge);
                        if (red) break;
                    }
                }
            }
        }
        for (const el of this.hidden) if (!next.has(el)) el.removeAttribute("data-hide-stream-live");
        for (const el of next) if (!this.hidden.has(el)) el.setAttribute("data-hide-stream-live", "");
        this.hidden = next;
    }

    stop() {
        clearInterval(this.timer);
        for (const el of this.hidden) el.removeAttribute("data-hide-stream-live");
        this.api.DOM.removeStyle();
    }
};
