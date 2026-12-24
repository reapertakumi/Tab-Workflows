// Command palette: Ctrl+K in the Session Manager, and Ctrl+Shift+K on any website (page-palette.js shows it
// in a shadow root on top of the page). Needs icons.js (svgIcon, resolveIcon) and a send(type, payload).
// Top-level names are `var`s: on a website this file can be injected again into the same page.
//
// openPalette({
//   style,                                              // "classic" | "preview" | "side" (Settings → Appearance)
//   actions: [{ icon, title, sub?, keywords?, key?, run }],   // commands (key: its shortcut, not shown in Classic)
//   openWorkflow(wf),                                   // how a workflow is opened / switched to
//   onClose(),                                          // called when the palette closes (Esc, click outside, run)
//   mount,                                              // where it goes (default: document.body)
//   send                                                // message to the background (default: the page's send)
// })

var paletteEl = null;
var paletteOnClose = null;

// Preview: what a command does. Side panel: the commands that are buttons, with their short names.
var PALETTE_ABOUT = {
  "Open Session Manager": "Shows all your workflows in a tab.",
  "New workflow": "Starts an empty workflow, or one with the tabs you have open.",
  "New tab…": "Saves a link without opening it.",
  "Undo last change": "Takes back the last thing you changed. History lists the older ones.",
  "Search the board": "Finds workflows and tabs, and shows only those on the board.",
  "Layout: Board": "Columns that resize with the window.",
  "Layout: List": "One column.",
  "Layout: Canvas": "Drag workflows anywhere.",
  "History & trash": "Undo changes, and bring back deleted workflows and tabs.",
  "Settings": "Appearance, saving, switching, backups and sync.",
  "Sync settings": "Choose how your browsers stay in sync.",
  "Sync now": "Syncs with your other browsers right away.",
  "Switch theme": "Goes from system to light to dark.",
  "Back up now": "Saves a copy of all your workflows. Settings → Backups lists them.",
  "Export all workflows": "Saves all your workflows to a file."
};
var PALETTE_BUTTONS = [["New workflow", "New"], ["Undo last change", "Undo"], ["Back up now", "Back up"], ["Sync now", "Sync"],
  ["History & trash", "History"], ["Switch theme", "Theme"], ["Settings", "Settings"]];

function closePalette() {
  if (paletteEl) { paletteEl.remove(); paletteEl = null; }
  const fn = paletteOnClose;
  paletteOnClose = null;
  if (fn) try { fn(); } catch (e) { console.error(e); }
}

let paletteOpening = false;       // still reading: pressing the shortcut twice must not open two
async function openPalette(opts = {}) {
  if (paletteEl) { paletteEl.querySelector("input").focus(); return; }
  if (paletteOpening) return;
  paletteOpening = true;
  paletteOnClose = opts.onClose || null;
  const style = ["preview", "side"].includes(opts.style) ? opts.style : "classic", modern = style !== "classic";
  const sendMsg = opts.send || ((type, payload) => send(type, payload));
  const { workflows = {}, looseTabs = [], activeWorkflowId = null, openWindows = {} } =
    await chrome.storage.local.get(["workflows", "looseTabs", "activeWorkflowId", "openWindows"]).finally(() => { paletteOpening = false; });
  if (opts.mount && !opts.mount.isConnected) return;        // closed again meanwhile
  const list = Object.values(workflows).sort(workflowOrder);
  const openIds = new Set(Object.values(openWindows || {}));
  if (activeWorkflowId) openIds.add(activeWorkflowId);

  const fav = url => /^https?:/i.test(url)
    ? opts.pageIcons ? `<img data-fav="${encodeURIComponent(url)}" alt="">` : `<img src="${chrome.runtime.getURL("/_favicon/?pageUrl=" + encodeURIComponent(url) + "&size=32")}" alt="">`
    : svgIcon("globe2", 15);
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return u; } };
  const done = () => closePalette();

  // ---- everything you can pick ----
  const groups = [];
  groups.push({ name: modern ? "Commands" : "Actions", items: (opts.actions || []).map(a => ({ ...a, iconHtml: svgIcon(a.icon || "arrow", 16), ...(modern ? { sub: a.key || a.sub } : {}) })) });
  groups.push({ name: "Workflows", items: list.map(wf => {
    const n = (wf.windows || []).reduce((k, w) => k + w.tabs.length, 0);
    const isOpen = openIds.has(wf.id);
    return {
      wf, isOpen, short: wf.id === activeWorkflowId ? "Open now" : isOpen ? "Open" : `${n} tab${n === 1 ? "" : "s"}`,
      iconHtml: svgIcon(resolveIcon(wf.icon), 16), color: wf.color,
      title: wf.name,
      sub: `${n} tab${n === 1 ? "" : "s"}${isOpen ? (wf.id === activeWorkflowId ? " · you’re here" : " · open") : ""}${wf.tags && wf.tags.length ? " · #" + wf.tags.join(" #") : ""}`,
      keywords: "open switch workflow " + (wf.note || ""),
      hint: wf.id === activeWorkflowId ? "" : isOpen ? "Show" : "Open",
      run: () => { closePalette(); opts.openWorkflow ? opts.openWorkflow(wf) : sendMsg("openWorkflow", { id: wf.id }); }
    };
  }) });
  const tabItems = [];
  const addTabs = (wf, name) => (wf.windows || []).forEach((w, wi) => w.tabs.forEach((t, ti) => tabItems.push({
    tab: t, of: wf, short: name,
    iconHtml: fav(t.url),
    title: t.name || t.title || t.url,
    sub: `${name} · ${host(t.url)}`,
    keywords: t.url,
    run: async () => { await sendMsg("focusTab", { id: wf.id, win: wi, idx: ti, was: t.url }); done(); }
  })));
  list.forEach(wf => addTabs(wf, wf.name));
  addTabs({ id: "__loose", windows: [{ tabs: looseTabs }] }, "Unsorted tabs");
  groups.push({ name: "Tabs", items: tabItems, onlyWhenSearching: true });
  if (modern) groups.unshift(groups.splice(1, 1)[0]);      // workflows first

  // ---- UI ----
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = style === "side" ? "Search" : "Search tabs and workflows, or type a command…";
  input.setAttribute("aria-label", "Command palette");
  const results = document.createElement("div");
  results.className = "palette-results";
  results.setAttribute("role", "listbox");
  const box = document.createElement("div");
  box.className = "palette" + (modern ? " modern " + (style === "side" ? "side" : "with-pane") : "");
  box.setAttribute("role", "dialog");
  box.innerHTML = `<div class="palette-input">${svgIcon("search", 17)}</div>`;
  box.querySelector(".palette-input").append(input, Object.assign(document.createElement("kbd"), { textContent: "Esc" }));
  const pane = document.createElement("div");       // Preview: the selected item
  pane.className = "palette-pane";
  if (style === "preview") {
    const main = document.createElement("div");
    main.className = "palette-main";
    main.append(results, pane);
    box.append(main);
  } else box.append(results);
  if (style === "side") box.append(commandButtons());
  const foot = document.createElement("div");
  foot.className = "palette-foot";
  foot.innerHTML = "<span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span>";
  if (style === "side") foot.innerHTML = "<span><kbd>→</kbd> show tabs</span><span><kbd>Enter</kbd> open</span>";
  box.append(foot);
  paletteEl = document.createElement("div");
  paletteEl.className = "palette-backdrop" + (style === "side" ? " side" : "");
  paletteEl.append(box);
  paletteEl.addEventListener("mousedown", e => { if (e.target === paletteEl) closePalette(); });
  (opts.mount || document.body).append(paletteEl);

  let flat = [];
  let active = 0;
  const unfolded = new Set();      // Side panel: workflows whose tabs are shown
  let allCommands = false;         // Side panel: "All" lists every command

  function commandButtons() {
    const bar = document.createElement("div");
    bar.className = "palette-buttons";
    const add = (icon, label, title, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.title = title;
      b.innerHTML = svgIcon(icon, 18) + "<span></span>";
      b.lastChild.textContent = label;
      b.addEventListener("mousedown", e => e.preventDefault());      // the search field keeps the keyboard
      b.addEventListener("click", () => fn(b));
      bar.append(b);
    };
    for (const [title, label] of PALETTE_BUTTONS) {
      const a = (opts.actions || []).find(x => x.title === title);
      if (a) add(a.icon, label, title, () => runItem(a));
    }
    add("more", "All", "All commands", b => {
      allCommands = !allCommands;
      b.classList.toggle("on", allCommands);
      b.setAttribute("aria-pressed", String(allCommands));
      input.value = "";
      active = 0;
      render();
    });
    return bar;
  }

  // Side panel without a search: workflows, with the tabs of the ones you unfolded right below them.
  function tree() {
    if (allCommands) return groups.filter(g => g.name === "Commands");
    const items = [];
    const loose = looseTabs.length ? [{ of: "__loose", title: "Unsorted tabs", iconHtml: svgIcon("list", 16), wf: { id: "__loose" }, short: `${looseTabs.length} tab${looseTabs.length === 1 ? "" : "s"}`, stay: true, run: () => fold("__loose") }] : [];
    for (const it of [...groups.find(g => g.name === "Workflows").items, ...loose]) {
      const tabs = tabItems.filter(t => t.of.id === it.wf.id);
      items.push({ ...it, fold: tabs.length ? it.wf.id : null });
      if (unfolded.has(it.wf.id)) items.push(...tabs.map(t => ({ ...t, short: "", child: it.wf.id })));
    }
    return [{ name: "Workflows", items, all: true }];
  }
  function fold(id, open = !unfolded.has(id)) {
    open ? unfolded.add(id) : unfolded.delete(id);
    const y = results.scrollTop;
    render();
    active = Math.max(0, flat.findIndex(x => x.fold === id));
    results.scrollTop = y;
    mark();
  }

  // The words you typed, marked in a title.
  function paintTitle(node, text, tokens) {
    if (!modern || !tokens.length) { node.textContent = text; return; }
    const re = new RegExp("(" + tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "ig");
    node.replaceChildren(...String(text).split(re).map((part, i) => i % 2 ? Object.assign(document.createElement("mark"), { textContent: part }) : part));
  }

  const score = (it, q, tokens) => {
    const title = (it.title || "").toLowerCase();
    const hay = (title + " " + (it.sub || "") + " " + (it.keywords || "")).toLowerCase();
    if (!tokens.every(t => hay.includes(t))) return -1;
    if (title.startsWith(q)) return 3;
    if (title.includes(q)) return 2;
    return 1;
  };

  function render() {
    const q = input.value.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    results.innerHTML = "";
    flat = [];
    for (const g of style === "side" && !q ? tree() : groups) {
      if (g.onlyWhenSearching && !q) continue;
      let items = g.items;
      if (q) {
        items = items.map(it => [it, score(it, q, tokens)]).filter(x => x[1] >= 0)
          .sort((a, b) => b[1] - a[1]).map(x => x[0]);
      }
      const limit = g.all ? Infinity : g.name === "Tabs" ? 40 : 30;
      if (!items.length) continue;
      const head = document.createElement("div");
      head.className = "palette-group";
      head.textContent = g.name + (items.length > limit ? ` (${limit} of ${items.length})` : "");
      results.append(head);
      for (const it of items.slice(0, limit)) {
        const i = flat.length;
        flat.push(it);
        const row = document.createElement("div");
        row.className = "palette-item" + (it.child ? " child" : "") + (it.wf ? " is-wf" : "");
        row.setAttribute("role", "option");
        row.innerHTML = `<span class="pi-icon"${it.color ? ` data-color="${it.color}"` : ""}>${it.iconHtml || ""}</span>
          <span class="pi-text"><span class="pi-title"></span><span class="pi-sub"></span></span>
          ${it.hint && !modern ? `<span class="pi-hint"></span>` : ""}`;
        paintTitle(row.querySelector(".pi-title"), it.title, tokens);
        row.querySelector(".pi-sub").textContent = (modern && it.short !== undefined ? it.short : it.sub) || "";
        if (it.fold) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "pi-fold";
          b.setAttribute("aria-expanded", String(unfolded.has(it.fold)));
          b.title = unfolded.has(it.fold) ? "Hide tabs" : "Show tabs";
          b.innerHTML = svgIcon("chevron", 14);
          b.addEventListener("mousedown", e => e.preventDefault());
          b.addEventListener("click", e => { e.stopPropagation(); fold(it.fold); });
          row.append(b);
        }
        if (it.hint && !modern) row.querySelector(".pi-hint").textContent = it.hint;
        const img = row.querySelector("img");
        if (img) img.addEventListener("error", () => { img.outerHTML = svgIcon("globe2", 15); });
        row.addEventListener("mousemove", () => { if (active !== i) { active = i; mark(); } });
        row.addEventListener("click", () => run(i));
        results.append(row);
      }
    }
    if (!flat.length) {
      const empty = document.createElement("div");
      empty.className = "palette-empty";
      empty.textContent = q ? `Nothing matches “${input.value.trim()}”` : "Nothing here yet";
      results.append(empty);
    } else if (!q && tabItems.length && style !== "side") {
      const more = document.createElement("div");
      more.className = "palette-empty small";
      more.textContent = `Type to search ${tabItems.length} saved tab${tabItems.length === 1 ? "" : "s"}`;
      results.append(more);
    }
    active = Math.min(active, Math.max(0, flat.length - 1));
    mark();
  }

  function mark() {
    const rows = results.querySelectorAll(".palette-item");
    rows.forEach((r, i) => r.classList.toggle("on", i === active));
    const cur = rows[active];
    if (cur) cur.scrollIntoView({ block: "nearest" });
    if (style === "preview") preview(flat[active]);
  }

  // ---- Preview: the right half ----
  let shown = null;
  function preview(it) {
    if (it === shown) return;
    shown = it;
    pane.replaceChildren();
    pane.scrollTop = 0;
    if (!it) return;
    const add = (cls, text, parent = pane) => { const n = document.createElement("div"); n.className = cls; if (text) n.textContent = text; parent.append(n); return n; };
    const line = (iconHtml, title, sub, fn, color) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pp-row";
      b.innerHTML = `<span class="pi-icon"${color ? ` data-color="${color}"` : ""}>${iconHtml}</span><span class="pi-title"></span><span class="pi-sub"></span>`;
      b.querySelector(".pi-title").textContent = title;
      b.querySelector(".pi-sub").textContent = sub || "";
      const img = b.querySelector("img");
      if (img) img.addEventListener("error", () => { img.outerHTML = svgIcon("globe2", 15); });
      b.addEventListener("mousedown", e => e.preventDefault());
      b.addEventListener("click", fn);
      return b;
    };
    const head = add("pp-head" + (it.wf ? " is-wf" : ""));
    head.innerHTML = `<span class="pi-icon"${it.color ? ` data-color="${it.color}"` : ""}>${it.iconHtml}</span><div><div class="pp-title"></div><div class="pp-sub"></div></div>`;
    head.querySelector(".pp-title").textContent = it.title;
    const img = head.querySelector("img");
    if (img) img.addEventListener("error", () => { img.outerHTML = svgIcon("globe2", 18); });
    const sub = head.querySelector(".pp-sub"), body = add("pp-body");
    const tabLine = t => line(t.iconHtml, t.title, host(t.tab.url), () => runItem(t));
    let label = "Run";
    if (it.wf) {
      const tabs = tabItems.filter(t => t.of === it.wf);
      sub.textContent = `${tabs.length} tab${tabs.length === 1 ? "" : "s"}` + (it.wf.savedAt ? ", saved " + ago(it.wf.savedAt) : "");
      if (it.wf.note) add("pp-note", it.wf.note, body);
      body.append(...tabs.map(tabLine));
      label = it.wf.id === activeWorkflowId ? "" : it.isOpen ? "Show" : "Open";
    } else if (it.tab) {
      sub.textContent = host(it.tab.url);
      const mates = tabItems.filter(t => t.of === it.of), at = mates.indexOf(it), from = Math.max(0, Math.min(at - 2, mates.length - 6));
      const owner = groups[0].items.find(w => w.wf === it.of);
      add("pp-label", owner ? "In workflow" : "Not in any workflow", body);
      if (owner) { const l = line(owner.iconHtml, owner.title, owner.short, () => runItem(owner), owner.color); l.classList.add("is-wf"); body.append(l); }
      const near = mates.slice(from, from + 6).filter(t => t !== it);
      if (near.length) { add("pp-label", "Next to it", body); body.append(...near.map(tabLine)); }
      label = "Go to tab";
    } else body.append(Object.assign(document.createElement("p"), { textContent: PALETTE_ABOUT[it.title] || "" }));
    if (!label) return;
    const go = document.createElement("button");
    go.type = "button";
    go.className = "pp-go";
    go.append(label, Object.assign(document.createElement("kbd"), { textContent: "Enter" }));
    go.addEventListener("mousedown", e => e.preventDefault());
    go.addEventListener("click", () => runItem(it));
    pane.append(go);
  }
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000), say = (n, w) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
    return m < 1 ? "just now" : m < 60 ? say(m, "minute") : m < 1440 ? say(Math.round(m / 60), "hour") : m < 43200 ? say(Math.round(m / 1440), "day") : new Date(ts).toLocaleDateString();
  }

  const run = i => runItem(flat[i]);
  function runItem(it) {
    if (!it) return;
    if (it.stay) { it.run(); return; }          // only unfolds
    try { it.run(); } catch (e) { console.error(e); }
    if (paletteEl) closePalette();
  }

  input.addEventListener("input", () => { active = 0; render(); });
  box.addEventListener("keydown", e => {
    const it = flat[active];
    if (e.target !== input && e.key !== "Escape") return;       // a button: it does its own thing
    if (style === "side" && !input.value && it && ((e.key === "ArrowRight" && it.fold) || (e.key === "ArrowLeft" && (it.fold || it.child)))) {
      e.preventDefault();
      fold(it.fold || it.child, e.key === "ArrowRight");
    } else if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(flat.length - 1, active + 1); mark(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); run(active); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });

  render();
  setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 0);
}
