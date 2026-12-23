// Run: node tests/profiles.test.js
// Switching profiles must move all data there and back unchanged, and never mix two profiles.
const fs = require("fs"), vm = require("vm"), path = require("path"), assert = require("assert");
const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const clone = x => JSON.parse(JSON.stringify(x));

const wf = (id, url) => ({ id, name: id, windows: [{ activeIndex: 0, tabs: [{ url }] }] });
const personal = { workflows: { a: wf("a", "https://a/") }, activeWorkflowId: "a", looseTabs: [{ url: "https://loose/" }], history: [{ at: 1 }], trash: [{ id: "t" }], canvas: { pos: { a: { x: 5 } } }, collapsed: ["a"], tombstones: { z: 1 } };
let store = clone(personal), open = [{ activeIndex: 0, tabs: [{ url: "https://a/" }] }], ids = 0;
const local = {
  get: async k => clone(k === null ? store : Object.fromEntries([].concat(k).filter(x => x in store).map(x => [x, store[x]]))),
  set: async o => { Object.assign(store, clone(o)); },
  remove: async k => { for (const x of [].concat(k)) delete store[x]; }
};
const ctx = vm.createContext({
  console, clearTimeout, saveTimer: null, settings: {}, copiesQueue: Promise.resolve(), groupCopiesPaused: false,
  chrome: { storage: { local, onChanged: { addListener() {} } }, windows: { getAll: async () => [{ id: 1, tabs: [] }], update: async () => {} } },
  MANAGER_URL: "x:", newId: () => "p" + ++ids, scCanon: JSON.stringify, enqueue: fn => fn(), withSwitching: fn => fn(), saveNow: async () => {},
  makeBackup: async () => { store.backups = [clone(store.workflows)]; }, saveGroupCopies: async () => {}, reconcileWindows: async () => {}, restoreSharedPins: async () => {},
  pinSwitchPlan: () => ({ keep: false, restore: false }), pinsOwnedBy: () => () => false, getOpenWindows: async () => ({}), readWindows: async () => [],
  loadState: async () => ({ workflows: store.workflows, activeWorkflowId: store.activeWorkflowId }), snapshotOf: async () => ({ windows: clone(open) }),
  takeSnapshot: async () => ({ windows: clone(open) }), replaceAllTabs: async w => { open = clone(w); }, tabCount: w => (w.windows || []).reduce((n, x) => n + x.tabs.length, 0)
});
vm.runInContext(read("settings.js") + "\n" + read("profiles.js") + "\nthis.api = { createProfile, switchProfile };", ctx);

(async () => {
  const work = await ctx.api.createProfile({ name: "Work" });
  assert.deepStrictEqual(store.backups, [personal.workflows], "a backup is made before the first extra profile");
  await ctx.api.switchProfile({ id: work });
  assert.deepStrictEqual([store.workflows, store.looseTabs, store.history, store.trash, open], [{}, [], [], [], []], "the new profile starts empty");
  Object.assign(store, { workflows: { b: wf("b", "https://b/") }, activeWorkflowId: "b" });
  open = [{ activeIndex: 0, tabs: [{ url: "https://b/" }] }];
  await ctx.api.switchProfile({ id: "default" });
  for (const k of Object.keys(personal)) assert.deepStrictEqual(store[k], personal[k], k + " came back unchanged");
  assert.strictEqual(open[0].tabs[0].url, "https://a/");
  assert.deepStrictEqual(Object.keys(store["profile:" + work].workflows), ["b"]);
  console.log("ok");
})().catch(e => { console.error(e); process.exit(1); });
