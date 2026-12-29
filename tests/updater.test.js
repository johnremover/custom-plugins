const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {withUpdater} = require("../tools/sync-updater.js");

const root = path.join(__dirname, "..");
const plugins = fs.readdirSync(root).filter(f => f.endsWith(".plugin.js"));

function harness(t, file, {remote, inCall = false} = {}) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bd-updater-"));
    t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
    const local = fs.readFileSync(path.join(root, file), "utf8");
    const target = path.join(folder, file);
    fs.writeFileSync(target, local);
    const name = file.replace(".plugin.js", "");
    const timers = [];
    const env = {inCall, remote: remote ?? local, urls: [], toasts: [], warnings: []};
    const BdApi = {
        Net: {fetch: async url => { env.urls.push(url); return {ok: true, text: async () => env.remote}; }},
        Plugins: {folder, get: id => id === name ? {filename: file} : undefined},
        Webpack: {getStore: () => ({getVoiceChannelId: () => env.inCall ? "1" : null})},
        UI: {showToast: msg => env.toasts.push(msg)}
    };
    // Replace the plugin body so only the updater runs.
    const stub = local.slice(0, local.indexOf("*/") + 2) +
        "\nmodule.exports = class { start() { this.started = true; } stop() { this.started = false; } };\n" +
        local.slice(local.indexOf("// BEGIN AUTO-UPDATER"));
    const mod = {exports: {}};
    new Function("require", "module", "BdApi", "setTimeout", "clearTimeout", "console", stub)(
        require, mod, BdApi,
        (fn, delay) => { const entry = {fn, delay}; timers.push(entry); return entry; },
        entry => { if (entry) entry.cancelled = true; },
        {warn: (...args) => env.warnings.push(args)}
    );
    const plugin = new mod.exports();
    plugin.start();
    const pending = () => timers.filter(e => !e.cancelled && !e.done);
    return {
        ...{env, plugin, local, pending},
        disk: () => fs.readFileSync(target, "utf8"),
        fire: async () => { const [e] = pending(); e.done = true; await e.fn(); }
    };
}

const bump = (text, version) => text.replace(/@version \S+/, `@version ${version}`);

for (const file of plugins) {
    test(`${file} has the current updater and installs newer versions`, async t => {
        const h = harness(t, file);
        assert.equal(h.local.replace(/\r\n/g, "\n"), withUpdater(h.local));
        assert.equal(h.plugin.started, true);
        h.env.remote = bump(h.local, "99.0.0");
        await h.fire();
        assert.deepEqual(h.env.warnings, []);
        assert.equal(h.env.urls[0], `https://raw.githubusercontent.com/johnremover/custom-plugins/main/${file}`);
        assert.equal(h.disk(), h.env.remote.replace(/^\uFEFF/, ""));
        assert.equal(h.env.toasts.length, 1);
    });
}

test("same, older, foreign and broken files are ignored", async t => {
    const h = harness(t, plugins[0]);
    for (const remote of [
        h.local + "\n// changed",
        bump(h.local, "0.9.9"),
        bump(h.local, "99.0.0").replace(/@name \S+/, "@name Other"),
        bump(h.local, "99.0.0").slice(0, -200),
        "<html>404</html>"
    ]) {
        h.env.remote = remote;
        await h.fire();
        assert.equal(h.disk(), h.local);
        assert.equal(h.pending().length, 1);
    }
});

test("updates wait until the call ends", async t => {
    const h = harness(t, plugins[0], {inCall: true});
    h.env.remote = bump(h.local, "99.0.0");
    await h.fire();
    assert.equal(h.disk(), h.local);
    assert.equal(h.pending()[0].delay, 5 * 60 * 1000);
    h.env.inCall = false;
    await h.fire();
    assert.equal(h.disk(), h.env.remote);
});

test("stopping the plugin cancels checks", async t => {
    const h = harness(t, plugins[0]);
    h.env.remote = bump(h.local, "99.0.0");
    const running = h.fire();
    h.plugin.stop();
    await running;
    assert.equal(h.disk(), h.local);
    assert.equal(h.pending().length, 0);
});
