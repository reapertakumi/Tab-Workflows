// Tab Workflows – profiles (background). Loaded by background.js.
//
// The profile in use lives in the normal storage keys, so everything else works as if there were only one.
// The other profiles are parked, each in one "profile:<id>" item. Switching parks one and unpacks the other.
//   profiles       : { list: [{ id, name, color, icon? }], active, syncId }   (missing = one profile, "Personal")
//   windowProfiles : { [windowId]: { p: profileId, urls, gone? } }     windows left open by a parked profile
const PROFILE_EMPTY = {
  workflows: {}, activeWorkflowId: null, openWindows: {}, looseTabs: [], currentSession: null, history: [], trash: [],
  groupCopies: [], canvas: null, collapsed: [], layoutAt: 0, tombstones: {}, wfCopies: {}, lastBackupAt: 0
};
const APPEARANCE_KEYS = ["theme", "accent", "background", "density", "display", "layoutStyle", "paletteStyle", "popupStyle", "boardWidth", "boardZoom"];
const parkedKey = id => "profile:" + id;
const pickKeys = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));

// ---------- windows of parked profiles ----------
async function getWindowProfiles() {
  return (await chrome.storage.local.get("windowProfiles")).windowProfiles || {};
}

// The normal windows of the profile in use. Windows a parked profile left open are never saved, changed or closed.
async function ownWindows(opts = {}) {
  const [wins, marks] = await Promise.all([chrome.windows.getAll({ ...opts, windowTypes: ["normal"] }), getWindowProfiles()]);
  return wins.filter(w => !w.incognito && !marks[w.id]);
}

const windowUrls = w => (w.tabs || []).map(t => t.url || t.pendingUrl || "").filter(u => u && !u.startsWith(MANAGER_URL));

// Keep each mark's links current (they find the window again after a browser restart, when ids change)
// and forget windows that have been closed for a minute.
async function refreshWindowProfiles() {
  const marks = await getWindowProfiles();
  if (!Object.keys(marks).length) return;
  const wins = new Map((await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] })).map(w => [String(w.id), w]));
  const next = {};
  for (const [wid, m] of Object.entries(marks)) {
    const w = wins.get(wid);
    if (w) next[wid] = { p: m.p, urls: windowUrls(w) };
    else if (!m.gone) next[wid] = { ...m, gone: Date.now() };
    else if (Date.now() - m.gone < 60000) next[wid] = m;
  }
  if (scCanon(next) !== scCanon(marks)) await chrome.storage.local.set({ windowProfiles: next });
}

// After a browser restart: find the parked profiles' windows again by their links.
async function reconcileWindowProfiles() {
  const marks = Object.values(await getWindowProfiles());
  if (!marks.length) return;
  const { currentSession = null } = await chrome.storage.local.get("currentSession");
  const score = (a, b) => { const s = new Set(b); return a.filter(u => s.has(u)).length / Math.max(a.length, b.length, 1); };
  const mine = ((currentSession && currentSession.windows) || []).map(w => w.tabs.map(t => t.url));
  const next = {};
  for (const w of await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] })) {
    if (w.incognito) continue;
    const urls = windowUrls(w);
    let best = -1, bestScore = Math.max(0.49, ...mine.map(m => score(urls, m)));
    marks.forEach((m, i) => { const s = score(urls, m.urls || []); if (s > bestScore) { best = i; bestScore = s; } });
    if (best >= 0) { next[w.id] = { p: marks[best].p, urls }; marks.splice(best, 1); }
  }
  await chrome.storage.local.set({ windowProfiles: next });
}

// ---------- sync ----------
// The synced copy belongs to one profile (the one in use when sync was turned on). In any other profile
// sync waits, so two profiles never get merged into each other. Returns the reason, or null when it may run.
async function syncPausedReason() {
  const p = await getProfiles();
  if (p.active === p.syncId) return null;
  const owner = p.list.find(x => x.id === p.syncId);
  return `Sync is for the profile “${owner ? owner.name : "?"}”. It continues when you switch back to it.`;
}
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local" || !ch.settings) return;
  const method = v => (v && v.syncMethod) || "off";
  if (method(ch.settings.oldValue) !== "off" || method(ch.settings.newValue) === "off") return;
  enqueue(async () => {
    const p = await getProfiles();
    if (p.list.length > 1 && p.syncId !== p.active) await chrome.storage.local.set({ profiles: { ...p, syncId: p.active } });
  });
});

// ---------- profile operations ----------
const cleanProfile = ({ name, color, icon }) => ({
  name: String(name || "").trim().slice(0, 40) || "Untitled",
  color: PROFILE_COLORS.includes(color) ? color : PROFILE_COLORS[0],
  ...(/^[a-z]{1,20}$/.test(icon || "") ? { icon } : {})          // none = the first letter of the name
});

// start: "empty" | "tabs" (the open tabs become its first workflow) | "copy" (a copy of the profile in use)
async function createProfile({ name, color, icon, start = "empty" }) {
  const p = await getProfiles();
  if (p.list.length === 1) await makeBackup({ auto: false });     // before the very first extra profile
  clearTimeout(saveTimer);
  await saveNow();
  const id = newId();
  const data = {};
  if (start === "copy") {
    Object.assign(data, await chrome.storage.local.get(["workflows", "looseTabs", "canvas", "collapsed"]));
  } else if (start === "tabs") {
    const snap = await takeSnapshot();
    const windows = snap.windows.filter(w => w.tabs.length);
    if (windows.length) {
      const wid = newId();
      data.workflows = { [wid]: { id: wid, name: "Current", icon: "folder", autosave: settings.newWorkflowAutosave !== false,
                                  createdAt: Date.now(), savedAt: Date.now(), windows } };
      data.activeWorkflowId = wid;
      data.session = windows;
    }
  }
  await chrome.storage.local.set({ [parkedKey(id)]: data,
    profiles: { ...p, list: [...p.list, { id, ...cleanProfile({ name, color, icon }) }] } });
  return id;
}

async function editProfile({ id, name, color, icon }) {
  const p = await getProfiles();
  if (!p.list.some(x => x.id === id)) throw new Error("Profile not found");
  await chrome.storage.local.set({ profiles: { ...p, list: p.list.map(x => x.id === id ? { id, ...cleanProfile({ name, color, icon }) } : x) } });
}

async function deleteProfile({ id }) {
  const p = await getProfiles();
  const gone = p.list.find(x => x.id === id);
  if (!gone) throw new Error("Profile not found");
  if (id === p.active) throw new Error("Switch to another profile first.");
  if (id === p.syncId && settings.syncMethod !== "off") throw new Error("Sync uses this profile. Turn sync off first.");
  await refreshWindowProfiles();
  if (Object.values(await getWindowProfiles()).some(m => m.p === id && !m.gone)) throw new Error("Close its windows first.");
  const key = parkedKey(id);
  const data = (await chrome.storage.local.get(key))[key] || {};
  // Its workflows stay available as a backup.
  if (Object.keys(data.workflows || {}).length || (data.looseTabs || []).length) await addProfileBackup(gone, data);
  await chrome.storage.local.set({ profiles: { ...p, list: p.list.filter(x => x.id !== id), syncId: id === p.syncId ? p.active : p.syncId } });
  await chrome.storage.local.remove(key);
}

// The open tabs are always saved with the profile you leave, whatever its autosave setting.
// mode: "swap" (its tabs replace yours) | "window" (your windows stay open, it opens in its own)
async function switchProfile({ id }) {
  const p = await getProfiles();
  if (!p.list.some(x => x.id === id)) throw new Error("Profile not found");
  if (id === p.active) return;
  clearTimeout(saveTimer);
  await saveNow();
  await refreshWindowProfiles();
  await withSwitching(async () => {
    const s = await getSettings();
    const marks = await getWindowProfiles();
    const mineOpen = Object.keys(marks).filter(w => marks[w].p === id && !marks[w].gone).map(Number);
    const ownWindow = s.profileTabs === "window" || mineOpen.length > 0;
    const session = (await takeOpenSession()).filter(w => w.tabs.length);
    const leaving = await ownWindows({ populate: true });
    if (!ownWindow) await saveGroupCopies(leaving.flatMap(w => w.tabs || [])).catch(() => {});

    await copiesQueue;                                   // backup copies still being written belong to the profile you leave

    // 1) Swap the data in one write. No workflow is active until the tabs are right, so if the browser
    //    stops halfway, no workflow is overwritten with the wrong tabs.
    const key = parkedKey(id);
    const all = await chrome.storage.local.get([...Object.keys(PROFILE_EMPTY), key]);
    const incoming = all[key] || {};
    const update = { ...PROFILE_EMPTY, ...pickKeys(incoming, Object.keys(PROFILE_EMPTY)), activeWorkflowId: null, openWindows: {},
      [parkedKey(p.active)]: { ...pickKeys(all, Object.keys(PROFILE_EMPTY)), session, appearance: pickKeys(s, APPEARANCE_KEYS) },
      profiles: { ...p, active: id } };
    if (s.profileAppearance && incoming.appearance) update.settings = { ...s, ...incoming.appearance };
    const nextMarks = Object.fromEntries(Object.entries(marks).filter(([, m]) => m.p !== id));
    if (ownWindow) for (const w of leaving) nextMarks[w.id] = { p: p.active, urls: windowUrls(w) };
    update.windowProfiles = nextMarks;
    await chrome.storage.local.set(update);

    // 2) The tabs.
    if (mineOpen.length) {
      await chrome.windows.update(mineOpen[0], { focused: true }).catch(() => {});
    } else if (ownWindow) {
      const list = (incoming.session || []).length ? incoming.session : EMPTY_WINDOWS();
      for (let i = 0; i < list.length; i++) {
        await openSavedWindow(list[i], { focused: i === 0 }, s.lazyLoad);
      }
    } else {
      groupCopiesPaused = true;                          // saved above, with the profile they belong to
      const pins = pinSwitchPlan((all.workflows || {})[all.activeWorkflowId], (incoming.workflows || {})[incoming.activeWorkflowId]);
      try { await replaceAllTabs(incoming.session || [], pins.keep); } finally { groupCopiesPaused = false; }
      if (pins.restore) await restoreSharedPins();
    }

    // 3) Now its workflow is active again. Not when it has tabs but none of them were open when you left
    //    (only the Session Manager was): then an empty window would be saved over it.
    await reconcileWindows();
    const active = incoming.activeWorkflowId, wf = (incoming.workflows || {})[active];
    if (wf && (mineOpen.length || (incoming.session || []).length || !tabCount(wf))) await chrome.storage.local.set({ activeWorkflowId: active });
    await chrome.storage.local.remove(key);
  });
}

// Everything open in this profile, also tabs that aren't in a workflow.
async function takeOpenSession() {
  const [wins, map, { workflows, activeWorkflowId }] = await Promise.all([readWindows(), getOpenWindows(), loadState()]);
  return (await snapshotOf(wins, pinsOwnedBy(workflows, map, activeWorkflowId))).windows;
}
