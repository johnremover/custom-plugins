/**
 * @name HideStreamLive
 * @author mytho
 * @version 1.1.0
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

// BEGIN AUTO-UPDATER (generated from tools/updater.js by tools/sync-updater.js)
(() => {
    const NAME = "HideStreamLive";
    const SOURCE = `https://raw.githubusercontent.com/johnremover/custom-plugins/main/${NAME}.plugin.js`;
    const MINUTE = 60 * 1000;
    const proto = module.exports.prototype;
    const {start, stop} = proto;
    let timer = null;
    let run = 0;

    const field = (text, tag) => {
        const header = String(text).replace(/^\uFEFF/, "").match(/^\/\*\*[\s\S]*?\*\//)?.[0] ?? "";
        return header.match(new RegExp(`^[ \\t]*\\*[ \\t]*@${tag}[ \\t]+(\\S+)[ \\t]*\\r?$`, "m"))?.[1];
    };
    const parse = version => /^\d+\.\d+\.\d+$/.test(version ?? "") ? version.split(".").map(Number) : null;
    const newer = (a, b) => {
        const x = parse(a), y = parse(b);
        if (!x || !y) return false;
        const i = x.findIndex((n, k) => n !== y[k]);
        return i >= 0 && x[i] > y[i];
    };
    // Reloading during a call would drop boosted volume and custom layouts.
    const inCall = () => {
        try { return !!BdApi.Webpack?.getStore?.("SelectedChannelStore")?.getVoiceChannelId?.(); }
        catch { return false; }
    };

    function schedule(id, delay) {
        clearTimeout(timer);
        timer = setTimeout(() => check(id), delay);
    }

    async function check(id) {
        let delay = 240 * MINUTE;
        try {
            if (inCall()) { delay = 5 * MINUTE; return; }
            const response = await BdApi.Net.fetch(SOURCE);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const text = (await response.text()).replace(/^\uFEFF/, "");
            if (id !== run) return;
            if (field(text, "name") !== NAME) throw new Error("Downloaded file is not this plugin");
            const version = field(text, "version");
            const filename = BdApi.Plugins.get(NAME)?.filename;
            if (!filename) return;
            const fs = require("fs"), path = require("path");
            const file = path.join(BdApi.Plugins.folder, filename);
            const current = fs.readFileSync(file, "utf8");
            if (field(current, "name") !== NAME || !newer(version, field(current, "version"))) return;
            // Compile without running, so a truncated download never replaces a working plugin.
            if (!text.includes("module.exports")) throw new Error("Downloaded file has no exports");
            new Function("require", "module", "exports", "__filename", "__dirname", text);
            if (inCall()) { delay = 5 * MINUTE; return; }
            // BetterDiscord watches this folder and reloads the plugin after the write.
            fs.writeFileSync(file, text);
            BdApi.UI?.showToast?.(`${NAME} updated to ${version}`, {type: "success"});
        } catch (error) {
            console.warn(`[${NAME}] Update check failed:`, error);
        } finally {
            if (id === run) schedule(id, delay);
        }
    }

    function halt() {
        run++;
        clearTimeout(timer);
        timer = null;
    }

    proto.start = function (...args) {
        halt();
        if (BdApi.Net?.fetch && BdApi.Plugins?.folder) schedule(run, 5000);
        try { return start.apply(this, args); }
        catch (error) { halt(); throw error; }
    };
    proto.stop = function (...args) {
        halt();
        return stop.apply(this, args);
    };
})();
// END AUTO-UPDATER
