/**
 * @name StreamLight
 * @author mytho
 * @version 1.3.2
 * @description Hover over a live video and click the sun or press Alt+Shift+B to adjust gamma locally. Remembers lighting for each streamer.
 */
module.exports = class StreamLight {
    start() {
        this.api = new BdApi("StreamLight");
        const saved = this.api.Data.load("levels");
        this.defaults = {gamma: this.limit(saved?.gamma, 1, 4, 1.8)};
        this.levels = {...this.defaults};
        this.people = this.readPeople(this.api.Data.load("people"));
        this.session = new Map();
        this.streams = BdApi.Webpack?.getStore?.("ApplicationStreamingStore");
        this.videoStreams = BdApi.Webpack?.getStore?.("VideoStreamStore");
        this.active = new Map();
        this.events = new AbortController();
        const on = (event, fn) => document.addEventListener(event, fn, {capture:true, signal:this.events.signal});
        this.root = document.createElement("div");
        this.root.id = "stream-light-controls";
        this.root.hidden = true;
        this.root.innerHTML = `
          <button class="sun" title="Stream lighting (Alt+Shift+B)" aria-label="Stream lighting" aria-expanded="false">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>
            </svg>
          </button>
          <section inert>
            <input type="range" min="1" max="4" step=".05" name="gamma" aria-label="Gamma">
            <output></output>
            <button class="toggle"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 2v10 M6 5a9 9 0 1 0 12 0"/></svg></button>
            <button class="reset" title="Reset gamma" aria-label="Reset gamma"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4v6h6 M3 10a9 9 0 1 1 2 8"/></svg></button>
          </section>`;
        this.api.DOM.addStyle(`
          #stream-light-controls {position:fixed;z-index:2147483646;color:white;font:13px var(--font-primary,sans-serif);-webkit-app-region:no-drag;background:#15161bf2;border-radius:17px;overflow:hidden}
          #stream-light-controls:not([hidden]) {display:flex;align-items:center}
          #stream-light-controls button {display:grid;place-items:center;color:inherit;background:none;border:none;padding:0;border-radius:50%;cursor:pointer;width:26px;height:26px;flex:none}
          #stream-light-controls .sun {width:34px;height:34px;background:#ffffff0d}
          #stream-light-controls .sun.on,#stream-light-controls .toggle[aria-pressed="true"] {color:#ffcf75}
          #stream-light-controls button:hover {background:#494b55}
          #stream-light-controls section {display:flex;align-items:center;gap:5px;width:0;overflow:hidden;transition:width .18s ease-out}
          #stream-light-controls .sun[aria-expanded="true"] + section {width:var(--rail)}
          #stream-light-controls input {flex:none;width:calc(var(--rail) - 114px);accent-color:#ffbf55;cursor:pointer;margin:0 3px 0 5px;padding:0}
          #stream-light-controls output {flex:none;width:33px;text-align:center;color:#ffcf75;font-variant-numeric:tabular-nums}
          @media (prefers-reduced-motion:reduce) {#stream-light-controls section {transition:none}}
        `);
        const find = s => this.root.querySelector(s);
        this.sun = find(".sun");
        this.panel = find("section");
        this.toggle = find(".toggle");
        this.sun.onclick = () => this.open(this.panel.inert);
        this.toggle.onclick = () => {
            this.enable(!this.active.has(this.video));
            this.api.Data.save("people",this.people);
        };
        find(".reset").onclick = () => {
            this.levels = {gamma:1};
            this.enable(false);
            this.save();
        };
        this.slider = find("input");
        this.slider.oninput = () => {
            this.levels.gamma = this.slider.valueAsNumber;
            this.enable(true);
        };
        this.slider.onchange = () => this.save();
        on("pointermove", e => {
            if (!this.panel.inert || this.root.contains(e.target)) return;
            const video = this.pick(e.clientX,e.clientY,e.target);
            if (video) this.show(video);
            else this.root.hidden = true;
        });
        on("pointerdown", e => {
            if (!this.root.contains(e.target)) {
                this.open(false);
                this.root.hidden = true;
            }
        });
        // Reapply as soon as Discord attaches a replacement video.
        on("loadedmetadata", () => this.tick());
        on("keydown", e => {
            if (e.key === "Escape" && !this.panel.inert) {
                this.open(false);
                e.stopPropagation();
            } else if (e.altKey && e.shiftKey && e.code === "KeyB" && !e.repeat) {
                const video = !this.root.hidden && this.eligible(this.video) ? this.video : this.videos()[0];
                if (video) {
                    e.preventDefault();
                    this.show(video);
                    this.open(this.panel.inert);
                }
            }
        });
        this.timer = setInterval(() => this.tick(), 300);
        this.tick();
    }
    limit(n,min,max,fallback) {
        return Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : fallback;
    }
    readPeople(saved) {
        const people = {};
        if (!saved || typeof saved !== "object") return people;
        for (const [id, pref] of Object.entries(saved)) {
            if (!id || !pref || typeof pref !== "object") continue;
            people[id] = {gamma: this.limit(pref.gamma, 1, 4, this.defaults.gamma), enabled: !!pref.enabled};
        }
        return people;
    }
    eligible(video) {
        if (!video.isConnected || !video.srcObject || video === document.pictureInPictureElement) return false;
        if (video.closest('[class*="pictureInPicture" i], [class*="pipContainer" i], [class*="pipVideo" i], [class*="pip_" i]')) return false;
        const {width,height} = video.getBoundingClientRect();
        // Also catch compact previews when Discord changes its class names.
        return width >= 100 && height >= 60 && (width > 260 || height > 150);
    }
    videos() {
        return Array.from(document.querySelectorAll("video")).filter(v => this.eligible(v))
            .sort((a,b) => b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight);
    }
    pick(x,y,target) {
        return this.videos().reverse().find(v => {
            const r = v.getBoundingClientRect();
            if (x<r.left || x>r.right || y<r.top || y>r.bottom) return false;
            let parent = v;
            for (let i=0; parent && i<7 && parent!==document.body; i++,parent=parent.parentElement)
                if (parent.contains(target)) return true;
            return false;
        });
    }
    identify(video) {
        // Discord creates its video elements outside React, so start from the nearest React ancestor.
        let fiber = null;
        for (let el = video; el && !fiber; el = el.parentElement)
            fiber = BdApi.ReactUtils?.getInternalInstance?.(el)
                ?? el[Object.keys(el).find(k => k.startsWith("__reactFiber$"))];
        let streamId = null;
        for (let i=0; fiber && i<45; i++,fiber=fiber.return) {
            const props = fiber.memoizedProps;
            if (!props || typeof props !== "object") continue;
            streamId ??= props.streamId ?? null;
            const p = props.participant ?? props.videoParticipant;
            const stream = p?.stream ?? props.stream;
            const key = props.streamKey ?? stream?.streamKey ?? p?.streamKey ?? p?.id;
            const match = typeof key==="string" && key.match(/^(?:stream:)?(?:guild:\d+:\d+|call:\d+):(\d+)$/);
            const context = typeof props.videoSpinnerContext==="string" ? props.videoSpinnerContext : "";
            const isStream = p && (p.stream || p.type===0 || p.type==="STREAM");
            const owner = stream?.ownerId ?? match?.[1] ?? (isStream ? p.user?.id : null)
                ?? (context.endsWith("_stream") && context!=="replay_video_stream" ? props.userId : null);
            if (owner) return {owner:String(owner), streamId};
            // Discord numbers participant types: 0 is a stream and 2 is a user's camera.
            if (context || (p?.user && !isStream)) return {owner:null, streamId};
        }
        if (streamId != null) {
            for (const stream of this.streams?.getAllActiveStreams?.() ?? [])
                if (this.videoStreams?.getStreamId?.(stream.ownerId, stream.guildId, "stream") === streamId)
                    return {owner:String(stream.ownerId), streamId};
        }
        return {owner:null, streamId};
    }
    key(video) {
        const {owner, streamId} = this.identify(video);
        if (owner) return owner;
        const source = video.srcObject;
        const id = streamId ?? source?.getVideoTracks?.()[0]?.id ?? source?.id;
        return id != null ? "session:"+id : "session:";
    }
    pref(key) {
        return (key.startsWith("session:") ? this.session.get(key) : this.people[key]) ?? null;
    }
    show(video) {
        if (this.video!==video || this.root.hidden) {
            this.video = video;
            this.source = video.srcObject;
            this.current = this.key(video);
            const saved = this.pref(this.current);
            if (saved?.enabled && !this.active.has(video)) this.paint(video, saved.gamma, this.current);
            this.levels = {gamma: saved?.gamma ?? this.defaults.gamma};
            this.refresh();
        }
        this.root.hidden = false;
        this.position();
        clearTimeout(this.hide);
        this.hide = setTimeout(() => {
            if (this.panel.inert && !this.root.matches(":hover")) this.root.hidden = true;
        }, 2400);
    }
    position() {
        const host = document.fullscreenElement || document.body;
        if (this.root.parentNode!==host) host.append(this.root);
        const r = this.video.getBoundingClientRect();
        const rail = Math.min(248,Math.max(184,r.width-58),innerWidth-44);
        this.root.style.setProperty("--rail",rail+"px");
        this.root.style.left = Math.max(4,Math.min(r.left+12,innerWidth-40-(this.panel.inert ? 0 : rail)))+"px";
        this.root.style.top = Math.max(4,Math.min(r.top+12,innerHeight-this.root.offsetHeight-6))+"px";
    }
    open(value) {
        this.panel.inert = !value;
        this.sun.setAttribute("aria-expanded",String(value));
        if (this.video) this.position();
    }
    remember(enabled) {
        const pref = {gamma: this.levels.gamma, enabled: !!enabled};
        if (this.current.startsWith("session:")) this.session.set(this.current, pref);
        else this.people[this.current] = pref;
    }
    save() {
        this.defaults = {...this.levels};
        this.api.Data.save("levels",this.defaults);
        this.api.Data.save("people",this.people);
    }
    refresh() {
        const enabled = this.active.has(this.video);
        this.sun.classList.toggle("on",enabled);
        this.toggle.title = enabled ? "Turn off" : "Turn on";
        this.toggle.setAttribute("aria-label",this.toggle.title);
        this.toggle.setAttribute("aria-pressed",String(enabled));
        this.slider.value = this.levels.gamma;
        this.slider.nextElementSibling.value = this.levels.gamma.toFixed(2);
    }
    paint(video, gamma, key) {
        let state = this.active.get(video);
        if (!state) {
            const id = "stream-light-"+crypto.randomUUID();
            const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
            svg.style.cssText = "position:fixed;width:0;height:0;pointer-events:none";
            svg.innerHTML = `<defs><filter id="${id}" color-interpolation-filters="sRGB">
              <feComponentTransfer><feFuncR type="gamma"/><feFuncG type="gamma"/><feFuncB type="gamma"/></feComponentTransfer>
            </filter></defs>`;
            document.body.append(svg);
            const base = getComputedStyle(video).filter;
            state = {svg,id,base:base==="none"?"":base,source:video.srcObject,
                filter:video.style.filter,priority:video.style.getPropertyPriority("filter")};
            this.active.set(video,state);
        }
        state.levels = {gamma};
        state.key = key;
        for (const fn of state.svg.querySelector("feComponentTransfer").children)
            fn.setAttribute("exponent",String(1/gamma));
        video.style.setProperty("filter",`${state.base} url("#${state.id}")`,"important");
    }
    enable(value) {
        this.remember(value);
        const video = this.video;
        if (!value) this.restore(video);
        else if (this.eligible(video)) this.paint(video, this.levels.gamma, this.current);
        this.sync();
        this.refresh();
    }
    restore(video) {
        const state = this.active.get(video);
        if (!state) return;
        if (video.style.filter.includes(state.id)) video.style.setProperty("filter",state.filter,state.priority);
        state.svg.remove();
        this.active.delete(video);
    }
    tick() {
        this.sync();
        if (!this.root.hidden) {
            if (this.video.srcObject !== this.source || !this.eligible(this.video)) {
                this.open(false);
                this.root.hidden = true;
            } else {
                this.position();
                if (this.toggle.getAttribute("aria-pressed") !== String(this.active.has(this.video))) this.refresh();
            }
        }
    }
    sync() {
        for (const [video,state] of this.active)
            if (video.srcObject !== state.source || !this.eligible(video)) this.restore(video);
        for (const video of this.videos()) {
            const key = this.key(video);
            const pref = this.pref(key);
            const state = this.active.get(video);
            if (!pref?.enabled) { this.restore(video); continue; }
            if (state && state.key === key && state.levels.gamma === pref.gamma && video.style.filter.includes(state.id)) continue;
            this.paint(video, pref.gamma, key);
        }
    }
    stop() {
        clearInterval(this.timer);
        clearTimeout(this.hide);
        this.events.abort();
        for (const video of this.active.keys()) this.restore(video);
        this.root.remove();
        this.api.DOM.removeStyle();
    }
};

// BEGIN AUTO-UPDATER (generated from tools/updater.js by tools/sync-updater.js)
(() => {
    const NAME = "StreamLight";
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
