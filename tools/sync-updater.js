// Copies tools/updater.js into every plugin. Run: node tools/sync-updater.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const template = fs.readFileSync(path.join(__dirname, "updater.js"), "utf8").replace(/\r\n/g, "\n").trim();
const block = /\n*\/\/ BEGIN AUTO-UPDATER[\s\S]*?\/\/ END AUTO-UPDATER\s*$/;

function withUpdater(source) {
    const body = source.replace(/\r\n/g, "\n").replace(block, "").trimEnd();
    const name = body.match(/@name\s+(\S+)/)[1];
    return `${body}\n\n${template.replace("__NAME__", name)}\n`;
}

module.exports = {withUpdater};

if (require.main === module) {
    for (const file of fs.readdirSync(root).filter(f => f.endsWith(".plugin.js"))) {
        const full = path.join(root, file);
        fs.writeFileSync(full, withUpdater(fs.readFileSync(full, "utf8")));
        console.log(`Synced ${file}`);
    }
}
