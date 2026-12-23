// Run: node tests/whats-new.test.js
// Every version needs its section in whats-new.md, or nothing is shown after the update.
const fs = require("fs"), path = require("path"), assert = require("assert");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const { version } = JSON.parse(read("manifest.json"));
const section = read("whats-new.md").split(/^## /m).find(s => s.split(/\r?\n/)[0].trim() === version);
assert(section, `whats-new.md has no section for ${version}`);
assert(/^### (Added|Changed|Removed|Fixed)\r?$/m.test(section) && /^\* \S/m.test(section), `the section for ${version} is empty`);
console.log("ok");
