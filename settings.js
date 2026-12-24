// Shared settings (used by background, popup and manager). No DOM access here.
var DEFAULT_SETTINGS = {
  // appearance
  theme: "system",          // "system" | "light" | "dark"
  accent: "mono",           // "mono" | "blue" | "violet" | "green" | "orange" | "rose"
  background: "dots",       // manager background: "plain" | "dots" | "grid" | "graph" | "lines" | …
  density: "comfortable",   // "comfortable" | "compact"
  display: "board",         // manager layout: "board" | "list" | "canvas"
  layoutStyle: "folders",   // how a workflow looks: "classic" | "folders" | "sites"
  paletteStyle: "classic",  // the command palette: "classic" | "preview" (what you selected on the right) | "side" (at the right edge)
  popupStyle: "list",       // the toolbar popup: "list" | "tiles" | "rail" (icons on the left, tabs on the right) | "search" | "old" (cards, as before 1.0.9)
  popupWidth: 370,          // px
  popupOpenFirst: true,     // the workflow you're in on top
  popupShowTabs: false,     // show the tabs of the workflow you're in right away
  popupRemember: true,      // workflows with their tabs shown still show them the next time
  popupButtons: "auto",     // New, Save current and the divider: "auto" (top in "old", bottom in the others) | "top" | "bottom"
  popupSites: true,         // website addresses next to the tabs, and site icons on the tiles
  popupDivider: true,       // the divider button
  boardWidth: 320,          // column width in Board layout (px)
  boardZoom: 1,             // Ctrl + scroll zoom for Board / List layouts
  reduceMotion: false,      // turn off animations and sliding highlights (the system setting is always respected too)
  // backups
  backupMode: "local",      // "off" | "local" (keep last backups inside Tab Workflows) | "file" (also save to Downloads)
  backupInterval: 24,       // hours between automatic backups
  backupKeep: 10,           // how many backups are kept (in this browser, and on the sync storage)
  backupToSync: true,       // also save backups (encrypted) next to the sync file: folder / gist / server / webdav
  syncMethod: "off",        // "off" | "chrome" (Chrome profile) | "folder" | "gist" | "server" | "webdav"
  syncInterval: 5,          // minutes between automatic syncs (gist / server / webdav)
  syncDelay: 0.5,           // minutes to wait after a change before syncing it
  syncApplyOnStartup: true, // on browser start, apply changes other browsers made to the tabs open here
  syncLayout: true,         // also sync collapsed workflows, canvas positions / sizes and column width
  syncSettings: false,      // also sync these settings between browsers (encrypted, like workflows)
  // dividers
  dividerSleep: true,       // put divider tabs to sleep (discard) whenever they're not the tab you're on
  dividerTabWidth: "auto",  // "auto" (guess from the window) or your tab width in px – set from a divider tab
  // Session Manager shortcuts (only work on that page)
  hotkeys: { palette: "Ctrl+K", undo: "Ctrl+Z", search: "/" },
  // saving
  autosaveEnabled: true,    // master switch for all autosaving
  autosaveDelay: 400,       // ms to wait after the last tab change
  newWorkflowAutosave: true,
  skipNewTabs: false,       // don't store empty New Tab pages
  skipDuplicateTabs: false, // don't store the same link twice in one window
  // deleting & history
  confirmDelete: true,      // ask before deleting a workflow or removing tabs (both can be undone either way)
  trashDays: 30,            // days deleted items stay in the trash (0 = until the trash is full)
  historyMax: 25,           // how many recent changes can be undone
  // switching
  switchMode: "replace",    // "replace" = swap tabs in the current window | "windows" = each workflow in its own window
  lazyLoad: true,          // only the visible tab loads; others load when clicked
  confirmSwitch: true,
  keepManagerOpen: true,
  // profiles
  profilesEnabled: false,   // the profile switcher in the top bar; off: the profile in use simply stays in use
  profileTabs: "swap",      // switching profile: "swap" the open tabs | "window" (the other profile gets its own window)
  profileAppearance: true,  // each profile keeps its own theme, colours and layout
  // pinned tabs
  keepPinnedTabs: false,    // pinned tabs belong to no workflow: they stay open when you switch
  pinnedScope: "window",    // with keepPinnedTabs: "window" (stay in their window) | "workflow" (copied into each
                            // workflow you open in a new window) | "every" (copied into every new browser window, also
                            // ones you open yourself) | "sync" (every window, and the same pinned tabs on all your browsers)
  pinnedOnOpen: "ask",      // a workflow that still has pinned tabs saved in it: "ask" | "pin" | "unpin" | "remove"
  pinnedNoCopy: []          // links of pinned tabs that are never copied into other workflows / windows / browsers
};

// A workflow whose saved tabs include pinned ones (only matters while "Keep pinned tabs open" is on).
// A workflow that leaves out pinned tabs (wf.noPins) keeps its own pinned tabs, so it never counts.
var pinnedTabsIn = wf => wf && wf.noPins ? [] : ((wf && wf.windows) || []).flatMap(w => (w.tabs || []).filter(t => t.pinned));

async function getSettings() {
  const { settings = {} } = await chrome.storage.local.get("settings");
  const out = { ...DEFAULT_SETTINGS, ...settings };
  if (!settings.syncMethod && settings.syncEnabled) out.syncMethod = "chrome";   // older "Sync with Chrome" switch
  return out;
}

// Colour labels for workflows ("" = none). The colours themselves are in theme.css.
var WF_COLORS = ["", "wine", "red", "coral", "orange", "yellow", "lime", "green", "mint", "teal", "cyan", "sky", "blue", "lavender", "purple", "pink", "brown", "slate", "grey"];

// Profiles (see profiles.js). Until a second one is made, nothing is stored and there's just "Personal".
var PROFILE_COLORS = ["blue", "green", "orange", "purple", "red", "yellow", "grey"];
async function getProfiles() {
  const { profiles } = await chrome.storage.local.get("profiles");
  return profiles || { list: [{ id: "default", name: "Personal", color: "blue" }], active: "default", syncId: "default" };
}

// A tab the page showed at win:idx with this link, looked up in the windows as they are now (tabs may have moved,
// closed or opened since). The nearest one with the same link wins. `used`: places already taken by other tabs.
var findTab = (windows, win, idx, url, used = new Set()) => {
  let best = null, dist = Infinity;
  (windows || []).forEach((w, wi) => w.tabs.forEach((t, ti) => {
    const d = Math.abs(wi - win) * 1e5 + Math.abs(ti - idx);
    if (t.url === url && d < dist && !used.has(`${wi}:${ti}`)) { dist = d; best = { win: wi, idx: ti }; }
  }));
  if (best) used.add(`${best.win}:${best.idx}`);
  return best;
};

// Workflows that are open in a browser window right now.
function openWorkflowIds({ activeWorkflowId = null, openWindows = {} }) {
  const ids = new Set(Object.values(openWindows || {}));
  if (activeWorkflowId) ids.add(activeWorkflowId);
  return ids;
}

// What to tell the user before switching from what's open now to `target`.
// risky = something would be lost, so always confirm (even when "Ask before switching" is off).
function switchNotice({ workflows = {}, activeWorkflowId = null }, s, target) {
  if (s.switchMode === "windows") {
    return { risky: false, text: `“${target.name}” will be opened in a new window. Your current workflow stays open.` };
  }
  const active = workflows[activeWorkflowId];
  if (active && active.autosave !== false && s.autosaveEnabled) {
    return { risky: false, text: `Your current workflow will be closed and “${target.name}” will be opened.` };
  }
  if (active) {
    return { risky: true, saveId: active.id,
      text: `Your current workflow will be closed and “${target.name}” will be opened. Autosave is ${s.autosaveEnabled ? "off" : "paused"} for “${active.name}”, so changes since its last save would be lost.` };
  }
  return { risky: true, saveAsNew: true,
    text: `Your current tabs aren’t in a workflow. They’ll be closed and “${target.name}” will be opened.` };
}

// Settings that stay in each browser even with "Sync settings" on: how this browser syncs,
// and sizes that depend on the screen.
var LOCAL_ONLY_SETTINGS = ["syncMethod", "syncSettings", "syncLayout", "boardZoom", "boardWidth", "dividerTabWidth", "profilesEnabled"];

// Serialized so quick successive changes (e.g. theme then accent) never overwrite each other.
// `settingsAt` = when a synced setting last changed (newest wins between browsers).
var settingsWriteQueue = Promise.resolve();
function setSetting(key, value) {
  const run = settingsWriteQueue.then(async () => {
    const s = await getSettings();
    const changed = s[key] !== value;
    s[key] = value;
    const update = { settings: s };
    if (changed && !LOCAL_ONLY_SETTINGS.includes(key)) update.settingsAt = Date.now();
    await chrome.storage.local.set(update);
    return s;
  });
  settingsWriteQueue = run.catch(() => {});
  return run;
}

// Order of workflows everywhere (popup, Session Manager, palette, right-click menu): the place set with
// "Reorder" in the popup, otherwise creation time. A new workflow (no place yet) goes to the end.
function workflowOrder(a, b) {
  const k = w => (typeof w.order === "number" ? w.order : (w.createdAt || 0));
  return k(a) - k(b) || (a.createdAt || 0) - (b.createdAt || 0);
}
