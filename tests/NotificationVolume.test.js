const test = require("node:test");
const assert = require("node:assert/strict");
const NotificationVolume = require("../NotificationVolume.plugin.js");

test("stream start preserves the sound receiver, original promise and volume", async t => {
    class Media {
        get volume() { return this.level; }
        set volume(value) { this.level = value; }
        load() {}
    }
    class Sound {
        play() {}
        playWithListener() {}
        ensureAudio() {
            this._audio ??= new Media();
            this._audio.volume = 0.8;
            return this.pending = Promise.resolve(this._audio);
        }
    }
    const undo = [];
    function wrap(target, key, callback) {
        const original = target[key];
        target[key] = function (...args) { return callback(this, args, original); };
        const off = () => { target[key] = original; };
        undo.push(off);
        return off;
    }
    const custom = {playAudio() {
        this.audio = new Media();
        this.audio.volume = 1;
        this.audio.load();
        return this.audio;
    }};
    global.HTMLMediaElement = global.HTMLAudioElement = Media;
    global.BdApi = {
        Data: {load: () => 25},
        Webpack: {getModule: filter => filter(Sound) && Sound},
        Plugins: {isEnabled: () => true, get: () => ({instance: custom})},
        Patcher: {
            // The original method is unbound. Passing a bound mock masks receiver loss.
            instead: (_, obj, key, fn) => wrap(obj, key, fn),
            before: (_, obj, key, fn) => wrap(obj, key, (self, args, orig) => {
                fn(self, args);
                return orig.apply(self, args);
            }),
            after: (_, obj, key, fn) => wrap(obj, key, (self, args, orig) => {
                const result = orig.apply(self, args);
                return fn(self, args, result) ?? result;
            }),
            unpatchAll: () => undo.splice(0).reverse().forEach(off => off())
        }
    };
    const plugin = new NotificationVolume();
    plugin.start();
    t.after(() => plugin.stop());
    const sound = new Sound();
    for (let i = 0; i < 20; i++) {
        const result = sound.ensureAudio();
        assert.equal(result, sound.pending);
        assert.equal((await result).volume, 0.2);
    }
    assert.equal(custom.playAudio().volume, 0.25);
    plugin.stop();
    assert.equal(sound._audio.volume, 0.8);
    assert.equal(custom.audio.volume, 1);
});
