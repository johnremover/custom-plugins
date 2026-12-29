const test = require("node:test");
const assert = require("node:assert/strict");
const StreamLight = require("../StreamLight.plugin.js");

function createDom() {
    const nodes = [];
    const body = {
        children: [],
        append(node) {
            node.parentNode = this;
            this.children.push(node);
            nodes.push(node);
        },
        contains(node) {
            return node === this || this.children.includes(node);
        }
    };
    function element(tag) {
        const attrs = {};
        const el = {
            tagName: tag.toUpperCase(),
            style: {
                cssText: "",
                filter: "",
                setProperty(name, value) { this[name] = value; if (name === "filter") this.filter = value; },
                getPropertyPriority() { return ""; },
                removeProperty(name) { delete this[name]; }
            },
            children: [],
            parentNode: null,
            isConnected: true,
            classList: {toggle() {}},
            append(child) { child.parentNode = this; this.children.push(child); },
            remove() {
                if (!this.parentNode) return;
                this.parentNode.children = this.parentNode.children.filter(child => child !== this);
                this.parentNode = null;
                this.isConnected = false;
            },
            setAttribute(name, value) { attrs[name] = String(value); },
            getAttribute(name) { return attrs[name]; },
            querySelector() { return null; },
            querySelectorAll() { return []; },
            closest() { return null; },
            contains(node) { return node === this; },
            getBoundingClientRect() { return this.rect || {width: 640, height: 360, left: 0, top: 0, right: 640, bottom: 360}; },
            clientWidth: 640,
            clientHeight: 360
        };
        return el;
    }
    const document = {
        body,
        pictureInPictureElement: null,
        fullscreenElement: null,
        createElement: tag => element(tag),
        createElementNS: (_, tag) => {
            const svg = element(tag);
            svg.querySelector = () => ({
                children: [{setAttribute() {}}, {setAttribute() {}}, {setAttribute() {}}]
            });
            return svg;
        },
        querySelectorAll: sel => sel === "video" ? nodes.filter(node => node.tagName === "VIDEO" && node.isConnected) : [],
        addEventListener() {},
        getElementById() { return null; }
    };
    return {document, body, element};
}

function setup(saved = {}, stores = {}) {
    const store = {...saved};
    const dom = createDom();
    global.document = dom.document;
    global.getComputedStyle = () => ({filter: "none"});
    global.BdApi = {ReactUtils: {getInternalInstance: el => el.__reactFiber$test ?? null}};
    const plugin = new StreamLight();
    plugin.api = {Data: {load: key => store[key], save: (key, value) => { store[key] = value; }}};
    plugin.defaults = {gamma: 1.8};
    plugin.levels = {...plugin.defaults};
    plugin.people = plugin.readPeople(store.people);
    plugin.session = new Map();
    plugin.streams = stores.ApplicationStreamingStore;
    plugin.videoStreams = stores.VideoStreamStore;
    plugin.active = new Map();
    plugin.root = {hidden: true};
    plugin.refresh = () => {};
    return {plugin, store, dom};
}

let serial = 0;
// Mirrors Discord desktop: the video has no React fiber and its container does.
function discordVideo(dom, props, outer) {
    const container = dom.element("div");
    container.__reactFiber$test = {memoizedProps: props, return: outer ? {memoizedProps: outer, return: null} : null};
    const video = dom.element("video");
    video.srcObject = {id: "media-" + ++serial};
    video.parentElement = container;
    dom.body.append(video);
    return video;
}
function stream(owner, streamId = "s" + owner) {
    const key = "guild:1:2:" + owner;
    return [{streamId, userId: owner, streamKey: key, videoSpinnerContext: "remote_stream"},
        {participant: {type: 0, id: key, user: {id: owner}, stream: {ownerId: owner}}}];
}
function set(plugin, video, gamma, enabled = true) {
    plugin.video = video;
    plugin.current = plugin.key(video);
    plugin.levels = {gamma};
    plugin.enable(enabled);
    plugin.save();
}
const lit = (plugin, video) => plugin.active.get(video)?.levels.gamma ?? null;

test("lighting follows the streamer onto the video Discord creates after a click", () => {
    const {plugin, store, dom} = setup();
    const grid = discordVideo(dom, ...stream("111"));
    set(plugin, grid, 2.2);
    assert.deepEqual(store.people["111"], {gamma: 2.2, enabled: true});
    grid.remove();
    const focused = discordVideo(dom, ...stream("111"));
    plugin.tick();
    assert.equal(lit(plugin, focused), 2.2);
    assert.match(focused.style.filter, /stream-light-/);
});

test("each streamer keeps separate settings and off stays off", () => {
    const {plugin, dom} = setup();
    const alice = discordVideo(dom, ...stream("111"));
    const bob = discordVideo(dom, ...stream("222"));
    set(plugin, alice, 2.4);
    set(plugin, bob, 1.3);
    set(plugin, alice, 2.4, false);
    alice.remove(); bob.remove();
    const alice2 = discordVideo(dom, ...stream("111"));
    const bob2 = discordVideo(dom, ...stream("222"));
    plugin.tick();
    assert.equal(lit(plugin, alice2), null);
    assert.equal(lit(plugin, bob2), 1.3);
    assert.equal(plugin.pref("111").gamma, 2.4);
});

test("saved lighting returns after a resize or a cleared filter", () => {
    const {plugin, dom} = setup({people: {"111": {gamma: 1.9, enabled: true}}});
    const video = discordVideo(dom, ...stream("111"));
    plugin.tick();
    video.style.filter = "";
    plugin.tick();
    assert.match(video.style.filter, /stream-light-/);
    video.rect = {width: 40, height: 24};
    plugin.tick();
    assert.equal(lit(plugin, video), null);
    delete video.rect;
    plugin.tick();
    assert.equal(lit(plugin, video), 1.9);
});

test("cameras and unidentified videos do not inherit a streamer's lighting", () => {
    const {plugin, dom} = setup({people: {"111": {gamma: 2, enabled: true}}});
    const camera = discordVideo(dom, {streamId: "cam", userId: "111", videoSpinnerContext: "remote_video"},
        {participant: {type: 2, id: "111", user: {id: "111"}}});
    const unknown = discordVideo(dom, {streamId: "other"});
    plugin.tick();
    assert.equal(lit(plugin, camera), null);
    assert.equal(lit(plugin, unknown), null);
});

test("a bare stream id is matched through Discord's stores", () => {
    const {plugin, dom} = setup({people: {"111": {gamma: 2, enabled: true}}}, {
        ApplicationStreamingStore: {getAllActiveStreams: () => [{ownerId: "111", guildId: "1"}]},
        VideoStreamStore: {getStreamId: (id, guild, ctx) => ctx === "stream" ? "abc" : null}
    });
    const video = discordVideo(dom, {streamId: "abc"});
    plugin.tick();
    assert.equal(lit(plugin, video), 2);
});

test("unidentified videos keep lighting for the session", () => {
    const {plugin, dom} = setup();
    const first = discordVideo(dom, {streamId: "abc"});
    set(plugin, first, 1.6);
    first.remove();
    const second = discordVideo(dom, {streamId: "abc"});
    plugin.tick();
    assert.equal(lit(plugin, second), 1.6);
});
