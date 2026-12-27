/**
 * @name StreamLight
 * @author mytho
 * @version 1.2.1
 * @description Hover over a live video and click the sun or press Alt+Shift+B to adjust gamma locally.
 */
module.exports = class StreamLight {
    start() {
        this.api = new BdApi("StreamLight");
        const saved = this.api.Data.load("levels");
        this.levels = {gamma: this.limit(saved?.gamma, 1, 4, 1.8)};
        this.defaults = {...this.levels};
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
        this.toggle.onclick = () => this.enable(!this.active.has(this.video));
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
        this.timer = setInterval(() => {
            for (const [video,state] of this.active)
                if (video.srcObject !== state.source || !this.eligible(video)) this.restore(video);
            if (!this.root.hidden) {
                if (this.video.srcObject !== this.source || !this.eligible(this.video)) {
                    this.open(false);
                    this.root.hidden = true;
                } else this.position();
            }
        }, 300);
    }
    limit(n,min,max,fallback) {
        return Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : fallback;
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
    show(video) {
        if (this.video!==video || this.root.hidden) {
            this.video = video;
            this.source = video.srcObject;
            this.levels = {...(this.active.get(video)?.levels || this.defaults)};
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
    save() {
        this.defaults = {...this.levels};
        this.api.Data.save("levels",this.defaults);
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
    enable(value) {
        const video = this.video;
        if (!value) this.restore(video);
        else {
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
            state.levels = {...this.levels};
            for (const fn of state.svg.querySelector("feComponentTransfer").children)
                fn.setAttribute("exponent",String(1/this.levels.gamma));
            video.style.setProperty("filter",`${state.base} url("#${state.id}")`,"important");
        }
        this.refresh();
    }
    restore(video) {
        const state = this.active.get(video);
        if (!state) return;
        if (video.style.filter.includes(state.id)) video.style.setProperty("filter",state.filter,state.priority);
        state.svg.remove();
        this.active.delete(video);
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

