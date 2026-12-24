const ICON_NAMES = Object.keys(ICON_PATHS);
const $ = id => document.getElementById(id);

const els = {
  top: $("top"), logo: $("logo"), status: $("status"), find: $("find"), sheet: $("sheet"), main: $("main"), foot: $("foot")
};

let state = { workflows: {}, activeWorkflowId: null, currentSession: null, openWindows: {} };
let sheetMode = null;        // null | "save" | "edit" | "new2" (new workflow)
let sheetData = {};          // form state for the open sheet

// ---------- helpers ----------
function send(type, payload) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type, payload }, res => resolve(res || { ok: false }));
  });
}

// For changes made with one click: says so if it didn't work.
async function act(type, payload) {
  const r = await send(type, payload);
  if (r.ok) return;
  document.querySelectorAll(".oops").forEach(n => n.remove());
  const n = el("div", { className: "oops", role: "alert", textContent: r.error || "That didn’t work – try again" });
  document.body.append(n);
  setTimeout(() => n.remove(), 4000);
}

const countTabs = (windows = []) => windows.reduce((n, w) => n + (w.tabs ? w.tabs.length : 0), 0);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function timeAgo(ts) {
  if (!ts) return "never";
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return s + "s ago";
  const m = Math.round(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.round(m / 60);
  if (h < 24) return h + "h ago";
  return new Date(ts).toLocaleDateString();
}

function el(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "html") n.innerHTML = v;
    else if (k === "on") for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c != null && c !== false) n.append(c);
  return n;
}

const icon = (name, size) => el("span", { html: svgIcon(name, size), style: "display:contents" });

// ---------- icon picker + name field ----------
// Colour label – same colours as in the Session Manager; shown as a stripe on the workflow's left side.
function colorField(data) {
  const wrap = el("div", { className: "color-row" }, [el("span", { className: "color-label", textContent: "Colour" })]);
  const sw = el("div", { className: "color-swatches" });
  const paint = () => sw.replaceChildren(...WF_COLORS.map(c => el("button", {
    type: "button", className: "cswatch" + ((data.color || "") === c ? " on" : "") + (c ? "" : " none"),
    "data-color": c || null, title: c ? c[0].toUpperCase() + c.slice(1) : "No colour", "aria-label": c || "No colour",
    on: { click: () => { data.color = c; paint(); } } })));
  paint();
  wrap.append(sw);
  return wrap;
}

function nameField(data, placeholder, onEnter) {
  let gridOpen = false;
  const wrap = el("div");
  const pickBtn = el("button", { className: "picker-btn", title: "Choose icon", type: "button" });
  const input = el("input", { type: "text", placeholder, maxLength: 40, value: data.name || "" });
  const grid = el("div", { className: "icon-grid hidden" });

  const paint = () => {
    pickBtn.innerHTML = svgIcon(data.icon, 18);
    pickBtn.classList.toggle("on", gridOpen);
    grid.innerHTML = "";
    for (const name of ICON_NAMES) {
      grid.append(el("button", {
        type: "button", title: name, className: name === data.icon ? "sel" : "",
        html: svgIcon(name, 18),
        on: { click: () => { data.icon = name; gridOpen = false; grid.classList.add("hidden"); paint(); input.focus(); } }
      }));
    }
  };
  pickBtn.addEventListener("click", () => { gridOpen = !gridOpen; grid.classList.toggle("hidden", !gridOpen); paint(); });
  input.addEventListener("input", () => { data.name = input.value; });
  input.addEventListener("keydown", e => { if (e.key === "Enter") onEnter(); });
  paint();

  wrap.append(el("div", { className: "field" }, [pickBtn, input]), grid);
  setTimeout(() => input.focus(), 0);
  return { node: wrap, input };
}

// ---------- sheets ----------
function openSheet(mode, data = {}) {
  sheetMode = mode;
  sheetData = data;
  if (pendingConfirm || reordering) { pendingConfirm = null; reordering = null; render(); }
  renderSheet();
  document.scrollingElement.scrollTop = 0;
}
function closeSheet() { sheetMode = null; sheetData = {}; renderSheet(); if (popupStyle() === "search") render(); }

function sheetHead(title, text, step) {
  return el("div", {}, [
    el("div", { className: "sheet-head" }, [
      el("div", {}, [
        step ? el("div", { className: "step", textContent: step }) : null,
        el("h2", { textContent: title })
      ]),
      el("button", { className: "iconbtn", title: "Cancel", html: svgIcon("close", 16), on: { click: closeSheet } })
    ]),
    text ? el("p", { textContent: text }) : null
  ]);
}

function busy(btn, label = "Working…") { btn.disabled = true; btn.textContent = label; }

function sheetFailed(btn, label, res) {
  btn.disabled = false;
  btn.textContent = label;
  const p = els.sheet.querySelector(".sheet-error") || btn.parentElement.insertAdjacentElement("beforebegin", el("p", { className: "sheet-error", role: "alert" }));
  p.textContent = "That didn’t work: " + (res.error || "try again");
}

function renderSheet() {
  const s = els.sheet;
  s.innerHTML = "";
  s.classList.toggle("hidden", !sheetMode);
  if (!sheetMode) return;

  const openTabs = state.currentSession ? countTabs(state.currentSession.windows) : 0;

  if (sheetMode === "save" || sheetMode === "edit") {
    const isEdit = sheetMode === "edit";
    const submit = async () => {
      const name = (sheetData.name || "").trim();
      if (!name) return f.input.focus();
      if (btn.disabled) return;
      busy(btn);
      let res;
      if (isEdit) res = await send("editWorkflow", { id: sheetData.id, name, icon: sheetData.icon, color: sheetData.color || "" });
      else {
        res = await send("saveAsWorkflow", { name, icon: sheetData.icon });
        if (res.ok && res.result && sheetData.color) await send("editWorkflow", { id: res.result, color: sheetData.color });
      }
      if (!res.ok) return sheetFailed(btn, isEdit ? "Save changes" : "Save workflow", res);
      closeSheet(); load();
    };
    const f = nameField(sheetData, "Workflow name", submit);
    const btn = el("button", { className: "btn primary sm", textContent: isEdit ? "Save changes" : "Save workflow", on: { click: submit } });
    s.append(
      sheetHead(isEdit ? "Edit workflow" : "Save current tabs",
        isEdit ? null : `Saves your ${plural(openTabs, "open tab")} as a new workflow and makes it active.`),
      f.node,
      colorField(sheetData),
      el("div", { className: "sheet-buttons" }, [btn])
    );
    return;
  }

  if (sheetMode === "new2") {
    const create = async () => {
      const name = (sheetData.name || "").trim();
      if (!name) return f.input.focus();
      if (btn.disabled) return;
      busy(btn, "Creating…");
      if (sheetData.saveOpenTabs) {
        // Save the open tabs as this workflow; the tabs stay where they are.
        const res = await send("saveAsWorkflow", { name, icon: sheetData.icon });
        if (!res.ok) return sheetFailed(btn, "Create workflow", res);
        closeSheet(); load();
        return;
      }
      sendAndClose("createWorkflow", { name, icon: sheetData.icon, save: sheetData.save });
    };
    const f = nameField(sheetData, "New workflow name", create);
    const btn = el("button", { className: "btn primary sm", html: svgIcon("plus", 14) + "Create workflow", on: { click: create } });
    s.append(
      sheetHead("New workflow", sheetData.text),
      f.node,
      el("div", { className: "sheet-buttons" }, [btn])
    );
  }
}

// ---------- inline confirmations (kept across re-renders) ----------
let pendingConfirm = null;   // { id, kind: "open" | "pins" | "delete", focused }

// "Save current" / "Save now" turn into "Saved" for a moment. Kept here, not in the button,
// because saving changes storage and the popup redraws right away.
const SAVED_FLASH_MS = 1500;
let savedFlash = null;       // { ok, text }
let savedFlashTimer;
function flashSaved(r) {
  const ok = !!(r.ok && r.result);
  savedFlash = { ok, text: ok ? `Saved ${plural(r.result.tabs, "tab")} to “${r.result.name}”` : "There were no open tabs to save" };
  render();
  clearTimeout(savedFlashTimer);
  savedFlashTimer = setTimeout(() => { savedFlash = null; render(); }, SAVED_FLASH_MS);
}

let settings = { ...DEFAULT_SETTINGS };
try { settings = { ...settings, ...JSON.parse(localStorage.getItem(THEME_CACHE_KEY) || "{}") }; } catch (_) {}
const buttonsUp = () => settings.popupButtons === "top" || (settings.popupButtons !== "bottom" && popupStyle() === "old");
const popupStyle = () => (["tiles", "rail", "search", "old"].includes(settings.popupStyle) ? settings.popupStyle : "list");

// Hand the switch to the background and close the popup right away;
// the background finishes the switch on its own.
function sendAndClose(type, payload) {
  chrome.runtime.sendMessage({ type, payload }, () => void chrome.runtime.lastError);
  setTimeout(() => window.close(), 60);
}

const isOpenWf = wf => openWorkflowIds(state).has(wf.id);      // open in some window
const isCurrent = wf => wf.id === state.activeWorkflowId;       // the one you're in

// Open a workflow, or ask first when that's needed.
function openWorkflow(wf) {
  if (isCurrent(wf)) return;
  if (!isOpenWf(wf)) {
    const notice = switchNotice(state, settings, wf);
    if (settings.confirmSwitch || notice.risky) return askInline(wf.id, "open");
  }
  openNow(wf);
}
function askInline(id, kind) { pendingConfirm = { id, kind }; reordering = null; render(); }

// pinned: what to do with pinned tabs still saved in the workflow ("Keep pinned tabs open" is on).
function openNow(wf, pinned) {
  if (!isOpenWf(wf) && pinned === undefined && settings.keepPinnedTabs && pinnedTabsIn(wf).length) {
    if (settings.pinnedOnOpen === "ask") return askInline(wf.id, "pins");
    pinned = settings.pinnedOnOpen;
  }
  sendAndClose("openWorkflow", { id: wf.id, pinned });
}

function confirmBox(wf) {
  const { kind, problem } = pendingConfirm;
  const cancel = () => { pendingConfirm = null; render(); };
  const button = (text, cls, fn, title) => el("button", { className: "btn sm " + cls, textContent: text, title: title || "", on: { click: fn } });
  const box = (cls, text, buttons) => {
    const node = el("div", { className: "confirm " + cls, role: "alertdialog", "aria-label": text }, [
      el("p", { textContent: problem || text }),
      el("div", { className: "confirm-btns" }, [button("Cancel", "ghost", cancel), ...buttons])
    ]);
    node.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); cancel(); } });
    // Only when the question appears: a redraw (autosave…) must not take the keyboard away from what you're typing.
    if (!pendingConfirm.focused) {
      pendingConfirm.focused = true;
      setTimeout(() => { const b = node.querySelector(".btn:last-child"); if (b && node.isConnected) b.focus(); }, 0);
    }
    return node;
  };

  if (kind === "delete") {
    return box("danger", `Delete “${wf.name}”? Its ${plural(countTabs(wf.windows), "saved tab")} go to the trash. Your open tabs aren’t affected.`, [
      button("Delete", "danger-fill", async () => {
        const r = await send("deleteWorkflow", { id: wf.id });
        if (r.ok) pendingConfirm = null; else if (pendingConfirm) pendingConfirm.problem = "Couldn’t delete it: " + (r.error || "try again");
        load();
      })
    ]);
  }

  if (kind === "pins") {
    const n = pinnedTabsIn(wf).length;
    const pick = how => () => { pendingConfirm = null; openNow(wf, how); };
    return box("", `“${wf.name}” has ${plural(n, "pinned tab")} saved in it. Pinned tabs now stay open across workflows – pin them, open them as normal tabs of this workflow, or remove them from it?`, [
      button("Remove", "", pick("remove"), "Take them out of this workflow"),
      button("Normal tabs", "", pick("unpin"), "Open them unpinned, as part of this workflow"),
      button("Pin", "primary", pick("pin"), "Open them pinned; they stay open when you switch")
    ]);
  }

  const notice = switchNotice(state, settings, wf);
  const buttons = [];
  if (notice.saveAsNew) buttons.push(button("Save first", "", () => openSheet("save", { name: "", icon: "folder" })));
  if (notice.saveId) {
    buttons.push(button("Open anyway", "", () => openNow(wf)));
    buttons.push(button("Save & open", "primary", async e => {
      busy(e.currentTarget, "Saving…");
      const r = await send("saveIntoWorkflow", { id: notice.saveId });
      if (r.ok && r.result) return openNow(wf);
      if (pendingConfirm) pendingConfirm.problem = `Couldn’t save your tabs, so “${wf.name}” wasn’t opened.`;
      render();
    }));
  } else buttons.push(button(notice.risky ? "Open anyway" : "Open", "primary", () => openNow(wf)));
  return box(notice.risky ? "warn" : "", notice.text, buttons);
}

// ---------- workflow "⋯" menu ----------
// It lives next to the list, so a redraw doesn't close it or take its keyboard focus.
let menu = null;             // { id, node }
let reordering = null;       // id of the workflow being moved up / down

function closeMenu() {
  if (!menu) return;
  menu.node.remove();
  document.body.style.minHeight = "";
  menu = null;
  document.querySelectorAll(".more-btn.on").forEach(b => { b.classList.remove("on"); b.setAttribute("aria-expanded", "false"); });
}
document.addEventListener("click", e => { if (menu && !e.target.closest(".pmenu, .more-btn")) closeMenu(); });
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if (menu) { const id = menu.id; closeMenu(); const b = document.querySelector(`.more-btn[data-more="${id}"]`); if (b) b.focus(); }
  else if (reordering) { reordering = null; render(); }
  else if (historyOf) showHistory(null);
  else if (sheetMode) closeSheet();
  else if (popupStyle() === "search" && findInput.value) { findInput.value = ""; picked = -1; render(); findInput.focus(); }
  else return;
  e.preventDefault();
});

function openMenu(btn, wf) {
  const again = menu && menu.id === wf.id;
  closeMenu();
  if (again) return;
  const item = (iconName, label, fn, cls) => el("button", { className: "pmenu-item" + (cls ? " " + cls : ""), role: "menuitem",
    html: svgIcon(iconName, 15) + `<span>${label}</span>`, on: { click: () => { closeMenu(); fn(); } } });
  const sep = () => el("hr");
  const autosave = wf.autosave !== false;
  const node = el("div", { className: "pmenu", role: "menu", "aria-label": wf.name }, [
    isCurrent(wf) ? null : item("arrow", isOpenWf(wf) ? "Show its window" : "Open", () => openWorkflow(wf)),
    popupStyle() === "tiles" && !isCurrent(wf) ? item("list", expanded.has(wf.id) ? "Hide tabs" : "Show tabs", () => toggleTabs(wf.id)) : null,
    el("label", { className: "pmenu-item switch", title: "Changes to your tabs are saved to this workflow while it’s open" }, [
      icon("save", 15), el("span", { textContent: "Autosave" }),
      el("input", { type: "checkbox", checked: autosave, on: { change: e => act("setAutosave", { id: wf.id, value: e.target.checked }) } }),
      el("span", { className: "track" })
    ]),
    isOpenWf(wf) && !isCurrent(wf) && !autosave ? item("save", "Save its tabs now", async () => flashSaved(await send("saveIntoWorkflow", { id: wf.id }))) : null,
    sep(),
    item("history", "History", () => showHistory(wf.id)),
    item("edit", "Edit", () => openSheet("edit", { id: wf.id, name: wf.name, icon: resolveIcon(wf.icon), color: wf.color || "" })),
    item("sort", "Reorder", () => { reordering = wf.id; pendingConfirm = null; folded = true; render(); }),
    item("eye", "Hide from popup", () => act("editWorkflow", { id: wf.id, hidden: true })),
    sep(),
    item("trash", "Delete", () => askInline(wf.id, "delete"), "danger")
  ]);
  document.body.append(node);
  menu = { id: wf.id, node };
  btn.classList.add("on");
  btn.setAttribute("aria-expanded", "true");
  // Below the button; a short popup grows for it (Chrome allows 600 px), otherwise it moves up.
  const r = btn.getBoundingClientRect(), h = node.offsetHeight, y = document.scrollingElement.scrollTop;
  const top = Math.max(8, Math.min(r.bottom + 4, 592 - h));
  node.style.top = top + y + "px";
  node.style.left = Math.max(8, Math.min(r.right - node.offsetWidth, document.body.clientWidth - node.offsetWidth - 8)) + "px";
  document.body.style.minHeight = Math.min(600, top + h + 8) + "px";
  node.addEventListener("keydown", e => {
    const all = [...node.querySelectorAll("button, input")], i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
  });
  node.querySelector("button").focus();
}

// ---------- ⋯ → History (history.js) ----------
let historyOf = null;        // id of the workflow whose history is shown
let historyNote = "";
let backAsk = 0;             // the version you clicked "Go back" on, while the workflow is open: asks once more
function showHistory(id) {
  historyOf = id;
  historyNote = "";
  backAsk = 0;
  if (id) { pendingConfirm = null; reordering = null; if (sheetMode) closeSheet(); }
  render();
  document.scrollingElement.scrollTop = 0;
}
let historyRender = 0;
async function renderHistory(wf) {
  const mine = ++historyRender;
  const { wfCopies = {} } = await chrome.storage.local.get("wfCopies");
  if (mine !== historyRender || historyOf !== wf.id) return;
  const live = isOpenWf(wf) && wf.autosave !== false && settings.autosaveEnabled;
  const list = versionList(wf, wfCopies[wf.id], {
    back: async (v, btn) => {
      if (live && backAsk !== v.at) {
        backAsk = v.at;
        btn.textContent = "Change open tabs?";
        btn.title = "The workflow is open: tabs that weren’t in this version are closed in the browser";
        return;
      }
      const r = await send("restoreWorkflowCopy", { id: wf.id, takenAt: v.at });
      backAsk = 0;
      historyNote = r.ok ? `Back to ${plural(v.tabs.length, "tab")}. You can go back again below.` : r.error || "That didn’t work – try again";
      load();
    },
    add: async t => {
      const r = await send("addTab", { id: wf.id, win: Math.max(0, (wf.windows || []).length - 1), url: t.url, title: t.title, name: t.name, favIconUrl: t.favIconUrl, pinned: t.pinned, section: t.section });
      historyNote = r.ok ? `Put “${t.name || t.title || t.url}” back` : r.error || "That didn’t work – try again";
      load();
    }
  });
  const y = document.scrollingElement.scrollTop;
  els.main.replaceChildren(el("div", { className: "hist" }, [
    el("div", { className: "hist-top" }, [
      el("button", { className: "iconbtn back", title: "Back", "aria-label": "Back", html: svgIcon("chevron", 16), on: { click: () => showHistory(null) } }),
      el("div", { className: "g" }, [el("h2", { textContent: wf.name }), el("div", { className: "meta", textContent: `History, ${plural(countTabs(wf.windows), "tab")} now` })])
    ]),
    historyNote ? el("div", { className: "hist-note", role: "status", textContent: historyNote }) : null,
    list
  ]));
  document.scrollingElement.scrollTop = y;
}

// ---------- tabs of a workflow ----------
const TABS_SHOWN = 7;
const expanded = new Set();          // workflows with their tabs shown (list and tiles)
const inFull = new Set();            // … all of them, not just the first few
let folded = !settings.popupShowTabs;     // side rail: names of all workflows instead of one workflow's tabs
let selected = null;                 // side rail: the workflow on the right
// What you unfolded, for the next time the popup opens (Settings → Popup).
const VIEW_KEY = "popupView";
const keepView = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify({ expanded: [...expanded].slice(-200), folded, selected })); } catch (_) {} };
function toggleTabs(id) { expanded.has(id) ? expanded.delete(id) : expanded.add(id); keepView(); render(); }

function hostOf(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "") : ""; } catch (_) { return ""; }
}
function favicon(url, stored) {
  const none = () => el("span", { className: "fav", html: svgIcon("globe2", 11) });
  const src = /^https?:/i.test(url) ? chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`)
    : stored && /^(https?:|data:)/.test(stored) ? stored : "";
  if (!src) return none();
  const img = el("img", { src, alt: "" });
  img.addEventListener("error", () => img.replaceWith(none()));
  return img;
}

function renderTabs(wf) {
  const ul = el("ul", { className: "tabs" });
  const live = isOpenWf(wf) && wf.autosave !== false && settings.autosaveEnabled;
  const old = popupStyle() === "old";              // all tabs, numbered, in a box that scrolls
  const total = countTabs(wf.windows), all = old || inFull.has(wf.id) || total <= TABS_SHOWN + 1;
  let n = 0;
  (wf.windows || []).forEach((w, wi) => {
    if (wf.windows.length > 1 && (all || n < TABS_SHOWN)) ul.append(el("li", { className: "win", textContent: `Window ${wi + 1}` }));
    w.tabs.forEach((t, ti) => {
      if (++n > TABS_SHOWN && !all) return;
      const label = t.name || t.title || t.url;
      const at = { id: wf.id, win: wi, idx: ti, was: t.url };
      const x = live ? "Close this tab" : "Remove from workflow";
      ul.append(el("li", { title: `${label}\n${t.url}` }, [
        old ? el("span", { className: "num", textContent: n }) : null,
        el("button", { className: "tab", on: { click: () => { send("focusTab", at); window.close(); } } }, [
          favicon(t.url, t.favIconUrl),
          el("span", { className: "t", textContent: label }),
          t.pinned ? icon("pin", 12) : null,
          settings.popupSites && !old ? el("span", { className: "host", textContent: hostOf(t.url) }) : null
        ]),
        el("button", { className: "x", title: x, "aria-label": `${x}: ${label}`, html: svgIcon("close", 12), on: { click: () => act("removeTab", at) } })
      ]));
    });
  });
  if (!total) ul.append(el("li", { className: "win", textContent: "No tabs in this workflow yet" }));
  if (!old && total > TABS_SHOWN + 1) ul.append(el("li", {}, [el("button", { className: "more-tabs" + (all ? " up" : ""), on: { click: () => { all ? inFull.delete(wf.id) : inFull.add(wf.id); render(); } } },
    [icon("chevron", 16), el("span", { textContent: all ? "Show fewer" : `Show ${total - TABS_SHOWN} more tabs` })])]));
  return ul;
}

// ---------- pieces shared by the three styles ----------
function when(ts) {
  if (!ts || Date.now() - ts < 864e5) return timeAgo(ts);
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}
const tabsText = wf => plural(countTabs(wf.windows), "tab");
const openText = wf => (isCurrent(wf) ? "Open now, " : isOpenWf(wf) ? "Open, " : "") + tabsText(wf);
const moreBtn = wf => el("button", { className: "iconbtn more-btn" + (menu && menu.id === wf.id ? " on" : ""), "data-more": wf.id, title: "More", "aria-label": `More for ${wf.name}`,
  "aria-haspopup": "menu", "aria-expanded": String(!!menu && menu.id === wf.id), html: svgIcon("more", 16), on: { click: e => openMenu(e.currentTarget, wf) } });
const foldBtn = (open, fn, what = "tabs") => el("button", { className: "iconbtn fold" + (open ? " up" : ""), title: `${open ? "Hide" : "Show"} ${what}`, "aria-label": `${open ? "Hide" : "Show"} ${what}`,
  "aria-expanded": String(open), html: svgIcon("chevron", 16), on: { click: fn } });
const openTitle = wf => (isOpenWf(wf) ? "Show its window" : settings.switchMode === "windows" ? "Open in a new window" : "Close current tabs and open this workflow");

const saveBtn = (cls = "btn primary save") => (savedFlash
  ? el("button", { className: cls, title: savedFlash.text, "aria-live": "polite", html: svgIcon(savedFlash.ok ? "check" : "close", 15) + (savedFlash.ok ? "Saved" : "Nothing to save") })
  : el("button", { className: cls, html: svgIcon("save", 15) + "Save current", on: { click: saveCurrent },
      title: state.workflows[state.activeWorkflowId] ? `Save your open tabs into “${state.workflows[state.activeWorkflowId].name}” now` : "Save your open tabs as a new workflow" }));
const dividerBtn = label => (settings.popupDivider ? el("button", { className: "btn divider" + (label ? "" : " square"), title: "Insert a divider tab after this tab" + (dividerKey ? ` (${dividerKey})` : ""),
  "aria-label": "Insert a divider tab", html: svgIcon("divider", 15) + (label || ""), on: { click: async () => { await send("insertDividerTab"); window.close(); } } }) : null);
const newBtn = (cls, label) => el("button", { className: cls, html: svgIcon("plus", 16) + (label ? `<span>${label}</span>` : ""), title: "New workflow", "aria-label": "New workflow", on: { click: newWorkflow } });

// Reorder mode: move up / down until "Done".
function reorderBar(wf) {
  const visible = Object.values(state.workflows).filter(w => !w.hidden).sort(workflowOrder);
  const pos = visible.findIndex(w => w.id === wf.id);
  const move = (dir, label, off) => el("button", { className: "iconbtn" + (dir < 0 ? " up" : ""), title: label, "aria-label": label, html: svgIcon("chevron", 16), disabled: off,
    on: { click: () => act("reorderWorkflow", { id: wf.id, dir, visibleOnly: true }) } });
  return el("div", { className: "reorder-bar" }, [
    el("span", { className: "g", textContent: "Move this workflow" }), move(-1, "Move up", pos <= 0), move(1, "Move down", pos >= visible.length - 1),
    el("button", { className: "btn sm primary", textContent: "Done", on: { click: () => { reordering = null; render(); } } })
  ]);
}
// The question or the reorder buttons of a workflow, if any.
const extra = wf => (pendingConfirm && pendingConfirm.id === wf.id ? confirmBox(wf) : reordering === wf.id ? reorderBar(wf) : null);

// ---------- 1. Compact list ----------
function drawList(list) {
  return [el("ul", { className: "rows" }, list.map(wf => {
    const cur = isCurrent(wf), open = expanded.has(wf.id);
    const main = [el("span", { className: "tile", html: svgIcon(resolveIcon(wf.icon), 16) }), el("span", { className: "name", textContent: wf.name }),
      el("span", { className: "meta", textContent: openText(wf) }), cur ? null : el("span", { className: "go", html: (isOpenWf(wf) ? "Show" : "Open") + svgIcon("arrow", 13) })];
    return el("li", { className: "wf" + (cur ? " now" : "") + (reordering === wf.id ? " moving" : ""), "data-id": wf.id, "data-color": wf.color || null }, [
      el("div", { className: "row" }, [
        cur ? el("div", { className: "row-main" }, main) : el("button", { className: "row-main", title: openTitle(wf), on: { click: () => openWorkflow(wf) } }, main),
        foldBtn(open, () => toggleTabs(wf.id)), moreBtn(wf)
      ]),
      extra(wf), open ? renderTabs(wf) : null
    ]);
  }))];
}

// ---------- 2. Bright panel and tiles ----------
function autosaveSwitch(wf) {
  return el("label", { className: "switch", title: "Changes to your tabs are saved to this workflow while it’s open" }, [
    el("input", { type: "checkbox", checked: wf.autosave !== false, on: { change: e => act("setAutosave", { id: wf.id, value: e.target.checked }) } }),
    el("span", { className: "track" }), el("span", { textContent: "Autosave" })
  ]);
}
function drawTiles(list) {
  const panel = wf => {
    const open = expanded.has(wf.id), tabs = open ? renderTabs(wf) : null;
    const foot = el("div", { className: "panel-foot" }, [saveBtn(), dividerBtn("Divider"), el("span", { className: "g" }), autosaveSwitch(wf)]);
    return el("section", { className: "panel", "data-id": wf.id, "data-color": wf.color || null }, [
      el("div", { className: "panel-head" }, [el("span", { className: "sq" }), el("h2", { textContent: wf.name }), moreBtn(wf), foldBtn(open, () => toggleTabs(wf.id))]),
      el("div", { className: "meta" }, [el("b", { textContent: "Open now" }), `, ${tabsText(wf)}, saved ${when(wf.savedAt)}`]),
      extra(wf), ...(buttonsUp() ? [foot, tabs] : [tabs, foot])
    ]);
  };
  const tile = wf => {
    const big = extra(wf), open = expanded.has(wf.id);
    const hosts = new Map((wf.windows || []).flatMap(w => w.tabs).filter(t => hostOf(t.url)).map(t => [hostOf(t.url), t]));
    return el("article", { className: "tl" + (big || open ? " wide" : ""), "data-id": wf.id, "data-color": wf.color || null }, [
      el("button", { className: "tl-main", title: openTitle(wf), "aria-label": `Open ${wf.name}`, on: { click: () => openWorkflow(wf) } }, [
        el("span", { className: "sq" }), el("span", { className: "name", textContent: wf.name }),
        el("span", { className: "meta", textContent: isOpenWf(wf) ? openText(wf) : `${tabsText(wf)}, ${when(wf.savedAt)}` }),
        settings.popupSites ? el("span", { className: "strip" }, [...hosts.values()].slice(0, 5).map(t => favicon(t.url, t.favIconUrl))) : null
      ]),
      moreBtn(wf), big, open ? renderTabs(wf) : null
    ]);
  };
  const cur = reordering ? null : list.find(isCurrent);
  const nowhere = !state.workflows[state.activeWorkflowId];
  const out = [nowhere ? el("section", { className: "panel none" }, [
      el("div", { className: "panel-head" }, [el("h2", { textContent: "Not in a workflow" })]),
      el("div", { className: "meta", textContent: `Save your ${plural(openTabsN(), "open tab")} as a new workflow` }),
      el("div", { className: "panel-foot" }, [saveBtn(), dividerBtn("Divider")])
    ]) : null];
  const grid = el("div", { className: "grid" }, list.map(wf => (wf === cur ? panel(wf) : tile(wf))));
  if (!cur && !nowhere) out.push(el("div", { className: "solo-foot" }, [saveBtn(), dividerBtn("Divider")]));       // the one you're in is hidden, or you're reordering
  const add = newBtn("tl new" + (buttonsUp() ? " wide" : ""), "New workflow");
  if (!buttonsUp()) grid.append(add); else if (cur) grid.firstChild.after(add); else grid.prepend(add);
  out.push(grid);
  return out;
}

// ---------- 3. Side rail ----------
function drawRail(list) {
  if (!list.some(w => w.id === selected)) selected = (list.find(isCurrent) || list[0] || {}).id || null;
  const names = folded || !selected;
  const wf = state.workflows[selected];
  const chip = w => el("button", { className: "chip" + (!names && w.id === selected ? " sel" : ""), title: w.name, "aria-label": `Show the tabs of ${w.name}`, "aria-pressed": String(!names && w.id === selected),
    "data-id": w.id, "data-color": w.color || null, html: svgIcon(resolveIcon(w.icon), 18) + (isOpenWf(w) ? "<i></i>" : ""), on: { click: () => { selected = w.id; folded = false; keepView(); render(); } } });
  const sub = w => el("div", { className: "meta" }, [isCurrent(w) ? el("i", { className: "dot" }) : null, isOpenWf(w) ? openText(w) : `${tabsText(w)}, ${when(w.savedAt)}`]);
  const tools = el("div", { className: "rail-tools" }, [managerBtn, themeBtn]);
  const buttons = open => el("div", { className: "pane-foot" }, open
    ? [el("button", { className: "btn primary save", html: `<span>${isOpenWf(open) ? "Show its window" : "Open workflow"}</span>` + svgIcon("arrow", 15), title: openTitle(open), on: { click: () => openWorkflow(open) } })]
    : [saveBtn(), dividerBtn()]);
  if (names) {
    // One line per workflow, next to its icon.
    return [el("div", { className: "rail names" }, [
      el("div", { className: "lines" }, [
        ...list.flatMap(w => [chip(w), el("div", { className: "line", "data-id": w.id }, [
          el("div", { className: "line-row" }, [el("div", { className: "g" }, [el("div", { className: "name", textContent: w.name }), sub(w)]),
            isCurrent(w) ? null : el("button", { className: "btn sm", textContent: isOpenWf(w) ? "Show" : "Open", title: openTitle(w), on: { click: () => openWorkflow(w) } }), moreBtn(w)]),
          extra(w)])]),
        newBtn("chip add"), el("button", { className: "line add-line", textContent: "New workflow", on: { click: newWorkflow } })
      ]), tools, buttons()
    ])];
  }
  return [el("div", { className: "rail" }, [
    el("div", { className: "chips" }, [...list.map(chip), newBtn("chip add")]),
    el("div", { className: "pane" }, [
      el("div", { className: "line-row" }, [el("div", { className: "g" }, [el("h2", { textContent: wf.name }), sub(wf)]), moreBtn(wf), foldBtn(true, () => { folded = true; keepView(); render(); })]),
      extra(wf), renderTabs(wf)
    ]), tools, buttons(isCurrent(wf) ? null : wf)
  ])];
}

// ---------- 5. Old (the popup before 1.0.9) ----------
function drawOld(list) {
  return [el("div", { className: "section-title" }, [el("span", { textContent: "Workflows" }), el("span", { textContent: list.length || "" })]),
    el("ul", { className: "cards" }, list.map(wf => {
      const cur = isCurrent(wf), live = isOpenWf(wf), open = expanded.has(wf.id), windows = (wf.windows || []).length;
      return el("li", { className: "item" + (cur ? " now" : live ? " elsewhere" : "") + (reordering === wf.id ? " moving" : ""), "data-id": wf.id, "data-color": wf.color || null }, [
        el("div", { className: "item-head" }, [
          el("span", { className: "tile", html: svgIcon(resolveIcon(wf.icon), 18) }),
          el("div", { className: "g" }, [el("div", { className: "name", textContent: wf.name }),
            el("div", { className: "meta", textContent: `${tabsText(wf)}${windows > 1 ? ` · ${plural(windows, "window")}` : ""} · saved ${timeAgo(wf.savedAt)}` })]),
          cur ? el("span", { className: "current", textContent: "Open now" })
            : el("button", { className: "btn sm", title: openTitle(wf), "aria-label": `${live ? "Show" : "Open"} ${wf.name}`, html: (live ? "Show" : "Open") + svgIcon("arrow", 13), on: { click: () => openWorkflow(wf) } })
        ]),
        pendingConfirm && pendingConfirm.id === wf.id ? confirmBox(wf) : null,
        reordering === wf.id ? reorderBar(wf) : el("div", { className: "item-foot" }, [
          autosaveSwitch(wf), el("span", { className: "g" }),
          live && wf.autosave === false ? el("button", { className: "iconbtn", title: "Save its open tabs now", "aria-label": `Save the open tabs of ${wf.name} now`, html: svgIcon("save", 15),
            on: { click: async () => flashSaved(await send("saveIntoWorkflow", { id: wf.id })) } }) : null,
          foldBtn(open, () => toggleTabs(wf.id)), moreBtn(wf)
        ]),
        open ? renderTabs(wf) : null
      ]);
    }))];
}

// ---------- 4. Search first ----------
const HITS_SHOWN = 40;
let picked = -1;             // the line chosen with the arrow keys
const words = () => findInput.value.toLowerCase().split(/\s+/).filter(Boolean);
const findInput = el("input", { type: "text", placeholder: "Find a tab or workflow", "aria-label": "Find a tab or workflow", autocomplete: "off", spellcheck: false,
  role: "combobox", "aria-expanded": "true", "aria-controls": "main", on: {
    input: () => { picked = words().length ? 0 : -1; pendingConfirm = null; reordering = null; render(); document.scrollingElement.scrollTop = 0; },
    keydown: e => {
      const lines = [...els.main.querySelectorAll("[data-pick]")];
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        picked = e.key === "ArrowDown" ? Math.min(picked + 1, lines.length - 1) : Math.max(picked - 1, 0);
        markPicked(true);
      } else if (e.key === "Enter") { if (lines[picked]) lines[picked].click(); }
      else if (/^[1-9]$/.test(e.key) && !findInput.value) {
        const b = els.main.querySelector(`[data-key="${e.key}"]`);
        if (!b) return;                  // no workflow with that number: it's the start of a search
        b.click();
      } else return;
      e.preventDefault();
    }
  } });
function markPicked(scroll) {
  const lines = [...els.main.querySelectorAll("[data-pick]")];
  picked = Math.min(picked, lines.length - 1);
  lines.forEach((n, i) => {
    n.id = "pick" + i;
    n.closest(".row, .hit").classList.toggle("sel", i === picked);
    if (i === picked && scroll) n.scrollIntoView({ block: "nearest" });
  });
  if (picked >= 0) findInput.setAttribute("aria-activedescendant", "pick" + picked); else findInput.removeAttribute("aria-activedescendant");
}
// The text with the words you typed marked.
function marked(text, q) {
  const low = text.toLowerCase(), on = new Array(text.length).fill(false);
  if (low.length === text.length) for (const w of q) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  const out = [];
  for (let i = 0, j; i < text.length; i = j) {
    for (j = i + 1; j < text.length && on[j] === on[i]; j++);
    out.push(on[i] ? el("mark", { textContent: text.slice(i, j) }) : text.slice(i, j));
  }
  return out;
}
function drawHits(list, q) {
  const has = text => q.every(w => text.toLowerCase().includes(w));
  const hit = (pic, text, side, fn, color) => el("button", { className: "hit", "data-pick": "", "data-color": color || null, on: { click: fn } },
    [pic, el("span", { className: "g", title: text }, marked(text, q)), el("span", { className: "meta", textContent: side })]);
  const flows = list.filter(w => has(w.name)).map(w => ({ wf: w, node: () => hit(el("span", { className: "wi", html: svgIcon(resolveIcon(w.icon), 16) }), w.name, openText(w),
    () => (isCurrent(w) ? (findInput.value = "", render()) : (findInput.value = "", openWorkflow(w))), w.color) }));
  const tabs = list.flatMap(wf => (wf.windows || []).flatMap((w, win) => w.tabs.map((t, idx) => ({ wf, t, win, idx, label: t.name || t.title || t.url }))))
    .filter(x => has(`${x.label} ${x.t.title || ""} ${x.t.url}`));
  // Tabs with the words in their name come before those that only have them in the address.
  tabs.sort((a, b) => has(b.label) - has(a.label));
  const group = (title, items) => (items.length ? [el("div", { className: "sec", textContent: title }), ...items.slice(0, HITS_SHOWN).map(x => x.node()),
    items.length > HITS_SHOWN ? el("div", { className: "sec", textContent: `${items.length - HITS_SHOWN} more. Type more to narrow it down.` }) : null] : []);
  for (const x of tabs) x.node = () => hit(favicon(x.t.url, x.t.favIconUrl), x.label, isCurrent(x.wf) ? "Go to tab" : x.wf.name,
    () => { send("focusTab", { id: x.wf.id, win: x.win, idx: x.idx, was: x.t.url }); window.close(); });
  const cur = state.workflows[state.activeWorkflowId];
  const out = [...group("Workflows", flows), ...group(`Open now, in ${cur ? cur.name : ""}`, tabs.filter(x => isCurrent(x.wf))),
    ...group(cur ? "Other workflows" : "Tabs", tabs.filter(x => !isCurrent(x.wf)))];
  return [el("div", { className: "hits" }, out.length ? out : [el("div", { className: "empty", textContent: "No tab or workflow with that name." })])];
}
function drawSearch(list) {
  const q = words();
  if (q.length) return drawHits(list, q);
  return [el("ul", { className: "rows" }, list.map((wf, i) => {
    const cur = isCurrent(wf), open = expanded.has(wf.id);
    const main = [el("span", { className: "wi", html: svgIcon(resolveIcon(wf.icon), 18) }), el("span", { className: "name", textContent: wf.name }),
      el("span", { className: "meta" }, [isOpenWf(wf) ? el("i", { className: "dot" + (settings.autosaveEnabled && wf.autosave !== false ? "" : " off") }) : null, isOpenWf(wf) ? `Open, ${tabsText(wf)}` : tabsText(wf)]),
      cur || i > 8 ? null : el("kbd", { className: "key", textContent: i + 1 })];
    return el("li", { className: "wf" + (cur ? " now" : "") + (reordering === wf.id ? " moving" : ""), "data-id": wf.id, "data-color": wf.color || null }, [
      el("div", { className: "row" }, [
        cur ? el("div", { className: "row-main", title: els.status.textContent }, main)
          : el("button", { className: "row-main", title: openTitle(wf), "data-pick": "", "data-key": i < 9 ? i + 1 : null, on: { click: () => openWorkflow(wf) } }, main),
        foldBtn(open, () => toggleTabs(wf.id)), moreBtn(wf)
      ]),
      extra(wf), open ? renderTabs(wf) : null
    ]);
  }))];
}

// ---------- drawing ----------
const openTabsN = () => (state.currentSession ? countTabs(state.currentSession.windows) : 0);
let dividerKey = "";         // the shortcut the browser really uses for the divider

function drawStatus(list) {
  const cur = state.workflows[state.activeWorkflowId];
  // Green only when your tabs really are being autosaved: not when autosave is paused everywhere,
  // or turned off for the workflow you're in (then it only changes when you press save).
  const on = settings.autosaveEnabled && !(cur && cur.autosave === false);
  const text = !settings.autosaveEnabled ? "Autosave paused – turn it on in Settings"
    : !on ? `Autosave off, saved ${when(cur.savedAt)}`
    : popupStyle() === "tiles" ? plural(list.length, "workflow")
    : state.currentSession ? `Autosaved, ${plural(openTabsN(), "tab")}${popupStyle() === "old" ? ", " + timeAgo(state.currentSession.savedAt) : ""}` : "Not saved yet";
  els.status.replaceChildren(...(on && popupStyle() === "tiles" ? [] : [el("span", { className: "dot" + (on ? "" : " off") })]), text);
  els.status.title = state.currentSession && on ? `Saved ${timeAgo(state.currentSession.savedAt)}` : text;
}

// Which control has the keyboard, so it still has it after a redraw.
const controlKey = n => { const w = n.closest("[data-id]"); return `${w ? w.dataset.id : ""}|${n.className.replace(/ (up|on|sel)\b/g, "")}|${n.getAttribute("aria-label") || ""}`; };

function render() {
  const style = popupStyle();
  document.body.dataset.popup = style;
  document.documentElement.style.setProperty("--popup-w", (Number(settings.popupWidth) || DEFAULT_SETTINGS.popupWidth) + "px");
  let list = Object.values(state.workflows).filter(w => !w.hidden).sort(workflowOrder);
  if (reordering && !list.some(w => w.id === reordering)) reordering = null;
  if (menu && !list.some(w => w.id === menu.id)) closeMenu();
  if (historyOf && !state.workflows[historyOf]) historyOf = null;
  // While reordering you see the real order.
  if ((settings.popupOpenFirst || style === "tiles") && !reordering) list = [...list.filter(isCurrent), ...list.filter(w => !isCurrent(w))];
  drawStatus(list);

  const rail = style === "rail" && !historyOf, find = style === "search" && !historyOf;
  els.top.classList.toggle("hidden", rail || find);
  els.find.classList.toggle("hidden", !find);
  els.main.classList.toggle("hidden", false);
  const place = find ? els.find : $("topRight");
  if (!rail && managerBtn.parentElement !== place) place.append(managerBtn, themeBtn);
  els.foot.classList.toggle("hidden", !["list", "search", "old"].includes(style) || !!historyOf);
  if (historyOf) return renderHistory(state.workflows[historyOf]);
  const up = buttonsUp();
  document.body.classList.toggle("buttons-up", up);
  if (up !== (els.foot.nextElementSibling === els.sheet)) up ? els.sheet.before(els.foot) : els.main.after(els.foot);
  if (style === "list" || style === "old") els.foot.replaceChildren(...[newBtn("btn primary", "New"), saveBtn("btn save"), dividerBtn()].filter(Boolean));
  if (find) els.foot.replaceChildren(...[newBtn("btn ghost", "New"), saveBtn("btn ghost save"), dividerBtn("Divider")].filter(Boolean));

  // Everything is rebuilt on every change (a tab loading, autosave…): keep the scroll places and the keyboard focus.
  const scrollers = [".chips", ".pane", ".lines"];
  const places = scrollers.map(s => { const n = els.main.querySelector(s); return n ? n.scrollTop : 0; });
  const lists = [...els.main.querySelectorAll(".item .tabs")].filter(n => n.scrollTop).map(n => [n.closest("[data-id]").dataset.id, n.scrollTop]);
  const y = document.scrollingElement.scrollTop;
  const had = els.main.contains(document.activeElement) ? controlKey(document.activeElement) : null;
  const hiddenN = Object.values(state.workflows).length - list.length;
  const empty = list.length ? null : el("div", { className: "empty", textContent: hiddenN
    ? "All your workflows are hidden. Show them again in Settings → Popup."
    : "No workflows yet. Save your current tabs or create a new workflow to get started." });
  els.main.replaceChildren(...[style !== "rail" ? empty : null, ...(style === "tiles" ? drawTiles : style === "rail" ? drawRail : find ? drawSearch : style === "old" ? drawOld : drawList)(list)].filter(Boolean));
  scrollers.forEach((s, i) => { const n = places[i] && els.main.querySelector(s); if (n) n.scrollTop = places[i]; });
  for (const [id, top] of lists) { const n = els.main.querySelector(`[data-id="${id}"] .tabs`); if (n) n.scrollTop = top; }
  document.scrollingElement.scrollTop = y;
  if (had) { const n = [...els.main.querySelectorAll("button, input")].find(b => controlKey(b) === had); if (n) n.focus({ preventScroll: true }); }
  if (!find) return;
  markPicked();
  // The cursor is always in the search field, unless you're using something else (or it's the preview in Settings).
  if (document.activeElement === document.body && window.top === window) findInput.focus({ preventScroll: true });
}

let shownTabsOnce = false;
async function load() {
  const data = await chrome.storage.local.get(["workflows", "activeWorkflowId", "currentSession", "openWindows"]);
  state = { workflows: data.workflows || {}, activeWorkflowId: data.activeWorkflowId || null,
            currentSession: data.currentSession || null, openWindows: data.openWindows || {} };
  if (!shownTabsOnce) {
    shownTabsOnce = true;
    settings = await getSettings();
    let view = {};
    if (settings.popupRemember) try { view = JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; } catch (_) {}
    for (const id of view.expanded || []) expanded.add(id);
    folded = !settings.popupShowTabs && view.folded !== false;
    if (!settings.popupShowTabs) selected = view.selected || null;
    if (settings.popupShowTabs && state.activeWorkflowId) expanded.add(state.activeWorkflowId);
  }
  render();
}

// ---------- actions ----------
// "New workflow" goes straight to naming it – nothing to answer first.
function newWorkflow() {
  const active = state.workflows[state.activeWorkflowId];
  let save, text;
  if (settings.switchMode === "windows") {
    save = { mode: "none" };
    text = "It opens in a new window with one empty tab. Your current workflow stays open.";
  } else if (active && active.autosave !== false && settings.autosaveEnabled) {
    save = { mode: "active" };
    text = `Your tabs stay saved in “${active.name}”. They close and you start with one empty tab.`;
  } else if (active) {
    save = { mode: "none" };       // autosave off: that workflow stays as you last saved it
    text = `“${active.name}” stays as you last saved it. Your tabs close and you start with one empty tab.`;
  } else {
    // No workflow open: the tabs you have open simply become the new workflow (nothing closes).
    openSheet("new2", { name: "", icon: "folder", saveOpenTabs: true, text: "Your open tabs will be saved in this new workflow." });
    return;
  }
  openSheet("new2", { name: "", icon: "folder", save, text });
}
// "Save current": save the open tabs into the workflow you're in. Not in a workflow: save them as a new one.
async function saveCurrent() {
  if (!state.workflows[state.activeWorkflowId]) return openSheet("save", { name: "", icon: "folder" });
  flashSaved(await send("saveCurrent"));
}

// ---------- static UI ----------
els.logo.innerHTML = svgIcon("layers", 18);
const managerBtn = el("button", { className: "iconbtn", title: "Open Session Manager", "aria-label": "Open Session Manager", html: svgIcon("dashboard", 16),
  on: { click: () => { send("openManager", {}); window.close(); } } });
const themeBtn = themeToggle();
$("topRight").append(managerBtn, themeBtn);
els.find.append(icon("search", 18), findInput);

onSettings(s => {
  // Turned on or off while the popup shows (the preview in Settings).
  if (s.popupShowTabs !== settings.popupShowTabs) {
    folded = !s.popupShowTabs;
    if (state.activeWorkflowId) s.popupShowTabs ? expanded.add(state.activeWorkflowId) : expanded.delete(state.activeWorkflowId);
  }
  settings = s;
  render();
});
if (chrome.commands) chrome.commands.getAll().then(all => {
  const c = all.find(x => x.name === "insert-divider");
  if (c && c.shortcut) { dividerKey = c.shortcut; render(); }
}).catch(() => {});

chrome.storage.onChanged.addListener((changes, area) => { if (area === "local") load(); });
load();
