/**
 * @name StreamName
 * @author mytho
 * @version 1.0.0
 * @description Keeps the streamer's Discord display name visible in the bottom-left corner of each screen share.
 */
module.exports = class StreamName {
    start() {
        this.labels = new Map();
        this.users = BdApi.Webpack.getStore("UserStore");
        this.members = BdApi.Webpack.getStore("GuildMemberStore");
        this.timer = setInterval(() => this.update(), 400);
        this.update();
    }
    identify(video) {
        // Read only the ancestors of this video so grid tiles cannot borrow a sibling's name.
        let fiber = BdApi.ReactUtils?.getInternalInstance?.(video)
            ?? video[Object.keys(video).find(k => k.startsWith("__reactFiber$"))];
        for (let i=0; fiber && i<45; i++,fiber=fiber.return) {
            const props = fiber.memoizedProps;
            if (!props) continue;
            const p = props.participant ?? props.videoParticipant;
            const stream = p?.stream ?? props.stream;
            const key = props.streamKey ?? p?.id;
            const match = typeof key==="string" && key.match(/^(?:stream:)?(?:guild:(\d+):\d+|call:\d+):(\d+)$/);
            const owner = stream?.ownerId ?? match?.[2];
            if (owner) {
                const guild = stream?.guildId ?? match?.[1];
                const user = this.users?.getUser(owner) ?? (p?.user?.id===owner ? p.user : null);
                const nick = guild && this.members?.getMember(guild,owner)?.nick;
                const name = nick || (p?.user?.id===owner && p.userNick) || user?.globalName || user?.username;
                if (name) return name;
            }
            if (p?.user && (p.stream || p.type==="STREAM")) return p.userNick || p.user.globalName || p.user.username;
            if (p?.user) return null;
        }
        return null;
    }
    update() {
        const seen = new Set();
        for (const video of document.querySelectorAll("video")) {
            if (!video.srcObject || !video.clientWidth || !video.clientHeight) continue;
            const name = this.identify(video);
            if (!name) continue;
            let host = video.parentElement;
            while (host && host!==document.body && getComputedStyle(host).position==="static") host=host.parentElement;
            if (!host || host===document.body) continue;
            const r = video.getBoundingClientRect();
            const h = host.getBoundingClientRect();
            if (!r.width || !r.height || !h.width || !h.height) continue;
            seen.add(video);
            let label = this.labels.get(video);
            if (!label) {
                label = document.createElement("span");
                label.className = "stream-name-label";
                label.dir = "auto";
                label.style.cssText = "position:absolute;z-index:5;pointer-events:none;user-select:none;box-sizing:border-box;padding:4px 9px;border-radius:6px;background:rgba(10,11,14,.8);color:white;font:600 14px/19px var(--font-primary,sans-serif);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 2px #000";
                this.labels.set(video,label);
            }
            if (label.parentElement!==host) host.append(label);
            if (label.textContent!==name) label.textContent=name;
            const sx = host.offsetWidth/h.width, sy = host.offsetHeight/h.height;
            label.style.left = Math.round((r.left-h.left)*sx + host.scrollLeft - host.clientLeft + 10)+"px";
            label.style.top = Math.round((r.bottom-h.top)*sy + host.scrollTop - host.clientTop - 37)+"px";
            label.style.maxWidth = Math.max(0,Math.round(r.width*sx)-20)+"px";
        }
        for (const [video,label] of this.labels) {
            if (!seen.has(video)) {
                label.remove();
                this.labels.delete(video);
            }
        }
    }
    stop() {
        clearInterval(this.timer);
        for (const label of this.labels.values()) label.remove();
        this.labels.clear();
    }
};

