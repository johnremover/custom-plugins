/**
 * @name VolumeBooster
 * @author mytho
 * @version 1.1.0
 * @description Extend Discord's user, bot and stream volume sliders to 400% on desktop.
 */

const NAME = "VolumeBooster";
// Discord's native slider converts each additional 100 percentage points to +6 dB.
const amplitude = percent => 100 * Math.pow(10, (percent / 100 - 1) * 6 / 20);
const normalMax = amplitude(200);
const boostedMax = amplitude(400);
const keyFor = (id, context = "default") => context + ":" + id;

module.exports = class VolumeBooster {
    start() {
        const {Webpack, Patcher, Plugins, UI} = BdApi;
        if (Plugins.isEnabled("BetterVolume")) {
            UI.showToast("Disable BetterVolume first, then toggle VolumeBooster off and on.", {type: "warning"});
            return;
        }
        const store = Webpack.getStore("MediaEngineStore");
        const actions = Webpack.getByKeys("setLocalVolume", "toggleLocalMute");
        if (!store?.getMediaEngine?.()?.eachConnection || !actions) {
            UI.showToast("VolumeBooster couldn't find Discord's desktop volume controls.", {type: "error"});
            return;
        }

        this.controller = new AbortController();
        this.store = store;
        this.boosts = new Map();
        // Keep the persisted setting in Discord's range. The original action still
        // handles mute state, analytics and synchronization in its usual context.
        Patcher.before(NAME, actions, "setLocalVolume", (_, args) => {
            const [id, value, context = "default"] = args;
            const key = keyFor(id, context);
            if (value > normalMax && Number.isFinite(value)) {
                this.boosts.set(key, {id, context, value: Math.min(value, boostedMax)});
                args[1] = normalMax;
            } else {
                this.boosts.delete(key);
            }
        });
        Patcher.after(NAME, store, "getLocalVolume", (_, [id, context], saved) => {
            const boost = this.boosts.get(keyFor(id, context));
            if (boost && this.atLimit(saved)) return boost.value;
        });
        // The store also changes on reconnect and when synced settings arrive.
        this.refresh = () => {
            for (const [key, boost] of this.boosts) {
                const saved = store.getLocalVolume(boost.id, boost.context);
                if (saved !== boost.value) {
                    this.boosts.delete(key);
                    continue;
                }
                this.applyVolume(boost, boost.value);
            }
        };
        store.addChangeListener(this.refresh);
        Patcher.after(NAME, actions, "setLocalVolume", this.refresh);
        this.patchSlider(source => source.includes('"user-volume"'));
        this.patchSlider(source => source.includes("currentVolume:") && source.includes("setLocalVolume") && source.includes("maxValue:"));
    }

    atLimit(value) {
        // Settings sync can round the stored amplitude.
        return Math.abs(value - normalMax) < 1;
    }

    applyVolume({id, context}, value) {
        this.store.getMediaEngine()?.eachConnection(connection => {
            if (connection.context === context && connection.localVolumes?.[id] !== value) {
                connection.setLocalVolume(id, value);
            }
        }, context);
    }

    patchSlider(matches) {
        const {Webpack, Patcher} = BdApi;
        const {signal} = this.controller;
        const findKey = exports => {
            if (!exports || typeof exports !== "object" || Array.isArray(exports)) return;
            return Object.keys(exports).find(key => {
                const fn = exports[key];
                return typeof fn === "function" && matches(fn.toString());
            });
        };
        const filter = exports => findKey(exports) !== undefined;
        const install = exports => {
            if (signal.aborted || !exports) return;
            Patcher.after(NAME, exports, findKey(exports), (_, args, result) => this.extend(result));
        };
        const loaded = Webpack.getModule(filter, {defaultExport: false});
        if (loaded) install(loaded);
        else Webpack.waitForModule(filter, {defaultExport: false, signal}).then(install).catch(error => {
            if (!signal.aborted) console.error(NAME, error);
        });
    }

    // MenuControlItem renders its slider later. Stream controls return it as
    // a child. Preserve Discord's callbacks, keyboard handling and conversion.
    extend(node) {
        const {React} = BdApi;
        if (Array.isArray(node)) return node.map(child => this.extend(child));
        if (!React.isValidElement(node)) return node;
        const {control, children, maxValue, onChange, onValueChange} = node.props;
        if (maxValue === 200 && (onChange || onValueChange)) {
            return React.cloneElement(node, {maxValue: 400});
        }
        if (typeof control === "function") {
            return React.cloneElement(node, {control: (...args) => this.extend(control(...args))});
        }
        return children == null ? node : React.cloneElement(node, {children: this.extend(children)});
    }

    stop() {
        if (!this.controller) return;
        this.controller.abort();
        this.store.removeChangeListener(this.refresh);
        BdApi.Patcher.unpatchAll(NAME);
        for (const boost of this.boosts.values()) {
            this.applyVolume(boost, this.store.getLocalVolume(boost.id, boost.context));
        }
        this.boosts.clear();
        this.controller = null;
    }
};

// BEGIN AUTO-UPDATER (generated from tools/updater.js by tools/sync-updater.js)
(() => {
    const NAME = "VolumeBooster";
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
