/**
 * @name StreamLayout
 * @author mytho
 * @version 1.0.0
 * @description Alt-drag screen shares inside the call viewer. Press Alt+Shift+R to restore Discord's layout.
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
            this.move(e);
            this.finish();
        });
        for (const type of ["pointercancel", "lostpointercapture"]) {
            on(type, e => {
                if (e.pointerId === this.drag?.id) this.finish();
            });
        }
        on("blur", () => this.finish());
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
            if (p?.user) return p.stream || p.type === "STREAM" ? p.user.id : null;
        }
        return null;
    }

    locate(video) {
        // Include wrappers with the same footprint (overlays, labels and tile controls).
        // Stop before a row, a shared grid, or the viewer itself.
        const r = video.getBoundingClientRect();
        let tile = video;
        const viewer = '[class*="videoGrid_"],[class*="videoGridWrapper_"],[class*="callContainer_"],[class*="callWrapper_"],[class*="videoCall_"],[class~="videoGrid"]';
        for (let el = video.parentElement; el && el !== document.body; el = el.parentElement) {
            const box = el.getBoundingClientRect();
            if (el.matches(viewer) || box.width > r.width + 24 || box.height > r.height + 24 ||
                el.querySelectorAll("video").length > 1) break;
            tile = el;
        }
        const parent = tile.parentElement;
        if (!parent || parent === document.body) return;
        // Rows can be only one tile high. Prefer the surrounding grid or call.
        let area = parent.closest(viewer);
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
        if (this.drag || !e.altKey || e.ctrlKey || e.metaKey || e.button !== 0 ||
            e.target.closest?.("button,input,textarea,select,a,[role=slider],[role=menu],#stream-light-controls")) return;
        for (const video of document.querySelectorAll("video")) {
            if (!video.srcObject || !video.clientWidth || !video.clientHeight) continue;
            const owner = this.share(video);
            if (!owner) continue;
            const match = this.locate(video);
            if (!match || !match.tile.contains(e.target)) continue;
            const {tile, area} = match;
            const rect = tile.getBoundingClientRect();
            if (!rect.width || !rect.height) continue;
            e.preventDefault();
            e.stopPropagation();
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
            tile.dataset.streamLayoutDragging = "";
            this.drag = {item, id: e.pointerId, x: e.clientX - rect.left, y: e.clientY - rect.top};
            this.click = {id: e.pointerId, tile};
            tile.setPointerCapture(e.pointerId);
            this.place(item, rect.left, rect.top);
            return;
        }
    }

    move(e) {
        const drag = this.drag;
        if (!drag || drag.id !== e.pointerId) return;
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
        const {item: {tile}, id} = this.drag;
        this.drag = null;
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
        for (const key of ["x", "y", "order"]) tile.style.removeProperty("--stream-layout-" + key);
        this.moves.delete(tile);
    }

    reset() {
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
