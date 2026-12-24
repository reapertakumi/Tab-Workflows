// The command palette on any website (Ctrl+Shift+K).
// Like the Visual Tab Switcher, it's drawn straight into the page, inside a closed shadow root on top of
// everything: no frame, so nothing white ever shows – just the page dimmed (a see-through dark layer, no
// blur) and the palette in the middle. The page's styles can't reach in, and keys typed in it don't reach
// the page's shortcuts.
// bg-extras.js injects settings.js, icons.js, palette.js and this file once per page (the shortcut gives
// access to that tab only), then calls window.__twPaletteToggle(css, settings) to open or close it.
// Everything the Session Manager's Ctrl+K palette can do works here too: commands that need the Session
// Manager itself (new workflow, settings, export…) open it and run there.

(() => {
  // A copy from before an extension update cleans up first.
  try { if (typeof window.__twPaletteDestroy === "function") window.__twPaletteDestroy(); } catch (_) {}

  let host = null;           // <tab-workflows-palette> on the page
  let stage = null;          // where the palette, questions and messages go (inside the shadow root)
  let before = null;         // what had the keyboard before, to give it back
  let settings = { ...DEFAULT_SETTINGS };
  let holding = 0;           // > 0 while a command still needs the overlay (a question, a message)

  const alive = () => { try { return !!chrome.runtime.id; } catch (_) { return false; } };

  function send(type, payload = {}) {
    return new Promise(resolve => {
      if (!alive()) return resolve({ ok: false });
      try {
        chrome.runtime.sendMessage({ type, payload }, res => { void chrome.runtime.lastError; resolve(res || { ok: false }); });
      } catch (_) { resolve({ ok: false }); }
    });
  }

  // Keys typed in the palette stay in it (the page's own shortcuts don't fire).
  const stopKeys = e => e.stopPropagation();

  function open(css, s) {
    settings = { ...DEFAULT_SETTINGS, ...(s || {}) };
    before = document.activeElement;
    holding = 0;
    host = document.createElement("tab-workflows-palette");
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:block!important";
    if (settings.theme === "light" || settings.theme === "dark") host.dataset.theme = settings.theme;
    host.dataset.accent = settings.accent || "mono";
    if (settings.reduceMotion) host.dataset.motion = "reduce";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = css;
    stage = document.createElement("div");
    stage.className = "tw-stage";
    const dim = document.createElement("div");
    dim.className = "tw-dim";
    // A click on the dimmed page (outside any box) closes it.
    dim.addEventListener("mousedown", e => { e.preventDefault(); close(); });
    stage.append(dim);
    root.append(style, stage);
    for (const t of ["keydown", "keyup", "keypress", "input"]) host.addEventListener(t, stopKeys);
    document.documentElement.append(host);
    new MutationObserver(fillIcons).observe(stage, { childList: true, subtree: true });
    openPalette({ style: settings.paletteStyle, mount: stage, pageIcons: true, send, actions: actions(), openWorkflow, onClose: onPaletteClosed });
  }

  // Site icons come from the background as data: a page can't load them itself, or any website could ask the
  // extension which sites you have icons of.
  const icons = new Map();       // link -> promise of its icon ("" = none)
  function fillIcons() {
    if (!stage) return;
    for (const img of stage.querySelectorAll("img[data-fav]")) {
      const url = decodeURIComponent(img.dataset.fav);
      img.removeAttribute("data-fav");
      if (!icons.has(url)) icons.set(url, send("siteIcon", { url }).then(r => (r.ok && r.result) || ""));
      icons.get(url).then(src => { img.src = src || "data:,"; });      // no icon: "error" puts the globe there
    }
  }

  function close() {
    if (!host) return;
    if (paletteEl) { paletteOnClose = null; closePalette(); }
    host.remove();
    host = stage = null;
    holding = 0;
    try { if (before && before.focus && document.contains(before)) before.focus({ preventScroll: true }); } catch (_) {}
    before = null;
  }

  // The palette closed: the overlay goes too, unless a command is still asking something.
  const onPaletteClosed = () => setTimeout(() => { if (!holding) close(); }, 0);

  // A command whose result you see only in the Session Manager.
  function inManager(action, view = "board") {
    send("managerAction", { action, view });
    close();
  }

  // A short message, then the overlay goes away.
  function toast(text, ms = 1200) {
    if (!stage) return;
    holding++;
    const wrap = document.createElement("div");
    wrap.className = "tw-toast-wrap";
    const box = document.createElement("div");
    box.className = "tw-toast";
    box.textContent = text;
    wrap.append(box);
    stage.append(wrap);
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      window.removeEventListener("keydown", done, true);
      holding--;
      if (!holding) close();
    };
    wrap.addEventListener("mousedown", done);
    // Any key closes it – but not the Enter that ran the command (it's still on its way).
    setTimeout(() => window.addEventListener("keydown", done, true), 0);
    setTimeout(done, ms);
  }

  // A question in the palette's box. buttons: [{ label, value, kind? }]; options: [{ icon, title, sub, value }].
  // Resolves with the value picked, or null (Esc, click outside).
  function ask({ title, text, options = [], buttons = [] }) {
    return new Promise(resolve => {
      if (!stage) return resolve(null);
      const back = document.createElement("div");
      back.className = "palette-backdrop";
      const box = document.createElement("div");
      box.className = "palette tw-dialog";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      const h = document.createElement("h2");
      h.textContent = title;
      box.append(h);
      if (text) { const p = document.createElement("p"); p.textContent = text; box.append(p); }
      const done = v => { back.remove(); resolve(v); };
      back.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); done(null); } });
      if (options.length) {
        const list = document.createElement("div");
        list.className = "tw-options";
        for (const o of options) {
          const b = document.createElement("button");
          b.className = "tw-option";
          b.innerHTML = `<span class="pi-icon">${svgIcon(o.icon, 16)}</span><span class="pi-text"><span class="pi-title"></span><span class="pi-sub"></span></span>`;
          b.querySelector(".pi-title").textContent = o.title;
          b.querySelector(".pi-sub").textContent = o.sub || "";
          b.addEventListener("click", () => done(o.value));
          list.append(b);
        }
        box.append(list);
      }
      const row = document.createElement("div");
      row.className = "tw-buttons";
      for (const btn of [{ label: "Cancel", value: null }, ...buttons]) {
        const b = document.createElement("button");
        b.className = "tw-btn" + (btn.kind ? " " + btn.kind : "");
        b.textContent = btn.label;
        b.addEventListener("click", () => done(btn.value));
        row.append(b);
      }
      box.append(row);
      back.append(box);
      back.addEventListener("mousedown", e => { if (e.target === back) done(null); });
      stage.append(back);
      setTimeout(() => (box.querySelector(".tw-option") || row.lastChild).focus({ preventScroll: true }), 0);
    });
  }

  // Open / switch to a workflow – asks the same questions as the Session Manager first.
  async function openWorkflow(wf) {
    holding++;
    try {
      const st = await chrome.storage.local.get(["workflows", "activeWorkflowId", "openWindows", "currentSession"]);
      if (openWorkflowIds(st).has(wf.id)) {
        if (settings.switchMode === "windows") send("openWorkflow", { id: wf.id });   // shows its window
        else toast(`You’re already in “${wf.name}”`);
        return;
      }
      const notice = switchNotice(st, settings, wf);
      if (settings.confirmSwitch || notice.risky) {
        if (notice.saveId) {
          const v = await ask({ title: `Save before opening “${wf.name}”?`, text: notice.text + " Save them first?",
            buttons: [{ label: "Open without saving", value: "skip", kind: "danger" }, { label: "Save & open", value: "save", kind: "primary" }] });
          if (!v) return;
          if (v === "save") {
            const r = await send("saveIntoWorkflow", { id: notice.saveId });
            if (!r.ok || !r.result) return toast(`Couldn’t save, so “${wf.name}” wasn’t opened`, 2400);
          }
        } else {
          const v = await ask({ title: `Open “${wf.name}”?`, text: notice.text,
            buttons: [{ label: notice.risky ? "Open anyway" : "Open", value: "open", kind: notice.risky ? "primary danger" : "primary" }] });
          if (!v) return;
        }
      }
      let pinned;
      if (settings.keepPinnedTabs && pinnedTabsIn(wf).length) {
        pinned = settings.pinnedOnOpen;
        if (pinned === "ask") {
          const n = pinnedTabsIn(wf).length;
          pinned = await ask({ title: `“${wf.name}” has ${n} pinned tab${n === 1 ? "" : "s"}`,
            text: "Pinned tabs now stay open across workflows instead of being saved in one. What should happen to them?",
            options: [
              { icon: "pin", title: "Pin them", sub: "They open pinned and stay open like your other pinned tabs", value: "pin" },
              { icon: "list", title: "Open as normal tabs", sub: "They become normal tabs of this workflow", value: "unpin" },
              { icon: "trash", title: "Remove them", sub: "Take them out of this workflow and open the rest", value: "remove" }
            ] });
          if (!pinned) return;
        }
      }
      // The switch may close this very tab, so don't wait for it.
      send("openWorkflow", { id: wf.id, pinned });
    } finally {
      holding--;
      if (!holding) close();
    }
  }

  function syncLabel(st) {
    if (!st) return "Sync is automatic with this sync method";
    return st.ok ? (st.fromOther ? "Synced – workflows from your other browsers are here" : "Synced") : "Sync problem: " + st.error;
  }

  function actions() {
    const layout = (v, label) => ({ icon: v === "canvas" ? "canvas" : v, title: `Layout: ${label}`, keywords: "view display " + v,
      run: () => { setSetting("display", v); inManager("", "board"); } });
    // Run a command that answers with a message (the overlay stays until it's shown).
    const withToast = fn => () => {
      holding++;
      Promise.resolve().then(fn).then(msg => { holding--; toast(msg); }, e => { holding--; toast(String(e)); });
    };
    return [
      { icon: "layers", title: "Open Session Manager", keywords: "manager board workflows", run: () => inManager("", "board") },
      { icon: "plus", title: "New workflow", keywords: "create add", run: () => inManager("newWorkflow") },
      { icon: "plus", title: "New tab…", keywords: "add link url", run: () => inManager("newTab") },
      { icon: "undo", title: "Undo last change", keywords: "revert back ctrl z", run: withToast(async () => {
          const r = await send("undo");
          return r.ok && r.result ? `Undid: ${r.result}` : "Nothing to undo";
        }) },
      { icon: "search", title: "Search the board", keywords: "find filter", run: () => inManager("search") },
      layout("board", "Board"), layout("list", "List"), layout("canvas", "Canvas"),
      { icon: "history", title: "History & trash", keywords: "deleted restore undo", run: () => inManager("", "history") },
      { icon: "sliders", title: "Settings", keywords: "preferences options", run: () => inManager("", "settings") },
      { icon: "cloud", title: "Sync settings", keywords: "sync brave helium browsers gist webdav folder server", run: () => inManager("syncSettings", "settings") },
      { icon: "upload", title: "Sync now", keywords: "sync upload download", run: () => {
          // A sync folder can only be reached from the Session Manager.
          if (settings.syncMethod === "folder") return inManager("syncNow");
          withToast(async () => {
            if (settings.syncMethod === "off") return "Sync is off – turn it on in Settings → Sync";
            const r = await send(settings.syncMethod === "chrome" ? "syncNow" : "multiSyncNow", {});
            return syncLabel(r.result);
          })();
        } },
      { icon: "moon", title: "Switch theme", keywords: "dark light system", run: withToast(async () => {
          const order = ["system", "light", "dark"];
          const next = order[(order.indexOf(settings.theme) + 1) % 3];
          await setSetting("theme", next);
          return `Theme: ${next[0].toUpperCase() + next.slice(1)}`;
        }) },
      { icon: "save", title: "Back up now", keywords: "backup save copy", run: withToast(async () => { const r = await send("makeBackup"); return r.ok ? "Backup saved" : "Couldn’t back up: " + (r.error || "try again"); }) },
      { icon: "download", title: "Export all workflows", keywords: "download json", run: () => inManager("exportAll") }
    ];
  }

  window.__twPaletteToggle = (css, s) => {
    if (host) { close(); return "closed"; }
    open(css, s);
    return "opened";
  };
  window.__twPaletteDestroy = () => { close(); window.__twPaletteToggle = null; window.__twPaletteDestroy = null; };
})();
