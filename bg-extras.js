// Tab Workflows – background extras: undo history, trash, Chrome tab groups,
// daily backups and Chrome-profile sync. Loaded by background.js (importScripts) before its own code;
// everything here runs later, from events, so it can use background.js functions freely.

// ======================= Chrome tab groups =======================
const HAS_GROUPS = !!(chrome.tabGroups && chrome.tabs.group);

// { realGroupId -> { title, color, collapsed } } for the groups used by these windows.
async function groupInfo(wins) {
  const info = new Map();
  if (!HAS_GROUPS) return info;
  const ids = new Set();
  wins.forEach(w => w.tabs.forEach(t => { if (typeof t.groupId === "number" && t.groupId >= 0) ids.add(t.groupId); }));
  await Promise.all([...ids].map(async id => {
    try {
      const g = await chrome.tabGroups.get(id);
      info.set(id, { title: g.title || "", color: g.color || "grey", collapsed: !!g.collapsed });
    } catch (_) {}
  }));
  return info;
}

// Re-create a saved window's groups on freshly opened tabs (same order as sw.tabs).
async function applyGroups(tabs, sw, activeTab) {
  if (!HAS_GROUPS || !sw.groups) return;
  const byKey = new Map();
  sw.tabs.forEach((t, i) => {
    if (!t.group || !sw.groups[t.group] || !tabs[i] || t.pinned) return;
    if (!byKey.has(t.group)) byKey.set(t.group, []);
    byKey.get(t.group).push(tabs[i]);
  });
  for (const [key, list] of byKey) {
    try {
      const gid = await chrome.tabs.group({ tabIds: list.map(t => t.id), createProperties: { windowId: list[0].windowId } });
      const g = sw.groups[key];
      const holdsActive = activeTab && list.some(t => t.id === activeTab.id);
      await chrome.tabGroups.update(gid, { title: g.title || "", color: g.color || "grey", collapsed: !!g.collapsed && !holdsActive });
    } catch (_) {}
  }
}

// Put tabs (given in the saved window's order) back into their groups, with name/colour/collapsed.
async function regroup(placed, sw, windowId) {
  if (!HAS_GROUPS || !sw.groups) return;
  const byKey = new Map();
  sw.tabs.forEach((t, i) => {
    if (!t.group || !sw.groups[t.group] || !placed[i] || t.pinned) return;
    if (!byKey.has(t.group)) byKey.set(t.group, []);
    byKey.get(t.group).push(placed[i]);
  });
  for (const [key, list] of byKey) {
    const g = sw.groups[key];
    const together = list.every(t => typeof t.groupId === "number" && t.groupId >= 0 && t.groupId === list[0].groupId);
    try {
      const gid = together ? list[0].groupId
        : await chrome.tabs.group({ tabIds: list.map(t => t.id), createProperties: { windowId } });
      await chrome.tabGroups.update(gid, { title: g.title || "", color: g.color || "grey",
                                          collapsed: !!g.collapsed && !list.some(t => t.active) });
    } catch (_) {}
  }
}

// Closing a whole tab group in Chrome becomes an undoable History entry ("Close group …").
// The workflow's last save still has the group at this moment, so that's what Undo goes back to.
async function onGroupRemoved(group) {
  if (switching) return;
  const key = "g" + group.id;
  const { workflows = {} } = await chrome.storage.local.get("workflows");
  let found = null;
  for (const wf of Object.values(workflows)) {
    if (wf.autosave === false || !settings.autosaveEnabled) continue;      // its saved tabs don't change, so there's nothing to undo
    for (const w of wf.windows || []) {
      if (w.groups && w.groups[key]) { found = { wf, g: w.groups[key], tabs: w.tabs.filter(t => t.group === key) }; break; }
    }
    if (found) break;
  }
  if (!found || !found.tabs.length) return;
  const before = JSON.parse(JSON.stringify(found.wf));
  // Was the group closed, or were its tabs just ungrouped / was the whole window closed?
  await new Promise(r => setTimeout(r, 350));
  if (switching) return;
  const win = await chrome.windows.get(group.windowId, { populate: true }).catch(() => null);
  if (!win) return;                                                  // window closed: not a group close
  const open = new Set((win.tabs || []).map(t => t.url || t.pendingUrl));
  if (found.tabs.filter(t => open.has(t.url)).length >= Math.ceil(found.tabs.length / 2)) return;  // only ungrouped
  const label = `Close group “${found.g.title || "Unnamed group"}” (${found.tabs.length} tab${found.tabs.length === 1 ? "" : "s"}) in “${found.wf.name}”`;
  await enqueue(async () => {
    const after = { ...before, windows: before.windows.map(w => ({ ...w, tabs: w.tabs.filter(t => t.group !== key) })).filter(w => w.tabs.length) };
    await addHistory({ at: Date.now(), label, tabs: histTabs(found.tabs), before: { [before.id]: before }, after: { [before.id]: after } });
  });
}

if (HAS_GROUPS) {
  const onGroupChange = () => scheduleSave();
  chrome.tabGroups.onCreated.addListener(onGroupChange);
  chrome.tabGroups.onUpdated.addListener(onGroupChange);
  chrome.tabGroups.onRemoved.addListener(g => { onGroupChange(); onGroupRemoved(g); });
}

// ======================= Undo history =======================
const HISTORY_MAX = 25;   // default; Settings → Data → "Undo steps" changes it
async function historyMax() {
  const n = Number((await getSettings()).historyMax);
  return n > 0 ? n : HISTORY_MAX;
}

// Things the Session Manager and the popup can undo, with a readable label.
const UNDOABLE = new Set([
  "deleteWorkflow", "removeTab", "removeTabs", "moveTab", "moveTabs", "setTabPinned", "clearWorkflow", "dedupeWorkflow",
  "sortWorkflow", "editTab", "editWorkflow", "addTab", "createEmptyWorkflow", "importWorkflows",
  "clearAllData", "restoreFromTrash", "restoreBackup", "restoreRemoteBackup", "several", "addDivider", "editDivider", "removeLabel", "restoreWorkflowCopy"
]);

// What a History entry says: { label, tabs } – `tabs` (title + link) can be shown under the entry.
const HISTORY_TABS_MAX = 60;
const histHost = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (_) { return url || ""; } };
const tabTitle = t => (t && (t.name || t.title || histHost(t.url))) || "a tab";
const histTabs = tabs => (tabs || []).filter(Boolean).slice(0, HISTORY_TABS_MAX).map(t => ({ t: tabTitle(t), u: t.url || "" }));
const tabsOf = wf => ((wf && wf.windows) || []).flatMap(w => w.tabs || []);
const tabAt = (wf, win, idx) => wf && wf.windows && wf.windows[win] && wf.windows[win].tabs[idx];

async function undoLabel(type, p) {
  const { workflows } = await loadState();
  const n = id => (workflows[id] ? `“${workflows[id].name}”` : "a workflow");
  const k = (x, w) => `${x} ${w}${x === 1 ? "" : "s"}`;
  const q = t => `“${tabTitle(t)}”`;
  const entry = (label, tabs) => (tabs && tabs.length ? { label, tabs: histTabs(tabs) } : label);
  switch (type) {
    case "deleteWorkflow": { const t = tabsOf(workflows[p.id]); return entry(`Deleted ${n(p.id)} (${k(t.length, "tab")})`, t); }
    case "removeTab": { const t = tabAt(workflows[p.id], p.win, p.idx); return entry(`Removed ${q(t)} from ${n(p.id)}`, [t]); }
    case "removeTabs": {
      const t = (p.items || []).map(it => tabAt(workflows[p.id], it.win, it.idx));
      return entry(`Removed ${k(t.length, "tab")} from ${n(p.id)}`, t);
    }
    case "moveTab": {
      const t = tabAt(workflows[p.from.id], p.from.win, p.from.idx);
      if (p.copy) return entry(`Copied ${q(t)} from ${n(p.from.id)} to ${n(p.to.id)}`, [t]);
      return entry(p.from.id === p.to.id ? `Moved ${q(t)} within ${n(p.from.id)}` : `Moved ${q(t)} from ${n(p.from.id)} to ${n(p.to.id)}`, [t]);
    }
    case "moveTabs": {
      const t = (p.items || []).map(it => tabAt(workflows[p.fromId], it.win, it.idx));
      const what = t.length === 1 ? q(t[0]) : k(t.length, "tab");
      if (p.fromId === p.toId) return entry(`Moved ${what} within ${n(p.fromId)}`, t);
      return entry(`${p.copy ? "Copied" : "Moved"} ${what} from ${n(p.fromId)} to ${n(p.toId)}`, t);
    }
    case "several": {
      const t = p.list.flatMap(x => (x.items || []).map(it => {
        const ws = workflows[x.id || x.fromId] && workflows[x.id || x.fromId].windows, at = ws && findTab(ws, it.win, it.idx, it.was);
        return at && ws[at.win].tabs[at.idx];
      })).filter(Boolean);
      const to = (p.list[0] || {}).toId;
      return entry(p.type === "removeTabs" ? `Removed ${k(t.length, "tab")} from ${k(p.list.length, "workflow")}`
        : `${p.list[0] && p.list[0].copy ? "Copied" : "Moved"} ${k(t.length, "tab")} to ${n(to)}`, t);
    }
    case "clearWorkflow": { const t = tabsOf(workflows[p.id]); return entry(`Removed all ${k(t.length, "tab")} from ${n(p.id)}`, t); }
    case "dedupeWorkflow": {
      const seen = new Set(), dup = [];
      for (const t of tabsOf(workflows[p.id])) { const key = dupKey(t.url || ""); if (key && seen.has(key)) dup.push(t); else seen.add(key); }
      return entry(dup.length ? `Removed ${k(dup.length, "duplicate")} from ${n(p.id)}` : `Removed duplicates in ${n(p.id)}`, dup);
    }
    case "sortWorkflow": return `Sorted ${n(p.id)} by ${p.by === "site" ? "site" : "title"}`;
    case "editTab": {
      const t = tabAt(workflows[p.id], p.win, p.idx);
      const after = { ...(t || {}), name: p.name, url: p.url || (t && t.url) };
      if (t && p.url && p.url !== t.url) return entry(`Changed the link of ${q(t)} in ${n(p.id)}`, [t, after]);
      if (t && p.name !== undefined && (p.name || "") !== (t.name || "")) return entry(`Renamed ${q(t)} to “${p.name || t.title || histHost(t.url)}” in ${n(p.id)}`, [after]);
      return entry(`Edited ${q(t)} in ${n(p.id)}`, [t]);
    }
    case "setTabPinned": { const t = tabAt(workflows[p.id], p.win, p.idx); return entry(`${p.pinned ? "Pinned" : "Unpinned"} ${q(t)} in ${n(p.id)}`, [t]); }
    case "editWorkflow": {
      const wf = workflows[p.id];
      if (wf && p.name && p.name !== wf.name) return `Renamed ${n(p.id)} to “${p.name}”`;
      if (p.hidden !== undefined) return `${p.hidden ? "Hid" : "Showed"} ${n(p.id)}`;
      if (p.icon && wf && p.icon !== wf.icon) return `Changed the icon of ${n(p.id)}`;
      if (p.color !== undefined && wf && p.color !== (wf.color || "")) return `Changed the colour of ${n(p.id)}`;
      if (p.tags !== undefined) return `Changed the tags of ${n(p.id)}`;
      if (p.note !== undefined) return `Edited the note of ${n(p.id)}`;
      return `Edited ${n(p.id)}`;
    }
    case "addTab": { const t = { url: p.url, name: p.name, title: p.title }; return entry(`Added ${q(t)} to ${n(p.id)}`, [t]); }
    case "createEmptyWorkflow": return `Created “${p.name || "Untitled"}”`;
    case "importWorkflows": {
      const wfs = (p.workflows || []).filter(w => w && typeof w === "object");
      return entry(`Imported ${k(wfs.length, "workflow")}`, wfs.map(w => ({ name: `${w.name || "Untitled"} (${k(tabsOf(w).length, "tab")})`, url: "" })));
    }
    case "clearAllData": return entry(`Deleted everything (${k(Object.keys(workflows).filter(id => id !== LOOSE).length, "workflow")})`,
      Object.values(workflows).filter(w => w.id !== LOOSE).map(w => ({ name: `${w.name} (${k(tabsOf(w).length, "tab")})`, url: "" })));
    case "restoreFromTrash": {
      const { trash = [] } = await chrome.storage.local.get("trash");
      const e = trash.find(x => x.id === p.id);
      if (!e) return "Restored from the trash";
      if (e.kind === "workflow") return entry(`Restored “${e.workflow.name}” from the trash`, tabsOf(e.workflow));
      return entry(`Restored ${e.tabs.length === 1 ? q(e.tabs[0]) : k(e.tabs.length, "tab")} to “${e.fromName || "a workflow"}” from the trash`, e.tabs);
    }
    case "restoreBackup": {
      const { backups = [] } = await chrome.storage.local.get("backups");
      const b = backups.find(x => x.id === p.id);
      return b ? `Restored the backup from ${new Date(b.at).toLocaleString()}` : "Restored a backup";
    }
    case "restoreRemoteBackup": {
      if (p.file) return `Restored a backup from the file “${p.file}”`;
      const at = backupFileTime(p.name);
      return at ? `Restored the synced backup from ${new Date(at).toLocaleString()}` : "Restored a synced backup";
    }
    case "addDivider": return `Added the divider “${p.text || "—"}” to ${n(p.id)}`;
    case "editDivider": return `Edited a divider in ${n(p.id)}` + (p.text ? ` (now “${p.text}”)` : "");
    case "removeLabel": return `Removed a divider from ${n(p.id)}`;
    case "restoreWorkflowCopy": return `Went back to an earlier version of ${n(p.id)}`;
    default: return "Change";
  }
}

// history: [{ at, label, tabs?, before, after, active?, windows?, pin? }], newest first.
// before / after: { [workflowId]: workflow } – only the workflows this change touched, so undoing it leaves all the
// others alone. Missing in `before`: the change made it. Missing in `after`: the change deleted it.
// (Entries from version 1.0.8 and older have every workflow as it was, in `workflows` and `looseTabs`.)
let changeAt = 0;     // the History entry of the change being made now, so what it deletes can be found in the trash
let lastChange = 0;   // … and of the last change that made one (see the messages in background.js)
let pinnedNow = null; // { id, url }: the change being made turned this tab of workflow `id` into a shared pinned tab
async function addHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  history.unshift(entry);
  await chrome.storage.local.set({ history: history.slice(0, await historyMax()) });
}
const sameWorkflow = (a, b) => scCanon({ ...a, savedAt: 0 }) === scCanon({ ...b, savedAt: 0 });

// Make a change and write down what it changed. `entry`: the label, or { label, tabs } from undoLabel.
async function withHistory(entry, change) {
  const { label, tabs = null } = typeof entry === "string" ? { label: entry } : entry;
  const [{ workflows: old, activeWorkflowId: oldActive }, oldMap] = await Promise.all([loadState(), getOpenWindows()]);
  const at = changeAt = Math.max(Date.now(), lastChange + 1);
  pinnedNow = null;
  try { return await change(); }
  finally {
    changeAt = 0;
    const { workflows: now, activeWorkflowId } = await loadState();
    const before = {}, after = {};
    for (const id of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (old[id] && now[id] && sameWorkflow(old[id], now[id])) continue;
      if (old[id]) before[id] = old[id];
      if (now[id]) after[id] = now[id];
    }
    if (Object.keys(before).length || Object.keys(after).length) {        // nothing changed: nothing to undo
      const deleted = id => before[id] && !after[id];
      const windows = Object.fromEntries(Object.entries(oldMap).filter(([, id]) => deleted(id)));
      lastChange = at;
      await addHistory({ at, label, ...(tabs && tabs.length ? { tabs } : {}), before, after,
        ...(pinnedNow ? { pin: pinnedNow } : {}),
        ...(oldActive && !activeWorkflowId && deleted(oldActive) ? { active: oldActive } : {}),
        ...(Object.keys(windows).length ? { windows } : {}) });
    }
  }
}

// An entry from an older version: work out which workflows it was about.
function upgradeEntry(history, i, now) {
  const h = history[i];
  if (h.before) return h;
  const asState = e => ({ ...e.workflows, [LOOSE]: { id: LOOSE, name: "Unsorted tabs", autosave: false, windows: [{ tabs: e.looseTabs || [], activeIndex: 0 }] } });
  const newer = history.slice(0, i).reverse().find(x => x.workflows);
  const a = asState(h), b = newer ? asState(newer) : now;
  let ids = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(id => !(a[id] && b[id] && sameWorkflow(a[id], b[id])));
  const named = ids.filter(id => h.label.includes(`“${(a[id] || b[id]).name}”`));
  if (named.length) ids = named;
  const pick = x => Object.fromEntries(ids.filter(id => x[id]).map(id => [id, x[id]]));
  return { at: h.at, label: h.label, before: pick(a), after: pick(b) };
}

// Take one change (before → after) back out of a workflow as it is now, keeping what happened to it since.
function revertWorkflow(now, before, after) {
  if (!now) return JSON.parse(JSON.stringify(before));       // deleted: it comes back as it was
  if (!after) return now;                                    // deleted, but it's back already
  const out = { ...now };
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (k === "windows" || k === "savedAt" || scCanon(before[k]) === scCanon(after[k])) continue;
    if (before[k] === undefined) delete out[k]; else out[k] = before[k];
  }
  const shape = tabShape(after.windows);
  if (tabShape(before.windows) !== shape)
    out.windows = JSON.parse(JSON.stringify(tabShape(now.windows) === shape ? before.windows : revertTabs(now.windows, before.windows, after.windows)));
  return out;
}

function revertTabs(nowWindows, before, after) {
  const now = JSON.parse(JSON.stringify(nowWindows || []));
  const flat = ws => (ws || []).flatMap((w, wi) => w.tabs.map((t, ti) => ({ t, wi, ti, w })));
  const b = flat(before), a = flat(after);
  const minus = (x, y) => { const rest = y.map(e => e.t.url); return x.filter(e => { const i = rest.indexOf(e.t.url); if (i < 0) return true; rest.splice(i, 1); return false; }); };
  const added = minus(a, b), removed = minus(b, a);
  for (const e of added.reverse()) {                          // tabs the change added go
    const at = findTab(now, e.wi, e.ti, e.t.url);
    if (at) now[at.win].tabs.splice(at.idx, 1);
  }
  for (const { t, wi, ti, w } of removed) {                   // tabs it removed come back, behind the tab they were next to
    if (!now.length) now.push({ tabs: [], activeIndex: 0 });
    let at = null;
    for (let i = ti - 1; i >= 0 && !at; i--) at = findTab(now, wi, i, w.tabs[i].url);
    const win = at ? at.win : Math.min(wi, now.length - 1), dst = now[win], tab = { ...t };
    const g = t.group && w.groups && w.groups[t.group];
    delete tab.group;
    if (g) {
      dst.groups = dst.groups || {};
      const same = Object.keys(dst.groups).find(k => dst.groups[k].title === g.title && dst.groups[k].color === g.color);
      tab.group = same || "u" + t.group;
      if (!same) dst.groups[tab.group] = g;
    }
    const pins = dst.tabs.filter(x => x.pinned).length, want = at ? at.idx + 1 : Math.min(ti, dst.tabs.length);
    dst.tabs.splice(t.pinned ? Math.min(want, pins) : Math.max(want, pins), 0, tab);
  }
  for (const e of b) {                                        // renamed, pinned or labelled tabs
    const was = a.find(x => x.t.url === e.t.url), at = was && findTab(now, e.wi, e.ti, e.t.url);
    if (!at) continue;
    for (const k of ["name", "pinned", "section"]) if (scCanon(e.t[k]) !== scCanon(was.t[k])) {
      const t = now[at.win].tabs[at.idx];
      if (e.t[k] === undefined) delete t[k]; else t[k] = e.t[k];
    }
  }
  if (!added.length && !removed.length) {                     // only the order changed
    const place = new Map(b.map((e, i) => [e.t.url, i]));
    for (const w of now) {
      let last = -1;
      w.tabs = w.tabs.map(t => [t, (last = place.has(t.url) ? place.get(t.url) : last + 1e-3)]).sort((x, y) => x[1] - y[1]).map(x => x[0]);
    }
  }
  for (const w of now) w.tabs.sort((x, y) => !!y.pinned - !!x.pinned);
  const out = now.filter(w => w.tabs.length);
  out.forEach(fixActive);
  return out;
}

// Replace every workflow (backups, "Replace" from sync); open (live) workflows get their real tabs fixed up too.
async function restoreState(workflows, looseTabs) {
  const { workflows: old = {}, tombstones = {}, activeWorkflowId = null } = await chrome.storage.local.get(["workflows", "tombstones", "activeWorkflowId"]);
  const now = Date.now();
  // What changes here is the newest version, so the next sync doesn't bring the old one back.
  for (const id of Object.keys(workflows)) {
    delete tombstones[id];
    if (!old[id] || !sameWorkflow(old[id], workflows[id])) workflows[id] = { ...workflows[id], savedAt: now };
  }
  const map = await getOpenWindows();
  for (const id of Object.keys(old)) if (!workflows[id]) {
    tombstones[id] = now;
    for (const k of Object.keys(map)) if (map[k] === id) map[k] = NO_WF;
  }
  const live = [];
  for (const id of Object.keys(workflows)) if (await liveLayoutFor(id)) live.push(id);
  await chrome.storage.local.set({ workflows, looseTabs: looseTabs || [], tombstones, openWindows: map,
    ...(activeWorkflowId && !workflows[activeWorkflowId] ? { activeWorkflowId: null } : {}) });
  for (const id of live) await syncLiveTo(id, workflows[id].windows || []);
}

// Make an open workflow's real tabs match `savedWindows`: reopen missing ones, close extra ones, fix the order.
async function syncLiveTo(id, savedWindows) {
  const layout = await liveLayoutFor(id);
  if (!layout) return;
  pauseAutosave();
  try {
    const pinsCount = !keepPins() || noPinsWf((await loadState()).workflows[id]);     // are pinned tabs part of it?
    for (let wi = 0; wi < savedWindows.length; wi++) {
      const sw = savedWindows[wi];
      const lw = layout[wi];
      if (!lw) {
        const win = await openSavedWindow(sw, { focused: false }).catch(() => null);
        if (win) await mapWindow(win.id, id);
        continue;
      }
      const pool = lw.tabs.slice();
      const ids = [];
      const placed = [];                                   // real tab for each saved tab, in order
      for (const t of sw.tabs) {
        const i = pool.findIndex(x => x.url === t.url);
        if (i >= 0) { ids.push(pool[i].id); placed.push(pool[i]); pool.splice(i, 1); continue; }
        const nt = await chrome.tabs.create({ windowId: lw.windowId, url: t.url, active: false }).catch(() => null);
        if (nt) ids.push(nt.id);
        placed.push(nt);
      }
      if (pinsCount) for (let i = 0; i < placed.length; i++) {
        if (placed[i] && !!placed[i].pinned !== !!sw.tabs[i].pinned) await chrome.tabs.update(placed[i].id, { pinned: !!sw.tabs[i].pinned }).catch(() => {});
      }
      if (ids.length) await chrome.tabs.move(ids, { windowId: lw.windowId, index: 0 }).catch(() => {});
      if (pool.length) await closeLiveTabs(pool.map(t => t.id), layout);
      await regroup(placed, sw, lw.windowId);              // tab groups come back as groups
    }
    // Windows it no longer has.
    const extra = layout.slice(savedWindows.length).flatMap(w => w.tabs.map(t => t.id));
    if (extra.length) await closeLiveTabs(extra, layout);
  } finally {
    resumeAutosave();
    setTimeout(() => enqueue(saveNow), 800);
  }
}

async function undo() {
  return undoTo({ index: 0 });
}

// Undo one change (`at` or `index`), whichever it is: everything done before or after it stays.
async function undoTo({ index = 0, at = 0 }) {
  await saveNow();
  const { history = [], trash = [], tombstones = {} } = await chrome.storage.local.get(["history", "trash", "tombstones"]);
  const i = at ? history.findIndex(x => x.at === at) : index;
  if (!history[i]) return null;
  const { workflows, activeWorkflowId } = await loadState();
  const h = upgradeEntry(history, i, workflows);
  const map = await getOpenWindows();
  const now = Date.now(), live = [], left = [];
  let keepTrash = trash.filter(e => e.change !== h.at);        // back again, so no longer in the trash
  const update = { workflows, tombstones, openWindows: map };
  for (const id of new Set([...Object.keys(h.before), ...Object.keys(h.after)])) {
    const cur = workflows[id];
    if (!h.before[id]) {                                       // the change made this workflow
      if (!cur) continue;
      if (tabCount(cur)) left.push({ id: newId() + left.length, at: now, kind: "workflow", workflow: cur });
      delete workflows[id];
      tombstones[id] = now;
      for (const k of Object.keys(map)) if (map[k] === id) map[k] = NO_WF;
      if (activeWorkflowId === id) update.activeWorkflowId = null;
      continue;
    }
    const next = revertWorkflow(cur, h.before[id], h.after[id]);
    if (cur && tabShape(cur.windows) !== tabShape(next.windows) && await liveLayoutFor(id)) live.push(id);
    workflows[id] = { ...next, savedAt: now };                 // the newest version, also for the other browsers
    delete tombstones[id];
    keepTrash = keepTrash.filter(e => !(e.kind === "workflow" && e.workflow.id === id));
  }
  // A deleted workflow whose tabs are all still open is open again.
  const wins = await readWindows();
  const allOpen = (id, ws) => { const urls = new Set(ws.flatMap(w => w.tabs.map(t => t.url))); return ws.length && tabsOf(workflows[id]).every(t => urls.has(t.url)); };
  for (const id of new Set(Object.values(h.windows || {}))) {
    const mine = wins.filter(w => (h.windows || {})[w.windowId] === id && map[w.windowId] === NO_WF);
    if (workflows[id] && allOpen(id, mine)) for (const w of mine) map[w.windowId] = id;
  }
  if (h.active && !activeWorkflowId && workflows[h.active]
    && allOpen(h.active, wins.filter(w => settings.switchMode === "windows" ? map[w.windowId] === h.active : true))) update.activeWorkflowId = h.active;
  await persist(update);
  await chrome.storage.local.set({ history: history.filter((_, k) => k !== i), trash: [...left, ...keepTrash].slice(0, TRASH_MAX) });
  // Pinning made it a shared pinned tab: it's a normal tab of the workflow again.
  if (h.pin) { if (live.includes(h.pin.id)) await unpinShared({ url: h.pin.url }); else await closeShared({ url: h.pin.url }); }
  for (const id of live) await syncLiveTo(id, workflows[id].windows || []);
  return h.label;
}

// ======================= Trash =======================
const TRASH_MAX = 60;
const TRASH_DAYS = 30;   // default; Settings → Data → "Keep deleted items" changes it (0 = no time limit)

async function addToTrash(entry) {
  const { trash = [] } = await chrome.storage.local.get("trash");
  trash.unshift({ id: newId(), at: Date.now(), ...(changeAt ? { change: changeAt } : {}), ...entry });
  await chrome.storage.local.set({ trash: trash.slice(0, TRASH_MAX) });
}

async function restoreFromTrash({ id }) {
  const { trash = [] } = await chrome.storage.local.get("trash");
  const entry = trash.find(e => e.id === id);
  if (!entry) return null;
  const { workflows } = await loadState();
  let where = "";
  if (entry.kind === "workflow") {
    const wf = JSON.parse(JSON.stringify(entry.workflow));
    if (workflows[wf.id]) wf.id = newId();
    wf.savedAt = Date.now();
    workflows[wf.id] = wf;
    where = wf.name;
  } else if (entry.kind === "tabs") {
    const target = workflows[entry.fromId] && entry.fromId !== LOOSE ? workflows[entry.fromId] : workflows[LOOSE];
    target.windows = target.windows && target.windows.length ? target.windows : [{ tabs: [], activeIndex: 0 }];
    const w = target.windows[target.windows.length - 1], back = entry.tabs.map(cleanTab), pins = back.filter(t => t.pinned);
    if (w.tabs.length) w.activeIndex = (w.activeIndex || 0) + pins.length;
    w.tabs.splice(w.tabs.filter(t => t.pinned).length, 0, ...pins);          // pinned tabs are always in front
    w.tabs.push(...back.filter(t => !t.pinned));
    target.savedAt = Date.now();
    where = target.name;
    // the target may be open: its real tabs get added too
    const layout = await liveLayoutFor(target.id);
    if (layout && layout.length) {
      const lw = layout[layout.length - 1];
      for (const t of entry.tabs) await chrome.tabs.create({ windowId: lw.windowId, url: t.url, pinned: !!t.pinned, active: false }).catch(() => {});
    }
  }
  await persist({ workflows, trash: trash.filter(e => e.id !== id) });
  return where;
}

async function deleteFromTrash({ id }) {
  const { trash = [] } = await chrome.storage.local.get("trash");
  await chrome.storage.local.set({ trash: trash.filter(e => e.id !== id) });
}

async function emptyTrash() {
  await chrome.storage.local.set({ trash: [] });
}

async function purgeOldTrash() {
  const { trash = [] } = await chrome.storage.local.get("trash");
  const raw = (await getSettings()).trashDays;
  const days = raw === undefined || raw === null ? TRASH_DAYS : Number(raw);
  if (!(days > 0)) return;                                    // "Until the trash is full"
  const keep = trash.filter(e => Date.now() - e.at < days * 864e5);
  if (keep.length !== trash.length) await chrome.storage.local.set({ trash: keep });
}

// ======================= Backups =======================
// Every `backupInterval` hours (and on "Back up now"), a copy of all workflows is kept here – the newest
// `backupKeep` – and, with `backupToSync`, also encrypted next to the sync file (see remote backups below).
const backupKeep = s => Math.max(1, Math.min(100, Number(s.backupKeep) || DEFAULT_SETTINGS.backupKeep));
const backupGapMs = s => Math.max(1, Number(s.backupInterval) || DEFAULT_SETTINGS.backupInterval) * 3600e3 - 10 * 60e3;

function bytesToB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const b64utf8 = str => bytesToB64(new TextEncoder().encode(str));

async function makeBackup({ auto = false, download = false } = {}) {
  const { workflows = {}, looseTabs = [], settings: st = {}, backups = [] } =
    await chrome.storage.local.get(["workflows", "looseTabs", "settings", "backups"]);
  const createdAt = new Date().toISOString();
  const data = { app: "tab-workflows", version: 1, kind: "backup", createdAt, workflows: Object.values(workflows), looseTabs, settings: st };
  const json = JSON.stringify(data);
  const s = await getSettings();
  const p = await getProfiles();
  const mine = p.list.find(x => x.id === p.active);
  backups.unshift({ id: newId(), at: Date.now(), auto, size: json.length, count: Object.keys(workflows).length,
    profileId: p.active, profileName: mine ? mine.name : "", data });
  await chrome.storage.local.set({ backups: trimBackups(backups, backupKeep(s)), lastBackupAt: Date.now() });
  if (download || (auto && s.backupMode === "file")) await downloadBackup(json, createdAt);
  // To the sync storage: not awaited, so other changes don't wait for the network.
  if (s.backupToSync && !(await syncPausedReason())) remoteBackup(data, { auto }).catch(() => {});
  return true;
}

// `keep` applies to each profile, so a busy one doesn't push out another one's backups.
// (Backups from before profiles belong to the first one.)
const backupProfile = b => b.profileId || "default";
function trimBackups(backups, keep) {
  const n = {};
  return backups.filter(b => (n[backupProfile(b)] = (n[backupProfile(b)] || 0) + 1) <= keep);
}

// A parked profile that's being deleted.
async function addProfileBackup(profile, d) {
  const { backups = [] } = await chrome.storage.local.get("backups");
  const data = { app: "tab-workflows", version: 1, kind: "backup", createdAt: new Date().toISOString(),
    workflows: Object.values(d.workflows || {}), looseTabs: d.looseTabs || [], settings: {} };
  backups.unshift({ id: newId(), at: Date.now(), auto: false, size: JSON.stringify(data).length, count: data.workflows.length,
    profileId: profile.id, profileName: profile.name, data });
  await chrome.storage.local.set({ backups: trimBackups(backups, backupKeep(await getSettings())) });
}

async function downloadBackup(json, iso) {
  if (!chrome.downloads) return false;
  await chrome.downloads.download({
    url: "data:application/json;base64," + b64utf8(json),
    filename: `Tab Workflows backups/backup-${iso.slice(0, 10)}.json`,
    conflictAction: "overwrite",
    saveAs: false
  }).catch(() => {});
  return true;
}

async function restoreBackup({ id }) {
  const { backups = [] } = await chrome.storage.local.get("backups");
  const b = backups.find(x => x.id === id);
  if (!b) throw new Error("Backup not found");
  const p = await getProfiles();
  if (backupProfile(b) !== p.active && p.list.some(x => x.id === backupProfile(b))) throw new Error("That backup is from another profile.");
  return restoreBackupData(b.data);
}
async function restoreBackupData(data) {
  const workflows = {};
  const list = data && data.workflows;
  let n = 0;
  for (const wf of Array.isArray(list) ? list : []) {
    if (!wf || typeof wf !== "object") continue;
    // An exported file has no ids.
    const id = /^[a-z0-9]{1,64}$/i.test(wf.id || "") && !workflows[wf.id] ? wf.id : newId() + n;
    workflows[id] = { ...cleanWorkflow(wf), id, createdAt: Number(wf.createdAt) || Date.now() + n, savedAt: Number(wf.savedAt) || Date.now(),
      ...(typeof wf.order === "number" ? { order: wf.order } : {}) };
    n++;
  }
  if (!n) throw new Error("There are no workflows in that backup.");
  // An exported file has no unsorted tabs: then yours stay.
  const loose = Array.isArray(data.looseTabs) ? data.looseTabs.filter(t => t && t.url).map(cleanTab)
    : (await chrome.storage.local.get("looseTabs")).looseTabs;
  await restoreState(workflows, loose);
  return Object.keys(workflows).length;
}

async function deleteBackup({ id }) {
  const { backups = [] } = await chrome.storage.local.get("backups");
  await chrome.storage.local.set({ backups: backups.filter(x => x.id !== id) });
}

// Checked every hour; makes an automatic backup every `backupInterval` hours.
async function autoBackup() {
  await purgeOldTrash();
  const s = await getSettings();
  if (s.backupMode === "off") return;
  const { lastBackupAt = 0, workflows = {} } = await chrome.storage.local.get(["lastBackupAt", "workflows"]);
  if (!Object.keys(workflows).length) return;
  if (Date.now() - lastBackupAt < backupGapMs(s)) return;
  await makeBackup({ auto: true });
}

// ---- backups on the sync storage ----
// gist: a second private gist ("Tab Workflows backups"), so syncing doesn't download the backups every time.
// server: no list or delete there, so `backupKeep` fixed slots (named from the passphrase like the sync file)
// are overwritten in turn. folder: done by the Session Manager page (folders need a page).
async function sha256Hex(text) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const GIST_BACKUP_DESC = "Tab Workflows backups (encrypted)";

const BACKUP_STORES = {
  webdav(cfg) {
    if (!cfg.webdavUrl) throw new Error("Add your WebDAV folder address first.");
    const conn = { url: cfg.webdavUrl, user: cfg.webdavUser, pass: cfg.webdavPass };
    return {
      async list() { return (await WebDAV.list(conn)).map(name => ({ name, at: backupFileTime(name) })).filter(x => x.at); },
      get: name => WebDAV.getFile(conn, name),
      put: (name, text) => WebDAV.putFile(conn, name, text),
      async remove(names) { for (const n of names) await WebDAV.removeFile(conn, n); }
    };
  },
  gist(cfg) {
    if (!cfg.gistToken) throw new Error("Add your GitHub token first.");
    let id = cfg.gistBackupId || "";
    let files = null;
    const load = async () => {
      if (files) return files;
      if (!id) {   // another browser may have made it already
        for (let page = 1; page <= 5 && !id; page++) {
          const r = await netFetch(`${GH_API}/gists?per_page=100&page=${page}`, { headers: ghHeaders(cfg), cache: "no-store" });
          if (!r.ok) throw await httpError("GitHub", r);
          const list = await r.json();
          const hit = list.find(g => g.description === GIST_BACKUP_DESC);
          if (hit) id = hit.id;
          if (list.length < 100) break;
        }
        if (id) await saveSyncConfig({ gistBackupId: id });
      }
      if (!id) return (files = {});
      const r = await netFetch(`${GH_API}/gists/${id}`, { headers: ghHeaders(cfg), cache: "no-store" });
      if (r.status === 404) { id = ""; await saveSyncConfig({ gistBackupId: null }); return (files = {}); }
      if (!r.ok) throw await httpError("GitHub", r);
      return (files = (await r.json()).files || {});
    };
    const patch = async body => {
      const r = await netFetch(`${GH_API}/gists/${id}`, { method: "PATCH", headers: ghHeaders(cfg), body: JSON.stringify(body) });
      if (!r.ok) throw await httpError("GitHub", r);
    };
    return {
      async list() { return Object.keys(await load()).map(name => ({ name, at: backupFileTime(name) })).filter(x => x.at); },
      async get(name) {
        const f = (await load())[name];
        if (!f) return null;
        return f.truncated ? (await netFetch(f.raw_url, { cache: "no-store" })).text() : f.content;
      },
      async put(name, text) {
        await load();
        if (id) return patch({ files: { [name]: { content: text } } });
        const r = await netFetch(`${GH_API}/gists`, { method: "POST", headers: ghHeaders(cfg),
          body: JSON.stringify({ description: GIST_BACKUP_DESC, public: false, files: { [name]: { content: text } } }) });
        if (!r.ok) throw await httpError("GitHub", r);
        id = (await r.json()).id;
        await saveSyncConfig({ gistBackupId: id });
      },
      async remove(names) { if (id) await patch({ files: Object.fromEntries(names.map(n => [n, null])) }); }
    };
  },
  server(cfg, keep) {
    if (!cfg.serverUrl) throw new Error("Add your server address first.");
    if (!cfg.syncId) throw new Error("Set a passphrase first.");
    const base = cfg.serverUrl.replace(/\/+$/, "");
    const slotKey = async i => (await sha256Hex(`tab-workflows-backup:${cfg.syncId}:${i}`)).slice(0, 48);
    const urlOf = key => `${base}/v1/${key}`;
    return {
      async list() {
        const out = [];
        await Promise.all(Array.from({ length: keep }, async (_, i) => {
          const name = await slotKey(i);
          const r = await netFetch(urlOf(name), { cache: "no-store" });
          if (r.status === 404) return;
          if (!r.ok) throw await httpError("Your server", r);
          let at = 0;
          try { at = Number(JSON.parse(await r.text()).at) || 0; } catch (_) {}
          if (at) out.push({ name, at, slot: i });
        }));
        return out;
      },
      // A free slot, otherwise the oldest one.
      nameFor(have) {
        const used = new Set(have.map(x => x.slot));
        for (let i = 0; i < keep; i++) if (!used.has(i)) return slotKey(i);
        return have[have.length - 1].name;
      },
      async get(name) {
        const r = await netFetch(urlOf(name), { cache: "no-store" });
        if (r.status === 404) return null;
        if (!r.ok) throw await httpError("Your server", r);
        return r.text();
      },
      async put(name, text) {
        const r = await netFetch(urlOf(name), { method: "PUT", headers: { "Content-Type": "application/json" }, body: text });
        if (!r.ok) throw await httpError("Your server", r);
      }
    };
  }
};

// The sync method's backup store and the unlocked config, or a reason it can't be used.
async function backupStore() {
  const s = await getSettings();
  const method = s.syncMethod;
  if (!BACKUP_STORES[method]) return { method, error: method === "folder" ? null : "Backups on the sync storage need a shared folder, GitHub Gist, your own server or WebDAV." };
  const paused = await syncPausedReason();
  if (paused) return { method, error: paused };
  const stored = await protectSyncConfig(await getSyncConfig());
  if (!stored.hasPassphrase) return { method, error: "Set a sync passphrase first." };
  const cfg = await unlockSyncConfig(stored);
  return { method, cfg, store: BACKUP_STORES[method](cfg, backupKeep(s)) };
}

async function remoteBackup(data, { auto = false } = {}) {
  const s = await getSettings();
  if (s.syncMethod === "folder") {           // the Session Manager page saves it, now or when it's next open
    await chrome.storage.local.set({ remoteBackupDue: { at: Date.now(), auto } });
    return null;
  }
  const { method, cfg, store } = await backupStore();
  if (!store) return null;
  try {
    const r = await uploadBackupTo(store, data, cfg, { keep: backupKeep(s), minGapMs: auto ? backupGapMs(s) : 0 });
    await chrome.storage.local.set({ remoteBackupStatus: { ok: true, at: Date.now(), method, skipped: !!r.skipped, count: r.count } });
    return r;
  } catch (e) {
    await chrome.storage.local.set({ remoteBackupStatus: { ok: false, at: Date.now(), method, error: String((e && e.message) || e) } });
    throw e;
  }
}

// For Settings → Backups: what's on the sync storage, newest first.
async function listRemoteBackups() {
  const { store, error } = await backupStore();
  if (!store) throw new Error(error || "Not available for this sync method.");
  return (await store.list()).sort((a, b) => b.at - a.at).map(({ name, at }) => ({ name, at }));
}

// Restore one of them (by name), or – for the shared folder – the backup the page read (`data`).
async function restoreRemoteBackup({ name, data }) {
  if (!data) {
    const { cfg, store, error } = await backupStore();
    if (!store) throw new Error(error || "Not available for this sync method.");
    const text = await store.get(name);
    if (!text) throw new Error("That backup isn’t there any more.");
    data = await openSyncStored(text, cfg);
  }
  return restoreBackupData(data);
}

function ensureAlarms() {
  chrome.alarms.create("daily-backup", { delayInMinutes: 1, periodInMinutes: 60 });
  scheduleMultiSync();
}

// Multi-browser sync runs every `syncInterval` minutes (Chrome allows at least 30 seconds).
async function scheduleMultiSync() {
  const s = await getSettings();
  const every = Math.max(0.5, Number(s.syncInterval) || DEFAULT_SETTINGS.syncInterval);
  const cur = await chrome.alarms.get("msync");
  if (cur && cur.periodInMinutes === every) return;
  chrome.alarms.create("msync", { delayInMinutes: Math.min(1, every), periodInMinutes: every });
}
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local" || !ch.settings) return;
  const a = ch.settings.oldValue || {}, b = ch.settings.newValue || {};
  if (a.syncInterval !== b.syncInterval) scheduleMultiSync();
  if (a.dividerTabWidth !== b.dividerTabWidth) refitSleepingDividers();
  if (a.trashDays !== b.trashDays) purgeOldTrash();
  if (a.historyMax !== b.historyMax) enqueue(async () => {           // fewer undo steps: drop the oldest now
    const { history = [] } = await chrome.storage.local.get("history");
    const max = await historyMax();
    if (history.length > max) await chrome.storage.local.set({ history: history.slice(0, max) });
  });
  if (a.skipDuplicateTabs !== b.skipDuplicateTabs || a.skipNewTabs !== b.skipNewTabs) scheduleSave();
  if (!a.syncSettings && b.syncSettings && AUTO_SYNC_METHODS.includes(b.syncMethod)) multiSyncNow();   // pick up the synced settings now
});

// ======================= Sync with your Chrome profile =======================
// Workflows are gzipped and split into small pieces in chrome.storage.sync (Chrome allows ~100 KB in total).
const SYNC_CHUNK = 7000;
const SYNC_LIMIT = 90000;

async function getDeviceId() {
  let { deviceId } = await chrome.storage.local.get("deviceId");
  if (!deviceId) { deviceId = newId(); await chrome.storage.local.set({ deviceId }); }
  return deviceId;
}

async function gzipB64(str) {
  const stream = new Blob([str]).stream().pipeThrough(new CompressionStream("gzip"));
  return bytesToB64(new Uint8Array(await new Response(stream).arrayBuffer()));
}

async function gunzipB64(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

async function syncNow() {
  const s = await getSettings();
  if (s.syncMethod !== "chrome" || !chrome.storage.sync) return null;
  const paused = await syncPausedReason();
  if (paused) return { ok: false, error: paused };
  if (!(await mergeChromeSyncCopy()) && await chromeCopyArriving()) {
    chrome.alarms.create("sync-push", { delayInMinutes: 1 });
    return { ok: false, error: "The copy from your other computer is still arriving. It syncs in a minute." };
  }
  const { workflows = {}, looseTabs = [], tombstones = {}, pinnedTabs = null } =
    await chrome.storage.local.get(["workflows", "looseTabs", "tombstones", "pinnedTabs"]);
  const device = await getDeviceId();
  const at = Date.now();
  // Tombstones: so a workflow deleted here is also deleted in the other profiles when they merge.
  const extra = {};
  await addLayout(extra);
  const b64 = await gzipB64(JSON.stringify({ v: 1, at, device, workflows, looseTabs, tombstones, ...extra, ...(pinnedTabs ? { pinnedTabs: syncablePins(pinnedTabs) } : {}) }));
  if (b64.length > SYNC_LIMIT) {
    const status = { ok: false, at, size: b64.length,
      error: "Your workflows are too big for Chrome sync (about 90 KB after compression). Backup files still work." };
    await chrome.storage.local.set({ syncStatus: status });
    return status;
  }
  const old = (await chrome.storage.sync.get("sync_meta")).sync_meta;
  const chunks = Math.ceil(b64.length / SYNC_CHUNK);
  const items = { sync_meta: { v: 1, at, device, chunks, size: b64.length, count: Object.keys(workflows).length } };
  for (let i = 0; i < chunks; i++) items["sync_" + i] = b64.slice(i * SYNC_CHUNK, (i + 1) * SYNC_CHUNK);
  try {
    await chrome.storage.sync.set(items);
    if (old && old.chunks > chunks) {
      await chrome.storage.sync.remove(Array.from({ length: old.chunks - chunks }, (_, i) => "sync_" + (chunks + i)));
    }
    const status = { ok: true, at, size: b64.length };
    await chrome.storage.local.set({ syncStatus: status });
    await setLooseBase({ tabs: looseTabs });
    return status;
  } catch (e) {
    const status = { ok: false, at, size: b64.length, error: "Chrome refused the sync: " + (e && e.message || e) };
    await chrome.storage.local.set({ syncStatus: status });
    return status;
  }
}

async function syncInfo() {
  if (!chrome.storage.sync) return null;
  const meta = (await chrome.storage.sync.get("sync_meta")).sync_meta || null;
  if (!meta) return null;
  const device = await getDeviceId();
  return { at: meta.at, size: meta.size, count: meta.count, fromOtherDevice: meta.device !== device };
}

// The synced copy in the Chrome profile. Throws while Chrome hasn't received all of its pieces yet.
async function readChromeSyncCopy(meta) {
  const keys = Array.from({ length: meta.chunks }, (_, i) => "sync_" + i);
  const got = await chrome.storage.sync.get(keys);
  const b64 = keys.map(k => got[k] || "").join("");
  if (meta.size && b64.length !== meta.size) throw new Error("The synced copy hasn't fully arrived yet");
  return JSON.parse(await gunzipB64(b64));
}

// Bring workflows from the synced copy: "merge" adds/updates, "replace" swaps everything.
async function syncPull({ mode = "merge" }) {
  const paused = await syncPausedReason();
  if (paused) throw new Error(paused);
  const meta = (await chrome.storage.sync.get("sync_meta")).sync_meta;
  if (!meta) throw new Error("Nothing has been synced yet");
  const remote = await readChromeSyncCopy(meta);
  return withHistory(mode === "replace" ? "Replace with synced workflows" : "Merge synced workflows", () => pullCopy(remote, mode));
}
async function pullCopy(remote, mode) {
  const { workflows: localAll } = await loadState();
  const local = { ...localAll };
  const localLoose = (local[LOOSE] && local[LOOSE].windows[0].tabs) || [];
  delete local[LOOSE];
  let workflows, looseTabs;
  if (mode === "replace") {
    workflows = remote.workflows || {};
    looseTabs = remote.looseTabs || [];
  } else {
    workflows = { ...local };
    for (const [id, wf] of Object.entries(remote.workflows || {})) {
      const mine = workflows[id];
      if (!mine) workflows[id] = wf;
      else if ((wf.savedAt || 0) > (mine.savedAt || 0) && !(await liveLayoutFor(id))) workflows[id] = wf;
    }
    looseTabs = [...localLoose, ...(remote.looseTabs || []).filter(t => !localLoose.some(x => x.url === t.url))];
  }
  await restoreState(workflows, looseTabs);
  return Object.keys(remote.workflows || {}).length;
}

// Another computer's copy that isn't merged here yet must not be overwritten. If its pieces haven't all arrived after
// 10 minutes they won't (that computer stopped halfway): then this browser's copy replaces it.
async function chromeCopyArriving() {
  const { sync_meta: meta } = await chrome.storage.sync.get("sync_meta");
  const { chromeSyncMergedAt = 0, chromeSyncWait: w } = await chrome.storage.local.get(["chromeSyncMergedAt", "chromeSyncWait"]);
  if (!meta || meta.device === await getDeviceId() || (meta.at || 0) <= chromeSyncMergedAt) return false;
  if (w && w.at === meta.at) return Date.now() - w.since < 10 * 60e3;
  await chrome.storage.local.set({ chromeSyncWait: { at: meta.at, since: Date.now() } });
  return true;
}

// Push changes to sync about a minute after they happen (Chrome limits how often sync may be written).
chrome.storage.onChanged.addListener(async (ch, area) => {
  await settingsReady;
  if (area !== "local" || !(ch.workflows || ch.looseTabs || ch.pinnedTabs || (ch.layoutAt && !ch.layoutRemote && settings.syncLayout))) return;
  if (settings.syncMethod === "chrome") chrome.alarms.create("sync-push", { delayInMinutes: 1 });
});

// When another profile's copy arrives, merge it in by itself (the same merge as the other sync methods:
// the newest version of each workflow wins, deletions are kept). If that changed anything here, the
// "sync-push" above sends the combined result back a minute later; the other profile then has nothing
// new to merge, so it stops there.
async function mergeChromeSyncCopy() {
  const s = await getSettings();
  if (s.syncMethod !== "chrome" || !chrome.storage.sync || await syncPausedReason()) return false;
  const meta = (await chrome.storage.sync.get("sync_meta")).sync_meta;
  if (!meta || meta.device === await getDeviceId()) return false;      // nothing, or our own upload
  const { chromeSyncMergedAt = 0 } = await chrome.storage.local.get("chromeSyncMergedAt");
  if ((meta.at || 0) <= chromeSyncMergedAt) return false;                // merged that one already
  let remote;
  try { remote = await readChromeSyncCopy(meta); }
  catch (_) { chrome.alarms.create("sync-merge", { delayInMinutes: 1 }); return false; }   // pieces still arriving
  await mergeRemote(remote);
  await chrome.storage.local.set({ chromeSyncMergedAt: meta.at || Date.now() });
  return true;
}
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "sync" && Object.keys(ch).some(k => k === "sync_meta" || k.startsWith("sync_"))) enqueue(mergeChromeSyncCopy);
  if (area === "local" && ch.settings && (ch.settings.newValue || {}).syncMethod === "chrome"
      && (ch.settings.oldValue || {}).syncMethod !== "chrome") enqueue(mergeChromeSyncCopy);   // just switched to it
});
// Anything that arrived while the browser was closed. setTimeout: this file is loaded before background.js
// has set up enqueue's queue.
setTimeout(() => enqueue(mergeChromeSyncCopy), 0);

chrome.alarms.onAlarm.addListener(a => {
  if (a.name === "daily-backup") enqueue(autoBackup);
  if (a.name === "sync-push") enqueue(syncNow);
  if (a.name === "sync-merge") enqueue(mergeChromeSyncCopy);
});

// ======================= Opening a workflow's tabs (Close & reopen) =======================
// Open a saved window's tabs at the end of an existing window: grouped and pinned *before* the
// first one is shown, so you never see them pop in ungrouped.
// With { groupsLater: true } the tabs are shown right away and the caller creates the groups afterwards
// (the active tab is returned as `created.active`).
async function appendSavedWindow(windowId, sw, lazy, { groupsLater = false } = {}) {
  const created = await Promise.all(sw.tabs.map(t =>
    chrome.tabs.create({ windowId, url: t.url, active: false })
      .catch(() => chrome.tabs.create({ windowId, active: false }))
      .catch(() => null)));
  const ids = created.filter(Boolean).map(t => t.id);
  if (!ids.length) return [];
  watchTabs(ids);
  await chrome.tabs.move(ids, { windowId, index: -1 }).catch(() => {});
  for (let i = 0; i < sw.tabs.length; i++) {
    if (sw.tabs[i].pinned && created[i]) await chrome.tabs.update(created[i].id, { pinned: true }).catch(() => {});
  }
  const active = created[sw.activeIndex] || created.find(Boolean);
  if (!groupsLater) await applyGroups(created, sw, active);
  await chrome.tabs.update(active.id, { active: true }).catch(() => {});
  if (lazy) lazyLoad(created, sw.tabs, active);
  created.active = active;
  return created;
}

// ======================= Multi-browser sync (Chrome, Brave, Helium, …) =======================
// Four ways to share workflows between browsers, all encrypted with your passphrase (sync-core.js):
//   folder  – a shared folder; runs in the Session Manager page (folders need a page)
//   gist    – a private GitHub Gist (automatic)
//   server  – your own tiny Cloudflare Worker (automatic, see sync-server/)
//   webdav  – Nextcloud, Koofr, … (automatic)
// Each run: download the synced copy, merge it with this browser (newest version of each workflow wins,
// deletions are remembered as "tombstones"), save the result here and upload it if anything changed.
const AUTO_SYNC_METHODS = ["gist", "server", "webdav"];
const KICKED_MESSAGE = "This browser was removed from sync by another browser, so it stopped syncing. Connect again to sync it.";
let syncApplying = false;

getSyncConfig().then(protectSyncConfig).catch(() => {});   // older versions stored the passphrase, logins and addresses as text

async function getSyncConfig() {
  const { syncConfig = {} } = await chrome.storage.local.get("syncConfig");
  return syncConfig;
}
async function saveSyncConfig(patch) {
  return saveSyncFields(patch);            // encrypts sensitive fields (e.g. the gist id)
}
async function setMultiSyncStatus(st) {
  const status = { at: Date.now(), ...st };
  await chrome.storage.local.set({ multiSyncStatus: status });
  return status;
}

// Settings that travel with the sync (everything except LOCAL_ONLY_SETTINGS).
const sharedSettings = s => Object.fromEntries(Object.entries(s).filter(([k]) => !LOCAL_ONLY_SETTINGS.includes(k)));

async function buildSyncPayload() {
  const { workflows = {}, looseTabs = [], tombstones = {}, settingsAt = 0, pinnedTabs = null } =
    await chrome.storage.local.get(["workflows", "looseTabs", "tombstones", "settingsAt", "pinnedTabs"]);
  const payload = { v: 2, at: Date.now(), device: await getDeviceId(), workflows, looseTabs, tombstones };
  if (pinnedTabs) payload.pinnedTabs = syncablePins(pinnedTabs);
  await addVersionInfo(payload);
  await addLayout(payload);
  const s = await getSettings();
  if (s.syncSettings) { payload.settings = sharedSettings(s); payload.settingsAt = settingsAt; }
  else if (lastRemoteSettings) { payload.settings = lastRemoteSettings.settings; payload.settingsAt = lastRemoteSettings.settingsAt; }
  return payload;
}
// "Sync layout": collapsed workflows, canvas positions / sizes and column width. The newest change wins.
let lastRemoteLayout = null;
async function addLayout(payload) {
  const { layoutAt = 0, canvas = null, collapsed = [] } = await chrome.storage.local.get(["layoutAt", "canvas", "collapsed"]);
  const s = await getSettings();
  if (s.syncLayout && layoutAt && (!lastRemoteLayout || layoutAt > lastRemoteLayout.at)) {
    payload.layout = { at: layoutAt, pos: (canvas && canvas.pos) || {}, styles: (canvas && canvas.styles) || {}, collapsed, boardWidth: s.boardWidth };
  } else if (lastRemoteLayout) payload.layout = lastRemoteLayout;
}

async function mergeRemoteLayout(remote) {
  lastRemoteLayout = (remote && remote.layout) || null;
  const s = await getSettings();
  if (!s.syncLayout || !lastRemoteLayout) return;
  const { layoutAt = 0, canvas = null } = await chrome.storage.local.get(["layoutAt", "canvas"]);
  const r = lastRemoteLayout;
  if (r.at <= layoutAt) return;
  const mine = canvas || { x: 0, y: 0, zoom: 1 };
  syncApplying = true;
  try {
    // Folders and Sites have their own places (missing in a copy from an older version).
    const styles = { ...(mine.styles || {}) };
    for (const [k, pos] of Object.entries(r.styles || {})) styles[k] = { ...(styles[k] || {}), ...pos };
    await chrome.storage.local.set({ canvas: { ...mine, styles, pos: { ...(mine.pos || {}), ...r.pos } },   // your pan and zoom stay
      collapsed: r.collapsed || [], settings: { ...s, boardWidth: r.boardWidth || s.boardWidth }, layoutAt: r.at, layoutRemote: r.at });
  } finally { setTimeout(() => { syncApplying = false; }, 200); }
}

// Synced settings seen in the last download: kept in the file even by a browser that doesn't sync settings.
let lastRemoteSettings = null;

// "Sync settings" is on: take the other browsers' settings if they were changed more recently.
async function mergeRemoteSettings(remote) {
  lastRemoteSettings = remote && remote.settings ? { settings: remote.settings, settingsAt: remote.settingsAt || 0 } : null;
  const s = await getSettings();
  if (!s.syncSettings || !lastRemoteSettings) return;
  const { settingsAt = 0 } = await chrome.storage.local.get("settingsAt");
  if (lastRemoteSettings.settingsAt <= settingsAt) return;
  const next = { ...s, ...sharedSettings(lastRemoteSettings.settings) };
  for (const k of LOCAL_ONLY_SETTINGS) next[k] = s[k];
  syncApplying = true;
  try { await chrome.storage.local.set({ settings: next, settingsAt: lastRemoteSettings.settingsAt }); }
  finally { setTimeout(() => { syncApplying = false; }, 200); }
}

// What a workflow's tabs are, ignoring things that change on their own (active tab, page titles, icons,
// Chrome's group ids). Two versions with the same shape are the same for sync.
function tabShape(windows) {
  return scCanon((windows || []).map(w => (w.tabs || []).map(t => {
    const g = t.group && w.groups && w.groups[t.group];
    return [t.url, !!t.pinned, t.name || "", g ? [g.title || "", g.color || ""] : null,
            t.section ? [t.section.text || "", t.section.color || ""] : null];
  })));
}

// Unsorted tabs have no ids or dates. To tell "deleted here" from "added there", remember which ones the synced copy
// had last time: looseBase = { key, urls }. Another place or passphrase starts over (then both sides are combined).
async function looseBaseKey() {
  return (await getSettings()).syncMethod + ":" + ((await getSyncConfig()).syncId || "");
}
async function setLooseBase({ tabs = [] }) {
  await chrome.storage.local.set({ looseBase: { key: await looseBaseKey(), urls: [...new Set(tabs.map(t => t.url))] } });
}
async function mergeLoose(mine, theirs) {
  const { looseBase } = await chrome.storage.local.get("looseBase");
  const base = new Set(looseBase && looseBase.key === await looseBaseKey() ? looseBase.urls : []);
  const has = (list, t) => list.some(x => x.url === t.url);
  await setLooseBase({ tabs: theirs });
  return [...mine.filter(t => has(theirs, t) || !base.has(t.url)), ...theirs.filter(t => !has(mine, t) && !base.has(t.url))];
}

// Merge the synced copy into this browser and return what should be synced back.
// A workflow that's open here and was changed more recently in another browser gets its real tabs
// updated (tabs closed, opened, moved), so the change isn't undone by this browser's next autosave.
async function mergeRemote(remote) {
  if (await wasKicked(remote)) throw new Error(KICKED_MESSAGE);
  await mergeRemoteSettings(remote);
  await mergeRemoteLayout(remote);
  await checkVersions(remote);
  await mergeRemotePins(remote);
  if (remote && remote.workflows) {
    const { workflows = {}, looseTabs = [], tombstones = {}, activeWorkflowId = null } =
      await chrome.storage.local.get(["workflows", "looseTabs", "tombstones", "activeWorkflowId"]);
    const tomb = { ...tombstones };
    for (const [id, at] of Object.entries(remote.tombstones || {})) tomb[id] = Math.max(tomb[id] || 0, at || 0);
    for (const wf of Object.values(remote.workflows)) localizeDividers(wf.windows);
    const merged = {};
    const applyLive = [];
    for (const id of new Set([...Object.keys(workflows), ...Object.keys(remote.workflows)])) {
      const l = workflows[id], r = remote.workflows[id];
      const pick = !l ? r : !r ? l : ((r.savedAt || 0) > (l.savedAt || 0) ? r : l);
      if (tomb[id] && tomb[id] >= (pick.savedAt || 0)) continue;     // deleted somewhere, after its last change
      if (l && pick === r && tabShape(l.windows) !== tabShape(r.windows) && (await liveLayoutFor(id))) applyLive.push(id);
      merged[id] = pick;
    }
    const loose = await mergeLoose(looseTabs, remote.looseTabs || []);
    const update = {};
    if (scCanon(merged) !== scCanon(workflows)) update.workflows = merged;
    if (scCanon(loose) !== scCanon(looseTabs)) update.looseTabs = loose;
    if (scCanon(tomb) !== scCanon(tombstones)) update.tombstones = tomb;
    if (activeWorkflowId && !merged[activeWorkflowId]) update.activeWorkflowId = null;
    // Windows of a workflow deleted in another browser are in no workflow now.
    const map = await getOpenWindows(), lost = Object.keys(map).filter(k => map[k] !== NO_WF && !merged[map[k]]);
    if (lost.length) { for (const k of lost) map[k] = NO_WF; update.openWindows = map; }
    if (Object.keys(update).length) {
      syncApplying = true;
      try { await chrome.storage.local.set(update); } finally { setTimeout(() => { syncApplying = false; }, 200); }
    }
    for (const id of applyLive) {
      try { await syncLiveTo(id, merged[id].windows || []); } catch (_) {}
    }
  }
  return buildSyncPayload();
}

// Shared pinned tabs ("Keep pinned tabs open"): the newest set wins. It's always kept in the synced copy;
// with "Every window, on all your browsers" a newer set from another browser also changes the pinned tabs
// open here: missing ones open pinned in every window, ones unpinned or closed there close here.
// Pinned tabs marked "Don't copy to other workflows" stay in this browser: they're left out of the synced
// copy, and a newer set from another browser never closes them here.
const syncablePins = p => ({ ...p, tabs: copyable(p.tabs) });

async function mergeRemotePins(remote) {
  const r = remote && remote.pinnedTabs;
  if (!r || !Array.isArray(r.tabs)) return;
  const { pinnedTabs: l = null } = await chrome.storage.local.get("pinnedTabs");
  if (l && (l.at || 0) >= (r.at || 0)) return;
  const remoteTabs = copyable(r.tabs);
  const keepHere = ((l && l.tabs) || []).filter(t => noCopyPin(t.url) && !remoteTabs.some(x => x.url === t.url));
  syncApplying = true;
  try { await chrome.storage.local.set({ pinnedTabs: { at: r.at || Date.now(), tabs: [...keepHere, ...remoteTabs] } }); }
  finally { setTimeout(() => { syncApplying = false; }, 200); }
  const s = await getSettings();
  if (!s.keepPinnedTabs || s.pinnedScope !== "sync") return;
  const want = new Set(remoteTabs.map(t => t.url));
  const before = new Set(((l && l.tabs) || []).map(t => t.url));
  pauseAutosave();
  try {
    const wins = await ownWindows({ populate: true });
    // Windows of workflows that leave pinned tabs out are left alone.
    const { workflows = {}, activeWorkflowId = null } = await chrome.storage.local.get(["workflows", "activeWorkflowId"]);
    const map = await getOpenWindows();
    const close = [];
    for (const w of wins) {
      if (noPinsWf(workflows[ownerOf(w.id, map, activeWorkflowId)])) continue;
      const mine = (w.tabs || []).filter(t => {
        const url = t.url || t.pendingUrl;
        // Only close what was in the old shared set (so a tab you pinned here just now isn't lost).
        return t.pinned && before.has(url) && !want.has(url) && !noCopyPin(url);
      });
      await addPinnedTabs(w.id, remoteTabs);
      // Never leave a window with nothing in it (closing its last tab would close the window).
      if (mine.length && mine.length === (w.tabs || []).length && !remoteTabs.length) {
        await chrome.tabs.create({ windowId: w.id, active: true }).catch(() => {});
      }
      close.push(...mine.map(t => t.id));
    }
    if (close.length) await chrome.tabs.remove(close).catch(() => {});
  } finally {
    resumeAutosave();
    setTimeout(() => enqueue(saveNow), 800);
  }
}

// ---- where the encrypted file lives ----
const GH_API = "https://api.github.com";
const ghHeaders = cfg => ({ Authorization: `Bearer ${cfg.gistToken}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" });
const httpError = async (who, r) => {
  const hint = r.status === 401 || r.status === 403 ? " – check the token / password." : r.status === 404 ? " – check the address." : "";
  return new Error(`${who} answered ${r.status} ${r.statusText || ""}${hint}`.trim());
};
const SYNC_PROVIDERS = {
  gist: {
    async get(cfg) {
      if (!cfg.gistToken) throw new Error("Add your GitHub token first.");
      let id = cfg.gistId;
      if (!id) {   // another browser may have created the sync gist already: look for it
        for (let page = 1; page <= 5 && !id; page++) {
          const r = await netFetch(`${GH_API}/gists?per_page=100&page=${page}`, { headers: ghHeaders(cfg), cache: "no-store" });
          if (!r.ok) throw await httpError("GitHub", r);
          const list = await r.json();
          const hit = list.find(g => g.files && g.files[SYNC_FILE]);
          if (hit) id = hit.id;
          if (list.length < 100) break;
        }
        if (id) await saveSyncConfig({ gistId: id });
      }
      if (!id) return null;
      const r = await netFetch(`${GH_API}/gists/${id}`, { headers: ghHeaders(cfg), cache: "no-store" });
      if (r.status === 404) { await saveSyncConfig({ gistId: null }); return null; }
      if (!r.ok) throw await httpError("GitHub", r);
      const f = (await r.json()).files[SYNC_FILE];
      if (!f) return null;
      return f.truncated ? (await netFetch(f.raw_url, { cache: "no-store" })).text() : f.content;
    },
    async put(cfg, text) {
      const gistId = await decryptSecret((await getSyncConfig()).gistIdEnc);
      const body = { files: { [SYNC_FILE]: { content: text } } };
      if (gistId) {
        const r = await netFetch(`${GH_API}/gists/${gistId}`, { method: "PATCH", headers: ghHeaders(cfg), body: JSON.stringify(body) });
        if (!r.ok) throw await httpError("GitHub", r);
      } else {
        const r = await netFetch(`${GH_API}/gists`, { method: "POST", headers: ghHeaders(cfg),
          body: JSON.stringify({ description: "Tab Workflows sync (encrypted)", public: false, ...body }) });
        if (!r.ok) throw await httpError("GitHub", r);
        await saveSyncConfig({ gistId: (await r.json()).id });
      }
    }
  },
  server: {
    async url(cfg) {
      if (!cfg.serverUrl) throw new Error("Add your server address first.");
      if (!cfg.syncId) throw new Error("Set a passphrase first.");
      return `${cfg.serverUrl.replace(/\/+$/, "")}/v1/${cfg.syncId}`;
    },
    async get(cfg) {
      const r = await netFetch(await this.url(cfg), { cache: "no-store" });
      if (r.status === 404) return null;
      if (!r.ok) throw await httpError("Your server", r);
      return r.text();
    },
    async put(cfg, text) {
      const r = await netFetch(await this.url(cfg), { method: "PUT", headers: { "Content-Type": "application/json" }, body: text });
      if (!r.ok) throw await httpError("Your server", r);
    }
  },
  // WebDAV: through webdav.js – the same client the Sync page's Connect uses.
  webdav: {
    async get(cfg) {
      if (!cfg.webdavUrl) throw new Error("Add your WebDAV folder address first.");
      return WebDAV.read({ url: cfg.webdavUrl, user: cfg.webdavUser, pass: cfg.webdavPass });
    },
    async put(cfg, text) {
      await WebDAV.write({ url: cfg.webdavUrl, user: cfg.webdavUser, pass: cfg.webdavPass }, text);
    }
  }
};

// One sync run for gist / server / webdav. `force`: skip the download and overwrite the synced copy
// with this browser's workflows (used after changing the passphrase).
// `passphrase`: only passed right after you typed it (to read a file an older version wrote, once).
// Only the merge runs in the queue: saving and switching never wait for the server. One sync at a time.
let syncLane = Promise.resolve();
function multiSyncNow(opts) {
  const run = syncLane.then(() => multiSync(opts));
  syncLane = run.catch(() => {});
  return run;
}
async function multiSync({ force = false, passphrase = "" } = {}) {
  const s = await getSettings();
  const method = s.syncMethod;
  if (!AUTO_SYNC_METHODS.includes(method)) return null;
  const paused = await syncPausedReason();
  if (paused) return { ok: false, method, error: paused };
  const stored = await protectSyncConfig(await getSyncConfig());
  if (!stored.hasPassphrase) return setMultiSyncStatus({ ok: false, method, error: "Set a passphrase first." });
  const cfg = await unlockSyncConfig(stored);     // logins decrypted in memory, only for this run
  const provider = SYNC_PROVIDERS[method];
  try {
    const text = force ? null : await provider.get(cfg);
    const remote = text ? await openSyncStored(text, cfg, passphrase) : null;
    const payload = await enqueue(async () => {
      const wait = await syncPausedReason();               // you switched profile meanwhile
      if (wait || (await getSettings()).syncMethod !== method) throw new Error(wait || "Sync was changed meanwhile.");
      return force ? buildSyncPayload() : mergeRemote(remote);
    });
    let uploaded = false;
    if (force || !remote || !sameSyncContent(remote, payload)) {
      await provider.put(cfg, await sealSyncStored(payload, cfg));
      await setLooseBase({ tabs: payload.looseTabs });
      uploaded = true;
    }
    return setMultiSyncStatus({ ok: true, method, uploaded, workflows: Object.keys(payload.workflows || {}).length,
                                fromOther: !!(remote && remote.device && remote.device !== payload.device),
                                newSpace: !force && !text });   // nothing was synced yet (with this passphrase)
  } catch (e) {
    if (e && e.message === KICKED_MESSAGE) return { ok: false, method, error: KICKED_MESSAGE, kicked: true };
    return setMultiSyncStatus({ ok: false, method, error: String((e && e.message) || e) });
  }
}

// For the shared folder (done by the Session Manager page): merge what it read, return what to write.
async function syncMergeRemote({ remote = null } = {}) {
  const paused = await syncPausedReason();
  if (paused) throw new Error(paused);
  return mergeRemote(remote);
}

// Sync shortly after changes (`syncDelay`), and every `syncInterval` minutes.
chrome.storage.onChanged.addListener(async (ch, area) => {
  if (area !== "local" || syncApplying) return;
  await settingsReady;
  if (!(ch.workflows || ch.looseTabs || ch.tombstones || ch.pinnedTabs || (ch.layoutAt && settings.syncLayout) || (ch.settingsAt && settings.syncSettings))) return;
  if (AUTO_SYNC_METHODS.includes(settings.syncMethod)) {
    chrome.alarms.create("msync-soon", { delayInMinutes: Math.max(0.5, Number(settings.syncDelay) || DEFAULT_SETTINGS.syncDelay) });
  }
});
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === "msync" || a.name === "msync-soon") multiSyncNow();
});

// ======================= Dividers =======================
// Two kinds:
//   divider tab – a tiny page of this extension (divider.html#t=Text&c=colour) that shows in the tab strip.
//                 All extension pages share one process, and it's put to sleep (discarded) whenever you're
//                 not on it, so it costs next to no memory.
//   label       – shown only in the Session Manager, above a tab (stored as `section` on that tab).
const DIVIDER_PAGE = chrome.runtime.getURL("divider.html");
const DIVIDER_COLORS = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];
const DIVIDER_ANY = /^chrome-extension:\/\/[a-z]{32}\/divider\.html/i;
const isDividerUrl = url => DIVIDER_ANY.test(url || "");
const cleanColor = c => (DIVIDER_COLORS.includes(c) ? c : "grey");

function dividerUrl(text, color, icon = "") {
  const p = new URLSearchParams();
  if (text) p.set("t", String(text).slice(0, 80));
  p.set("c", cleanColor(color));
  if (icon) p.set("i", String(icon).slice(0, 24));
  return DIVIDER_PAGE + "#" + p.toString();
}
function dividerInfo(url) {
  const p = new URLSearchParams(String(url || "").split("#")[1] || "");
  return { text: p.get("t") || "", color: cleanColor(p.get("c")), icon: p.get("i") || "" };
}
function dividerTitle(text) { return text ? `── ${text} ──` : "────────"; }

// Dividers made in another browser (where the extension has another id) point at this one.
function localizeDividers(windows) {
  (windows || []).forEach(w => (w.tabs || []).forEach(t => {
    if (isDividerUrl(t.url) && !t.url.startsWith(DIVIDER_PAGE)) t.url = t.url.replace(DIVIDER_ANY, DIVIDER_PAGE);
  }));
}

function sleepDivider(tab) {
  if (settings.dividerSleep === false || !tab || tab.active || tab.discarded || tab.status !== "complete") return;
  if (!(tab.url || "").startsWith(DIVIDER_PAGE)) return;
  chrome.tabs.discard(tab.id).catch(() => {});
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === "complete" && (tab.url || "").startsWith(DIVIDER_PAGE)) {
    setTimeout(() => chrome.tabs.get(tabId).then(sleepDivider, () => {}), 400);
  }
});
// Leaving a divider puts it back to sleep, a moment later: it still saves the name you were typing.
chrome.tabs.onActivated.addListener(async ({ windowId }) => {
  await settingsReady;
  if (settings.dividerSleep === false) return;
  setTimeout(() => chrome.tabs.query({ windowId, discarded: false }).then(tabs => tabs.forEach(sleepDivider), () => {}), 500);
});

// Add a divider before tab `idx` of window `win` (at the end when idx is missing).
async function addDivider({ id, win = 0, idx, text = "", color = "grey", kind = "tab" }) {
  const { workflows } = await loadState();
  const wf = workflows[id];
  if (!wf) throw new Error("Workflow not found");
  text = String(text || "").trim().slice(0, 80);
  color = cleanColor(color);
  wf.windows = wf.windows || [];
  if (kind === "label") {
    const t = wf.windows[win] && wf.windows[win].tabs[idx];
    if (!t) throw new Error("A label needs a tab below it");
    t.section = { text, color };
    wf.savedAt = Date.now();
    await persist({ workflows });
    return true;
  }
  const wi = Math.min(win, wf.windows.length);
  if (!wf.windows[wi]) wf.windows[wi] = { tabs: [], activeIndex: 0 };
  const w = wf.windows[wi];
  const at = idx === undefined || idx === null ? w.tabs.length : Math.max(0, Math.min(idx, w.tabs.length));
  const url = dividerUrl(text, color);
  const layout = await liveLayoutFor(id);
  const lw = layout && layout[wi];
  w.tabs.splice(at, 0, { url, title: dividerTitle(text), pinned: false, favIconUrl: "" });
  if (at <= (w.activeIndex || 0) && w.tabs.length > 1) w.activeIndex = (w.activeIndex || 0) + 1;
  wf.savedAt = Date.now();
  await persist({ workflows });
  if (lw) {
    const ref = lw.tabs[at];
    const index = ref ? ref.index : (lw.tabs.length ? lw.tabs[lw.tabs.length - 1].index + 1 : undefined);
    await chrome.tabs.create({ windowId: lw.windowId, url, active: false, ...(index !== undefined ? { index } : {}) }).catch(() => {});
  } else if (layout && !lw) {
    const w2 = await chrome.windows.create({ url, focused: false }).catch(() => null);
    if (w2) await mapWindow(w2.id, id);
  }
  return true;
}

// Change a divider's text / colour (a divider tab or a label).
async function editDivider({ id, win, idx, text = "", color = "grey", kind = "tab" }) {
  const { workflows } = await loadState();
  const t = workflows[id] && workflows[id].windows[win] && workflows[id].windows[win].tabs[idx];
  if (!t) return;
  text = String(text || "").trim().slice(0, 80);
  color = cleanColor(color);
  if (kind === "label") {
    t.section = { text, color };
    workflows[id].savedAt = Date.now();
    await persist({ workflows });
    return;
  }
  const layout = await liveLayoutFor(id);
  const live = liveAt(layout, win, idx, t);
  t.url = dividerUrl(text, color, dividerInfo(t.url).icon);   // keep the icon picked on the tab
  t.title = dividerTitle(text);
  workflows[id].savedAt = Date.now();
  await persist({ workflows });
  if (live) await chrome.tabs.update(live.id, { url: t.url }).catch(() => {});
}

async function removeLabel({ id, win, idx }) {
  const { workflows } = await loadState();
  const t = workflows[id] && workflows[id].windows[win] && workflows[id].windows[win].tabs[idx];
  if (!t || !t.section) return;
  delete t.section;
  workflows[id].savedAt = Date.now();
  await persist({ workflows });
}

// Popup / keyboard shortcut: open a divider tab right after the tab you're on (it opens so you can name it).
async function insertDividerTab({ text = "", color = "grey" } = {}) {
  const [cur] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const opts = { url: dividerUrl(text, color), active: true };
  if (cur && cur.windowId !== undefined) { opts.windowId = cur.windowId; opts.index = cur.index + 1; }
  await chrome.tabs.create(opts).catch(() => chrome.tabs.create({ url: opts.url, active: true }));
  return true;
}

chrome.commands && chrome.commands.onCommand.addListener((cmd, tab) => {
  if (cmd === "insert-divider") enqueue(() => insertDividerTab());
  if (cmd === "open-manager") focusOrOpenManager().catch(() => {});
  if (cmd === "open-palette") openPagePalette(tab).catch(() => {});
});

// Shortcut: bring the Session Manager to the front (without reloading it), or open it in a new tab.
// view: "board" | "history" | "settings" – shown without reloading the page. Returns the tab.
async function focusOrOpenManager(view = "") {
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find(t => (t.url || t.pendingUrl || "").startsWith(MANAGER_URL));
  const url = MANAGER_URL + (view ? "#" + view : "");
  if (existing) {
    await chrome.tabs.update(existing.id, view ? { active: true, url } : { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    return existing;
  }
  return chrome.tabs.create({ url });
}

// ======================= Command palette on any website (Ctrl+Shift+K) =======================
// Like the Visual Tab Switcher, the palette is drawn straight into the page you're on (page-palette.js), in a
// closed shadow root on top of everything: the page is dimmed (a see-through dark layer, no blur) and the
// palette sits in the middle of the screen. No frame, so nothing white ever shows. The shortcut gives Tab
// Workflows access to just that tab for the moment (activeTab), so no access to your websites is needed.
// Pages extensions can't reach (chrome:// pages, the Web Store, the New Tab page) get the Session
// Manager's palette instead.
const PAGE_PALETTE_FILES = ["settings.js", "icons.js", "palette.js", "page-palette.js"];

// theme.css + palette.css + page-palette.css, made to work inside a shadow root (:root → :host).
let pagePaletteCssText = null;
async function pagePaletteCss() {
  if (pagePaletteCssText) return pagePaletteCssText;
  const parts = await Promise.all(["theme.css", "palette.css", "page-palette.css"]
    .map(f => fetch(chrome.runtime.getURL(f)).then(r => r.text())));
  pagePaletteCssText = parts.join("\n")
    .replace(/:root((?:\[[^\]]*\]|:not\([^)]*\))+)/g, ":host($1)")
    .replace(/:root\b/g, ":host");
  return pagePaletteCssText;
}

// The icon of a website as a data: link, for the palette on a page (see fillIcons in page-palette.js).
async function siteIcon({ url }) {
  if (!/^https?:/i.test(url || "")) return "";
  const r = await fetch(chrome.runtime.getURL("/_favicon/?pageUrl=" + encodeURIComponent(url) + "&size=32"));
  if (!r.ok) return "";
  const bytes = new Uint8Array(await r.arrayBuffer());
  return `data:${r.headers.get("content-type") || "image/png"};base64,${btoa(String.fromCharCode(...bytes))}`;
}

async function openPagePalette(tab) {
  if (!tab || tab.id === undefined || tab.id < 0) [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return managerAction({ action: "palette" });
  if ((tab.url || tab.pendingUrl || "").startsWith(MANAGER_URL)) return managerAction({ action: "palette" });
  const target = { tabId: tab.id };
  try {
    const [css, s] = await Promise.all([pagePaletteCss(), getSettings()]);
    // The scripts go in once per page (again after an extension update).
    const [check] = await chrome.scripting.executeScript({ target,
      func: () => typeof window.__twPaletteToggle === "function" && !!(globalThis.chrome && chrome.runtime && chrome.runtime.id) });
    if (!check || !check.result) await chrome.scripting.executeScript({ target, files: PAGE_PALETTE_FILES });
    await chrome.scripting.executeScript({ target, func: (c, st) => window.__twPaletteToggle(c, st), args: [css, s] });
  } catch (_) {
    await managerAction({ action: "palette" });
  }
}

// A palette command that needs the Session Manager: bring it up (on `view`) and have it run `action` there.
// (newWorkflow | newTab | search | syncSettings | syncNow | exportAll | palette)
async function managerAction({ action = "", view = "" } = {}) {
  const tab = await focusOrOpenManager(view);
  if (action && tab) await chrome.storage.session.set({ managerAction: { action, tabId: tab.id, at: Date.now() } });
  return true;
}

// ======================= Earlier versions of each workflow (⋯ → History) =======================
// In this browser only, not synced. wfCopies: { [workflowId]: [{ at, takenAt, name, icon, windows }] }, newest first;
// takenAt = when these tabs were changed into something else. One is kept when the tabs change and the newest is at
// least 10 minutes old, or right away when a tab goes that no earlier version has.
const WF_COPY_GAP = 10 * 60e3;
// The last 24 hours: up to 30. Before that: 3 a day, for 30 days. The newest 3 always stay.
function trimCopies(list) {
  const perDay = {};
  return list.filter((c, i) => {
    const t = c.takenAt || c.at || 0, age = Date.now() - t;
    if (i < 3) return true;
    if (age < 864e5) return i < 30;
    const d = new Date(t).toDateString();
    return age < 30 * 864e5 && (perDay[d] = (perDay[d] || 0) + 1) <= 3;
  });
}
const copyOf = wf => ({ at: wf.savedAt || Date.now(), takenAt: Date.now(), name: wf.name, icon: wf.icon,
  // Site icons come from the browser, so they aren't stored again in every version.
  windows: (wf.windows || []).map(w => ({ ...w, tabs: w.tabs.map(t => (/^https?:/i.test(t.url) ? { ...t, favIconUrl: "" } : t)) })) });
// A profile switch swaps all workflows at once: nothing was removed, so no copies.
const switchedProfile = ch => !!ch.profiles && ((ch.profiles.oldValue || {}).active || "default") !== ((ch.profiles.newValue || {}).active || "default");
let copiesQueue = Promise.resolve();
const tabCount = wf => (wf && wf.windows || []).reduce((n, w) => n + (w.tabs || []).length, 0);

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local" || !ch.workflows || switchedProfile(ch)) return;
  const before = ch.workflows.oldValue || {}, after = ch.workflows.newValue || {};
  copiesQueue = copiesQueue.then(() => keepWorkflowCopies(before, after)).catch(() => {});
});

async function keepWorkflowCopies(before, after) {
  const { wfCopies = {} } = await chrome.storage.local.get("wfCopies");
  let changed = false;
  for (const [id, old] of Object.entries(before)) {
    const now = after[id];
    if (!old || !tabCount(old)) continue;
    if (now && tabShape(now.windows) === tabShape(old.windows)) continue;
    const list = wfCopies[id] || [];
    const newest = list[0];
    if (newest && tabShape(newest.windows) === tabShape(old.windows)) continue;
    const urls = x => new Set(tabsOf(x).map(t => t.url));
    const has = urls(now), kept = urls(newest);
    const lost = tabCount(now) < tabCount(old) && [...urls(old)].some(u => !has.has(u) && !kept.has(u));
    if (newest && Date.now() - (newest.takenAt || newest.at) < WF_COPY_GAP && !lost) continue;
    list.unshift(copyOf(old));
    wfCopies[id] = trimCopies(list);
    changed = true;
  }
  // Forget copies of workflows that are gone for more than 30 days.
  for (const id of Object.keys(wfCopies)) {
    if (!after[id] && wfCopies[id][0] && Date.now() - (wfCopies[id][0].takenAt || 0) > 30 * 86400e3) { delete wfCopies[id]; changed = true; }
  }
  if (changed) await chrome.storage.local.set({ wfCopies });
}

// Put a workflow's tabs back to an earlier version (`takenAt` says which). The tabs it has now become a version themselves.
async function restoreWorkflowCopy({ id, takenAt }) {
  const { wfCopies = {} } = await chrome.storage.local.get("wfCopies");
  const copy = (wfCopies[id] || []).find(c => (c.takenAt || c.at) === takenAt);
  const { workflows } = await loadState();
  if (!copy || !workflows[id]) throw new Error("That version isn’t there any more.");
  const windows = JSON.parse(JSON.stringify(copy.windows || []));
  localizeDividers(windows);
  const cur = workflows[id];
  if (tabCount(cur) && tabShape(cur.windows) !== tabShape(wfCopies[id][0].windows)) {
    wfCopies[id] = trimCopies([copyOf(cur), ...wfCopies[id]]);
    await chrome.storage.local.set({ wfCopies });
  }
  cur.windows = windows;
  cur.savedAt = Date.now();
  const live = await liveLayoutFor(id);
  await persist({ workflows });
  if (live) await syncLiveTo(id, windows);
  return tabCount(cur);
}

// ======================= Versions across synced browsers =======================
// Each browser writes its version into the sync file; the newest one also adds its changelog.
// A browser that finds a newer version elsewhere shows an "Update available" screen with what changed.
const MY_VERSION = chrome.runtime.getManifest().version;
let lastRemoteVersions = { devices: {}, notes: null, kicked: {} };

function cmpVersion(a, b) {
  const pa = String(a || "0").split(".").map(Number), pb = String(b || "0").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function browserName() {
  try {
    const brands = (navigator.userAgentData && navigator.userAgentData.brands || []).map(b => b.brand)
      .filter(b => !/not.?a.?brand/i.test(b));
    return brands.find(b => !/^chromium$/i.test(b)) || brands[0] || "Chromium browser";
  } catch (_) { return "Chromium browser"; }
}

let changelogText = null;
async function myChangelog() {
  if (changelogText === null) {
    try { changelogText = await (await fetch(chrome.runtime.getURL("whats-new.md"))).text(); } catch (_) { changelogText = ""; }
  }
  return changelogText;
}

// Browsers removed from sync ("Remove" under Connected browsers): kicked[id] = when. The file keeps the mark
// for a while; the removed browser disconnects itself the next time it syncs.
const KICK_KEEP_MS = 90 * 864e5;
async function kickedList() {
  const { pendingKicks = {}, kickHandledAt = 0 } = await chrome.storage.local.get(["pendingKicks", "kickHandledAt"]);
  const me = await getDeviceId();
  const devices = lastRemoteVersions.devices || {};
  const kicked = {};
  for (const [id, at] of Object.entries({ ...(lastRemoteVersions.kicked || {}), ...pendingKicks })) {
    if (Date.now() - at > KICK_KEEP_MS) continue;
    if (id === me && at <= kickHandledAt) continue;   // an old removal of this browser: it connected again since
    if (id !== me && devices[id] && (devices[id].ackKick || 0) >= at) continue;   // that browser saw it and connected again
    kicked[id] = Math.max(kicked[id] || 0, at);
  }
  return kicked;
}

// Remove another browser from sync (from the Sync page). It's gone from the list right away; the mark
// reaches the synced copy with the next sync.
async function kickDevice({ id }) {
  if (!id || id === await getDeviceId()) throw new Error("Use Disconnect to stop syncing this browser.");
  const { pendingKicks = {}, syncDevices = {} } = await chrome.storage.local.get(["pendingKicks", "syncDevices"]);
  pendingKicks[id] = Date.now();
  const devices = { ...syncDevices };
  delete devices[id];
  delete (lastRemoteVersions.devices || {})[id];
  await chrome.storage.local.set({ pendingKicks, syncDevices: devices });
  return true;
}

// This browser was removed by another one: stop syncing and forget the login, like Disconnect.
const SYNC_LOGIN_RESET = {
  webdav: { webdavUrl: null, webdavUser: null, webdavPass: null, webdavConnected: null, webdavReady: null },
  gist: { gistToken: null, gistVerified: null },
  server: { serverUrl: null }
};
async function wasKicked(remote) {
  const me = await getDeviceId();
  const at = remote && remote.kicked && remote.kicked[me];
  if (!at) return false;
  const { kickHandledAt = 0 } = await chrome.storage.local.get("kickHandledAt");
  if (at <= kickHandledAt) return false;
  const s = await getSettings();
  const method = s.syncMethod;
  await saveSyncFields({ ...(SYNC_LOGIN_RESET[method] || {}), hasPassphrase: null, keySalt: null, syncId: null, passMethod: null });
  await chrome.storage.local.set({ kickHandledAt: at, syncKicked: { at, method } });
  await chrome.storage.local.remove(["multiSyncStatus", "syncDevices"]);
  await setSetting("syncMethod", "off");
  return true;
}

async function addVersionInfo(payload) {
  const me = await getDeviceId();
  const kicked = await kickedList();
  const devices = { ...(lastRemoteVersions.devices || {}) };
  for (const id of Object.keys(kicked)) if (id !== me) delete devices[id];
  const prev = devices[me];
  // "last synced" is refreshed at most every 30 minutes, so an idle sync doesn't upload every time.
  const now = Date.now();
  const { kickHandledAt = 0 } = await chrome.storage.local.get("kickHandledAt");
  devices[me] = prev && prev.version === MY_VERSION && prev.os && now - (prev.seen || 0) < 30 * 60e3 && (prev.ackKick || 0) === kickHandledAt ? prev
    : { version: MY_VERSION, browser: browserName(), os: (navigator.userAgentData && navigator.userAgentData.platform) || "",
        at: (prev && prev.at) || now, seen: now, ...(kickHandledAt ? { ackKick: kickHandledAt } : {}) };
  payload.devices = devices;
  if (Object.keys(kicked).length) payload.kicked = kicked;
  await chrome.storage.local.set({ syncDevices: devices });
  const notes = lastRemoteVersions.notes;
  if (!notes || cmpVersion(MY_VERSION, notes.version) > 0) {
    const text = await myChangelog();
    payload.notes = text ? { version: MY_VERSION, text } : notes || undefined;
  } else payload.notes = notes;
  if (!payload.notes) delete payload.notes;
}

async function checkVersions(remote) {
  lastRemoteVersions = { devices: (remote && remote.devices) || {}, notes: (remote && remote.notes) || null,
                         kicked: (remote && remote.kicked) || {} };
  const me = await getDeviceId();
  // Removals that reached the synced copy don't need to be added by this browser any more.
  const { pendingKicks = null } = await chrome.storage.local.get("pendingKicks");
  if (pendingKicks) {
    const seen = (id, at) => lastRemoteVersions.kicked[id] >= at
      || ((lastRemoteVersions.devices[id] && lastRemoteVersions.devices[id].ackKick) || 0) >= at;
    const left = Object.fromEntries(Object.entries(pendingKicks).filter(([id, at]) => !seen(id, at)));
    if (Object.keys(left).length !== Object.keys(pendingKicks).length) {
      if (Object.keys(left).length) await chrome.storage.local.set({ pendingKicks: left });
      else await chrome.storage.local.remove("pendingKicks");
    }
  }
  let newest = null;
  for (const [id, d] of Object.entries(lastRemoteVersions.devices)) {
    if (id === me || !d || !d.version) continue;
    if (cmpVersion(d.version, MY_VERSION) > 0 && (!newest || cmpVersion(d.version, newest.version) > 0)) newest = d;
  }
  const { updateNotice = null } = await chrome.storage.local.get("updateNotice");
  if (!newest) {
    if (updateNotice) await chrome.storage.local.remove("updateNotice");
    return;
  }
  const notes = lastRemoteVersions.notes && cmpVersion(lastRemoteVersions.notes.version, MY_VERSION) > 0 ? lastRemoteVersions.notes.text : "";
  const next = { mine: MY_VERSION, latest: newest.version, browser: newest.browser || "another browser", notes,
                 dismissed: updateNotice && updateNotice.latest === newest.version ? !!updateNotice.dismissed : false };
  if (scCanon(next) !== scCanon(updateNotice)) await chrome.storage.local.set({ updateNotice: next });
}

// You moved the name with ◀ ▶ on a divider: the other dividers refit too (they wake for a moment and
// go back to sleep). The one you're on refits by itself.
let refitAllTimer = null;
function refitSleepingDividers() {
  clearTimeout(refitAllTimer);
  refitAllTimer = setTimeout(async () => {
    const tabs = await chrome.tabs.query({}).catch(() => []);
    for (const t of tabs) if ((t.url || "").startsWith(DIVIDER_PAGE) && !t.active) chrome.tabs.reload(t.id).catch(() => {});
  }, 1200);
}
