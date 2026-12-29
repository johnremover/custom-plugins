/**
 * @name StreamLayout
 * @author mytho
 * @version 1.2.0
 * @description Drag screen shares inside the call viewer. Press Alt+Shift+R to restore Discord's layout.
 */
module.exports = class StreamLayout {
    start() {
        this.moves = new Map();
        this.events = new AbortController();
        this.style = document.createElement("style");
        this.style.textContent = `
            [data-stream-layout] {
                translate: var(--stream-layout-x) var(--stream-layout-y) !important;
                z-index: var(--stream-layout-order) !important;
            }
            [data-stream-layout-fit] { scale: var(--stream-layout-scale) !important; transform-origin: top left !important }
            [data-stream-layout="relative"] { position: relative !important }
            [data-stream-layout-dragging], [data-stream-layout-dragging] * {
                cursor: grabbing !important;
                user-select: none !important;
            }`;
        document.head.append(this.style);
        const on = (type, fn) => window.addEventListener(type, fn, {
            capture: true, signal: this.events.signal
        });
        on("pointerdown", e => this.begin(e));
        on("pointermove", e => this.move(e));
        on("pointerup", e => {
            if (e.pointerId !== this.drag?.id) return;
            if (this.drag.started) this.move(e);
            this.finish();
        });
        for (const type of ["pointercancel", "lostpointercapture"]) {
            on(type, e => {
                if (e.pointerId === this.drag?.id) this.finish();
            });
        }
        on("blur", e => { if (e.target === window) this.finish(); });
        on("dragstart", e => { if (this.drag) e.preventDefault(); });
        on("click", e => {
            // Pointerdown cancellation alone doesn't prevent Chromium's click.
            if (this.click && e.pointerId === this.click.id && this.click.tile.contains(e.target)) {
                e.preventDefault();
                e.stopPropagation();
                this.click = null;
            }
        });
        on("keydown", e => {
            if (!e.altKey || !e.shiftKey || e.code !== "KeyR" || !this.moves.size) return;
            e.preventDefault();
            e.stopPropagation();
            this.reset();
        });
        this.timer = setInterval(() => this.refresh(), 250);
    }

    // Match Discord screen-share participants, stopping before a camera's parent call.
    share(video) {
        let fiber = BdApi.ReactUtils?.getInternalInstance?.(video)
            ?? video[Object.keys(video).find(k => k.startsWith("__reactFiber$"))];
        for (let i = 0; fiber && i < 45; i++, fiber = fiber.return) {
            const props = fiber.memoizedProps;
            if (!props) continue;
            const p = props.participant ?? props.videoParticipant;
            const key = props.streamKey ?? p?.id;
            if (typeof key === "string" && /^(?:stream:)?(?:guild:\d+:\d+|call:\d+):\d+$/.test(key)) return key;
            const owner = (p?.stream ?? props.stream)?.ownerId;
            if (owner) return owner;
            if (p?.user && (p.stream || p.type === "STREAM")) return p.user.id;
            if (p?.type === "CAMERA" || p?.type === "USER") return null;
        }
        // Some builds expose only the MediaStream, without participant metadata.
        return video.srcObject;
    }

    locate(video) {
        // Include wrappers with the same footprint (overlays, labels and tile controls).
        // Stop before a row, a shared grid, or the viewer itself.
        const r = video.getBoundingClientRect();
        let tile = video;
        const viewer = '[class*="videoGrid_"],[class*="videoGridWrapper_"],[class*="callContainer_"],[class*="callWrapper_"],[class*="videoCall_"],[class~="videoGrid"]';
        const explicit = video.closest('[class*="tile_" i], [class*="videoTile" i], [data-selenium-video-tile]');
        if (explicit && explicit.querySelectorAll("video").length === 1) tile = explicit;
        for (let el = tile.parentElement; el && el !== document.body; el = el.parentElement) {
            const box = el.getBoundingClientRect();
            if (el.matches(viewer) || box.width > Math.max(r.width, tile.clientWidth) + 24 || box.height > Math.max(r.height, tile.clientHeight) + 24 ||
                el.querySelectorAll("video").length > 1) break;
            tile = el;
        }
        const parent = tile.parentElement;
        if (!parent || parent === document.body) return;
        // Rows can be only one tile high. Prefer the surrounding grid or call.
        let area = parent.closest(viewer);
        // An unnamed row or wrapper can be exactly the size of the stream.
        if (!area) {
            for (let el = parent; el && el !== document.body && el.id !== "app-mount"; el = el.parentElement) {
                if (el.matches('[class*="base_"],[class*="layers_"]')) break;
                if (el.querySelectorAll("video").length > 1) {
                    area = el;
                    if (el.clientHeight > tile.clientHeight + 24 && el.clientWidth > tile.clientWidth + 24) break;
                }
            }
        }
        if (!area) {
            area = parent;
            while (area.parentElement && area.parentElement !== document.body &&
                (area.clientHeight <= tile.clientHeight + 24 || area.clientWidth <= tile.clientWidth + 24)) {
                const outer = area.parentElement;
                if (outer.id === "app-mount" || outer.matches('[class*="base_"],[class*="layers_"]')) break;
                if (outer.querySelectorAll("video").length <= area.querySelectorAll("video").length &&
                    !area.matches('[class*="row" i],[class*="grid" i]')) break;
                area = outer;
            }
        }
        return {tile, area};
    }

    begin(e) {
        this.click = null;
        if (this.drag || e.ctrlKey || e.metaKey || e.button !== 0 ||
            e.target.closest?.("input,textarea,select,a,[role=slider],[role=menu],[contenteditable=true],#stream-light-controls")) return;
        for (const video of document.querySelectorAll("video")) {
            if (!video.srcObject || !video.clientWidth || !video.clientHeight) continue;
            const owner = this.share(video);
            if (!owner) continue;
            const match = this.locate(video);
            if (!match) continue;
            const {tile, area} = match;
            const rect = tile.getBoundingClientRect();
            if (!rect.width || !rect.height || e.clientX < rect.left || e.clientX > rect.right ||
                e.clientY < rect.top || e.clientY > rect.bottom) continue;
            if (!tile.contains(e.target)) {
                if (!area.contains(e.target) || e.target.closest("[data-stream-layout]") ||
                    !document.elementsFromPoint(e.clientX,e.clientY).includes(tile)) continue;
            }
            const button = e.target.closest("button,[role=button]");
            if (button && (button.clientWidth < rect.width * .8 || button.clientHeight < rect.height * .8)) continue;
            this.drag = {video, owner, tile, area, id:e.pointerId, startX:e.clientX, startY:e.clientY,
                x:e.clientX - rect.left, y:e.clientY - rect.top};
            return;
        }
    }

    activate(drag) {
        const {tile, video, owner, area} = drag;
        const item = this.moves.get(tile) ?? {tile, dx: 0, dy: 0};
        Object.assign(item, {video, owner, area});
        this.moves.delete(tile);
        this.moves.set(tile, item);
        let order = 1;
        for (const other of this.moves.values()) {
            other.tile.style.setProperty("--stream-layout-order", ++order);
        }
        if (!tile.hasAttribute("data-stream-layout")) {
            tile.dataset.streamLayout = getComputedStyle(tile).position === "static" ? "relative" : "placed";
        }
        // Leave room to drag in a viewer with a maximized share.
        const box = area.getBoundingClientRect();
        const rect = tile.getBoundingClientRect();
        if (!tile.hasAttribute("data-stream-layout-fit") &&
            (rect.width >= box.width - 4 || rect.height >= box.height - 4)) {
            const scale = .8 * Math.min(1, box.width / rect.width, box.height / rect.height);
            tile.dataset.streamLayoutFit = "";
            tile.style.setProperty("--stream-layout-scale", scale);
            drag.x *= scale;
            drag.y *= scale;
        }
        tile.dataset.streamLayoutDragging = "";
        drag.item = item;
        drag.started = true;
        this.click = {id: drag.id, tile};
        tile.setPointerCapture(drag.id);
    }

    move(e) {
        const drag = this.drag;
        if (!drag || drag.id !== e.pointerId) return;
        if (!drag.started) {
            if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
            if (!drag.tile.isConnected || !(e.buttons & 1)) return this.finish();
            this.activate(drag);
        }
        e.preventDefault();
        e.stopPropagation();
        this.place(drag.item, e.clientX - drag.x, e.clientY - drag.y);
    }

    place(item, left, top) {
        const {tile, area} = item;
        const box = area.getBoundingClientRect();
        const rect = tile.getBoundingClientRect();
        const x = Math.max(0, box.left), y = Math.max(0, box.top);
        const width = Math.max(0, Math.min(innerWidth, box.right) - x - rect.width);
        const height = Math.max(0, Math.min(innerHeight, box.bottom) - y - rect.height);
        if (left !== undefined) {
            item.x = width ? Math.max(0, Math.min(1, (left - x) / width)) : 0;
            item.y = height ? Math.max(0, Math.min(1, (top - y) / height)) : 0;
        }
        // Store fractions of available travel so resizing keeps tiles in bounds.
        const dx = item.dx + x + item.x * width - rect.left;
        const dy = item.dy + y + item.y * height - rect.top;
        if (left !== undefined || Math.abs(dx - item.dx) > .01 || Math.abs(dy - item.dy) > .01) {
            item.dx = dx;
            item.dy = dy;
            tile.style.setProperty("--stream-layout-x", dx + "px");
            tile.style.setProperty("--stream-layout-y", dy + "px");
        }
    }

    finish() {
        if (!this.drag) return;
        const {tile, id, started} = this.drag;
        this.drag = null;
        if (!started) return;
        delete tile.dataset.streamLayoutDragging;
        if (tile.hasPointerCapture(id)) tile.releasePointerCapture(id);
    }

    refresh() {
        for (const item of this.moves.values()) {
            const {tile, video, area, owner} = item;
            if (!area.isConnected || !area.contains(tile) || !tile.contains(video) ||
                !video.srcObject || this.share(video) !== owner) this.restore(item);
            else if (tile.clientWidth && tile.clientHeight && item !== this.drag?.item) this.place(item);
        }
    }

    restore(item) {
        if (this.drag?.item === item) this.finish();
        const {tile} = item;
        if (this.click?.tile === tile) this.click = null;
        delete tile.dataset.streamLayout;
        delete tile.dataset.streamLayoutFit;
        for (const key of ["x", "y", "order", "scale"]) tile.style.removeProperty("--stream-layout-" + key);
        this.moves.delete(tile);
    }

    reset() {
        this.finish();
        for (const item of this.moves.values()) this.restore(item);
        this.click = null;
    }

    stop() {
        clearInterval(this.timer);
        this.events.abort();
        this.reset();
        this.style.remove();
    }
};

// BEGIN AUTO-UPDATER (generated from tools/updater.js by tools/sync-updater.js)
(() => {
    const NAME = "StreamLayout";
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
