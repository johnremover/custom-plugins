/**
 * @name StreamLight
 * @author mytho
 * @version 1.0.0
 * @description Hover over a live video and click the sun or press Alt+Shift+B to adjust gamma and brightness locally.
 */
module.exports = class StreamLight {
    start() {
        this.api = new BdApi("StreamLight");
        const saved = this.api.Data.load("levels");
        this.levels = {
            gamma: this.limit(saved?.gamma, 1, 4, 1.8),
            brightness: this.limit(saved?.brightness, 50, 200, 105)
        };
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
          <section hidden>
            <header>Stream lighting <button class="close" aria-label="Close">×</button></header>
            <label>Gamma <output></output><input type="range" min="1" max="4" step=".05" name="gamma"></label>
            <label>Brightness <output></output><input type="range" min="50" max="200" name="brightness"></label>
            <footer><button class="toggle"></button><button class="reset">Reset</button></footer>
          </section>`;
        this.api.DOM.addStyle(`
          #stream-light-controls {position:fixed;z-index:2147483646;color:white;font:14px var(--font-primary,sans-serif);-webkit-app-region:no-drag}
          #stream-light-controls button {color:inherit;background:#ffffff1c;padding:7px 11px;border-radius:7px;cursor:pointer;font-weight:600}
          #stream-light-controls .sun {display:grid;place-items:center;background:#15161bd9;width:34px;height:34px;padding:0;border-radius:50%}
          #stream-light-controls .sun.on {color:#ffcf75}
          #stream-light-controls button:hover {background:#494b55}
          #stream-light-controls section {margin-top:5px;background:#1b1c22;padding:14px;border:1px solid #ffffff24;border-radius:12px;width:226px;box-shadow:0 8px 26px #0007}
          #stream-light-controls header,#stream-light-controls footer {display:flex;align-items:center;justify-content:space-between;font-weight:600}
          #stream-light-controls .close {font-size:20px;padding:0 6px;background:none}
          #stream-light-controls label {display:block;margin:12px 0;color:#dedee5}
          #stream-light-controls output {float:right;color:#ffcf75;font-variant-numeric:tabular-nums}
          #stream-light-controls input {display:block;width:100%;accent-color:#ffbf55;cursor:pointer;margin:6px 0}
          #stream-light-controls .toggle:hover {background:#ffe2a8}
          #stream-light-controls .toggle {background:#ffcf75;color:#211a10}
        `);
        const find = s => this.root.querySelector(s);
        this.sun = find(".sun");
        this.panel = find("section");
        this.toggle = find(".toggle");
        this.sun.onclick = () => this.open(this.panel.hidden);
        find(".close").onclick = () => this.open(false);
        this.toggle.onclick = () => this.enable(!this.active.has(this.video));
        find(".reset").onclick = () => {
            this.levels = {gamma:1,brightness:100};
            this.enable(false);
            this.save();
        };
        for (const input of this.root.querySelectorAll("input")) {
            input.oninput = () => {
                this.levels[input.name] = input.valueAsNumber;
                this.enable(true);
            };
            input.onchange = () => this.save();
        }
        on("pointermove", e => {
            if (!this.panel.hidden || this.root.contains(e.target)) return;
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
            if (e.key === "Escape" && !this.panel.hidden) {
                this.open(false);
                e.stopPropagation();
            } else if (e.altKey && e.shiftKey && e.code === "KeyB" && !e.repeat) {
                const video = !this.root.hidden ? this.video : this.videos()[0];
                if (video) {
                    e.preventDefault();
                    this.show(video);
                    this.open(this.panel.hidden);
                }
            }
        });
        this.timer = setInterval(() => {
            for (const [video,state] of this.active)
                if (!video.isConnected || video.srcObject !== state.source) this.restore(video);
            if (!this.root.hidden) {
                if (!this.video.isConnected || !this.video.clientWidth || this.video.srcObject !== this.source) {
                    this.open(false);
                    this.root.hidden = true;
                } else this.position();
            }
        }, 300);
    }
    limit(n,min,max,fallback) {
        return Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : fallback;
    }
    videos() {
        return Array.from(document.querySelectorAll("video")).filter(v =>
            v.srcObject && v.clientWidth >= 100 && v.clientHeight >= 60 && v.getClientRects().length
        ).sort((a,b) => b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight);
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
            if (this.panel.hidden && !this.root.matches(":hover")) this.root.hidden = true;
        }, 2400);
    }
    position() {
        const host = document.fullscreenElement || document.body;
        if (this.root.parentNode!==host) host.append(this.root);
        const r = this.video.getBoundingClientRect();
        this.root.style.left = Math.max(4,Math.min(r.left+12,innerWidth-this.root.offsetWidth-6))+"px";
        this.root.style.top = Math.max(4,Math.min(r.top+12,innerHeight-this.root.offsetHeight-6))+"px";
    }
    open(value) {
        this.panel.hidden = !value;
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
        this.toggle.textContent = enabled ? "Turn off" : "Turn on";
        for (const input of this.root.querySelectorAll("input")) {
            input.value = this.levels[input.name];
            input.previousElementSibling.value = input.name==="gamma" ? Number(input.value).toFixed(2) : input.value+"%";
        }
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
            video.style.setProperty("filter",`${state.base} url("#${state.id}") brightness(${this.levels.brightness}%)`,"important");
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

