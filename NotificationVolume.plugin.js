/**
 * @name NotificationVolume
 * @author mytho
 * @version 1.0.1
 * @description Adjust message alerts, ringtones and interface sounds without changing voice or stream volume.
 */

const NAME = "NotificationVolume";

module.exports = class NotificationVolume {
    start() {
        const saved = BdApi.Data.load(NAME, "percent");
        this.percent = Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) : 100;
        this.tracked = new WeakMap();
        this.refs = new Set();
        this.running = true;
        this.depth = 0;
        this.connect();
        this.timer = setInterval(() => this.connect(), 3000);
    }

    findSound() {
        const {Webpack} = BdApi;
        const valid = proto => typeof proto?.play === "function" &&
            typeof proto.playWithListener === "function" &&
            (typeof proto.ensureAudio === "function" || typeof proto._ensureAudio === "function");
        const exported = Webpack.getModule(value => valid(value?.prototype), {searchExports:true});
        if (exported) return exported.prototype;

        // Discord usually keeps the class private. Identify the sound utility
        // module by its playback function, then construct a silent instance.
        const utils = Webpack.getModule(value => value && typeof value === "object" &&
            Object.values(value).some(fn => typeof fn === "function" && fn.toString().includes(".playWithListener(")) &&
            Object.values(value).some(fn => typeof fn === "function" && fn.toString().includes(".getSoundpack(")));
        const factory = utils?.createSound ?? Object.values(utils ?? {}).find(fn =>
            typeof fn === "function" && /return new /.test(fn.toString()) && !fn.toString().includes("playWithListener"));
        const create = factory ?? Webpack.getBySource?.(".getSoundpack(", "return new ") ??
            window.BDFDB_Global?.LibraryModules?.SoundUtils?.createSound;
        if (typeof create !== "function") return;
        const instance = create("call_calling");
        const proto = instance && Object.getPrototypeOf(instance);
        if (valid(proto)) return proto;
    }

    connect() {
        const custom = BdApi.Plugins.isEnabled("NotificationSounds") &&
            BdApi.Plugins.get("NotificationSounds")?.instance;
        if (this.custom !== custom) {
            this.unhookCustom?.();
            this.unhookLoad?.();
            this.unhookLoad = null;
            this.unhookCustom = null;
            this.custom = custom;
        }
        if (custom?.playAudio && !this.unhookCustom) {
            // Only observe detached audio while NotificationSounds creates an alert.
            this.unhookLoad = BdApi.Patcher.before(NAME, HTMLMediaElement.prototype, "load", audio => {
                if (this.depth) this.track(audio);
            });
            this.unhookCustom = BdApi.Patcher.instead(NAME, custom, "playAudio", (receiver, args, original) => {
                this.depth++;
                try {
                    return original.apply(receiver, args);
                } finally {
                    this.depth--;
                }
            });
        }
        if (this.native) return;
        try {
            const proto = this.findSound();
            if (proto) this.native = this.hook(proto, proto.ensureAudio ? "ensureAudio" : "_ensureAudio");
        } catch (error) {
            if (!this.warned) console.warn(NAME, error);
        }
        if (!this.native && !this.warned) {
            this.warned = true;
            BdApi.UI.showToast("NotificationVolume is waiting for Discord's built-in sound player.", {type:"warning"});
        }
    }

    hook(target, method) {
        // Discord chains .then() on this result during STREAM_SERVER_UPDATE.
        // Observe it without replacing the method's receiver or its return value.
        return BdApi.Patcher.after(NAME, target, method, (sound, args, result) => {
            const attach = audio => {
                try {
                    this.track(audio ?? sound?.audio ?? sound?._audio);
                } catch (error) {
                    if (!this.trackFailed) console.warn(NAME, error);
                    this.trackFailed = true;
                }
            };
            if (typeof result?.then === "function") result.then(attach, () => {});
            else attach(result);
        });
    }

    // Only wrap individual sound effects. Preserve their unscaled volume so
    // repeats, slider changes and restoring from mute never compound the gain.
    track(audio) {
        if (!this.running || !(audio instanceof HTMLAudioElement) || audio.srcObject ||
            this.tracked.has(audio) || Object.hasOwn(audio, "volume")) return;
        const volume = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
        if (!volume?.set || !Object.isExtensible(audio)) return;
        const state = {base:audio.volume};
        state.apply = () => volume.set.call(audio, state.base * this.percent / 100);
        state.set = value => {
            const n = Number(value);
            if (!(n >= 0 && n <= 1)) return volume.set.call(audio, value);
            state.base = n;
            state.apply();
        };
        Object.defineProperty(audio, "volume", {configurable:true, get:volume.get, set:state.set});
        this.tracked.set(audio, state);
        this.refs.add(new WeakRef(audio));
        state.apply();
    }

    update(restore = false) {
        for (const ref of this.refs) {
            const audio = ref.deref();
            if (!audio) { this.refs.delete(ref); continue; }
            const state = this.tracked.get(audio);
            if (Object.getOwnPropertyDescriptor(audio, "volume")?.set !== state.set) continue;
            if (restore) {
                delete audio.volume;
                audio.volume = state.base;
            } else state.apply();
        }
    }

    getSettingsPanel() {
        const panel = document.createElement("div");
        panel.style.cssText = "padding:16px;color:var(--text-normal)";
        panel.innerHTML = `<label>Notification volume <output style="float:right"></output>
            <input style="display:block;width:100%;margin:14px 0;accent-color:#5865f2" type="range" min="0" max="100" step="1">
            </label><p>0% silences alerts. 100% keeps their original volume. Voice and stream audio stay unchanged.</p>`;
        const slider = panel.querySelector("input");
        const show = () => panel.querySelector("output").value = this.percent + "%";
        slider.value = this.percent;
        show();
        slider.oninput = () => {
            this.percent = slider.valueAsNumber;
            show();
            this.update();
        };
        slider.onchange = () => BdApi.Data.save(NAME, "percent", this.percent);
        if (!this.native) panel.append(" Waiting for Discord's built-in sound player.");
        if (this.unhookCustom) panel.append(" NotificationSounds custom alerts are connected.");
        return panel;
    }

    stop() {
        this.running = false;
        clearInterval(this.timer);
        BdApi.Patcher.unpatchAll(NAME);
        this.update(true);
        this.refs.clear();
        this.native = this.unhookLoad = this.unhookCustom = this.custom = null;
        this.warned = false;
    }
};
