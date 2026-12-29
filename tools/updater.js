// BEGIN AUTO-UPDATER (generated from tools/updater.js by tools/sync-updater.js)
(() => {
    const NAME = "__NAME__";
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
