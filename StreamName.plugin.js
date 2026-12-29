/**
 * @name StreamName
 * @author mytho
 * @version 1.1.0
 * @description Keeps the streamer's Discord display name visible in the bottom-right corner of each screen share.
 */
module.exports = class StreamName {
    start() {
        this.labels = new Map();
        this.names = new WeakMap();
        this.users = BdApi.Webpack.getStore("UserStore");
        this.members = BdApi.Webpack.getStore("GuildMemberStore");
        this.timer = setInterval(() => this.update(), 400);
        this.update();
    }
    identify(video) {
        // Read only the ancestors of this video so grid tiles cannot borrow a sibling's name.
        let fiber = BdApi.ReactUtils?.getInternalInstance?.(video)
            ?? video[Object.keys(video).find(k => k.startsWith("__reactFiber$"))];
        for (let i=0; fiber && i<45; i++,fiber=fiber.return) {
            const props = fiber.memoizedProps;
            if (!props) continue;
            const p = props.participant ?? props.videoParticipant;
            const stream = p?.stream ?? props.stream;
            const key = props.streamKey ?? stream?.streamKey ?? p?.streamKey ?? p?.id;
            const match = typeof key==="string" && key.match(/^(?:stream:)?(?:guild:(\d+):\d+|call:\d+):(\d+)$/);
            const owner = stream?.ownerId ?? match?.[2] ?? (p?.stream || p?.type==="STREAM" ? p.user?.id : null);
            if (owner) {
                const guild = stream?.guildId ?? match?.[1];
                const user = this.users?.getUser(owner) ?? (p?.user?.id===owner ? p.user : null);
                const nick = guild && this.members?.getMember(guild,owner)?.nick;
                const name = nick || (p?.user?.id===owner && p.userNick) || user?.globalName || user?.username;
                if (name) return name;
            }
            if (p?.user && (p.stream || p.type==="STREAM")) return p.userNick || p.user.globalName || p.user.username;
            if (p?.type==="CAMERA" || p?.type==="USER") return false;
        }
        return null;
    }
    nameFor(video) {
        const source = video.srcObject;
        const track = source.getVideoTracks?.()[0] ?? source;
        const name = this.identify(video);
        if (name === false) {
            this.names.delete(track);
            return null;
        }
        if (name) {
            this.names.set(track, name);
            return name;
        }
        // Discord may unmount its name tag when the pointer leaves the tile.
        const cached = this.names.get(track);
        if (cached) return cached;
        const tile = video.closest('[class*="tile_" i], [class*="videoTile" i], [data-selenium-video-tile]');
        if (!tile || tile.querySelectorAll("video").length !== 1 ||
            !tile.querySelector('[class*="liveIndicator" i], [class*="liveBadge" i], [class*="live_" i], [aria-label="LIVE" i], [data-hide-stream-live]')) return null;
        const tag = tile.querySelector('[class*="nameTag" i] [class*="name_" i], [class*="overlayTitle" i]')
            ?? tile.querySelector('[class*="nameTag" i]');
        const text = tag?.textContent.trim();
        if (text) this.names.set(track, text);
        return text;
    }
    update() {
        const seen = new Set();
        for (const video of document.querySelectorAll("video")) {
            if (!video.srcObject || !video.clientWidth || !video.clientHeight) continue;
            const name = this.nameFor(video);
            if (!name) continue;
            let host = video.parentElement;
            while (host && host!==document.body && getComputedStyle(host).position==="static") host=host.parentElement;
            if (!host) continue;
            const r = video.getBoundingClientRect();
            const fixed = host === document.body;
            const h = fixed ? r : host.getBoundingClientRect();
            if (!r.width || !r.height || !h.width || !h.height) continue;
            seen.add(video);
            let label = this.labels.get(video);
            if (!label) {
                label = document.createElement("span");
                label.className = "stream-name-label";
                label.dir = "auto";
                label.style.cssText = "position:absolute;transform:translateX(-100%);width:max-content;z-index:5;pointer-events:none;user-select:none;box-sizing:border-box;padding:4px 9px;border-radius:6px;background:rgba(10,11,14,.8);color:white;font:600 14px/19px var(--font-primary,sans-serif);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 2px #000";
                this.labels.set(video,label);
            }
            if (label.parentElement!==host) host.append(label);
            if (label.textContent!==name) label.textContent=name;
            label.style.position = fixed ? "fixed" : "absolute";
            const sx = fixed ? 1 : host.offsetWidth/h.width, sy = fixed ? 1 : host.offsetHeight/h.height;
            const left = fixed ? r.left : (r.left-h.left)*sx + host.scrollLeft - host.clientLeft;
            const bottom = fixed ? r.bottom : (r.bottom-h.top)*sy + host.scrollTop - host.clientTop;
            label.style.left = Math.round(left + r.width*sx - 10)+"px";
            label.style.top = Math.round(bottom - 37)+"px";
            label.style.maxWidth = Math.max(0,Math.round(r.width*sx)-20)+"px";
        }
        for (const [video,label] of this.labels) {
            if (!seen.has(video)) {
                label.remove();
                this.labels.delete(video);
            }
        }
    }
    stop() {
        clearInterval(this.timer);
        for (const label of this.labels.values()) label.remove();
        this.labels.clear();
    }
};

// BEGIN AUTO-UPDATER (generated from tools/updater.js by tools/sync-updater.js)
(() => {
    const NAME = "StreamName";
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
