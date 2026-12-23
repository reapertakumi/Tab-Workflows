// Session Manager – the "Folders" and "Sites" layout styles (Settings → Appearance → Layout style).
// "Classic" cards are drawn by renderCard in manager.js. All styles share the same tab rows, menus and
// drag & drop: a card is always .card > .card-head + .tab-list[data-id][data-win] > .tab-row[data-idx].
const layoutStyle = () => (["folders", "sites"].includes(settings.layoutStyle) ? settings.layoutStyle : "classic");
const styled = () => layoutStyle() !== "classic";
const FULL_WIDTH = { folders: 1040, sites: 1232 };            // width of the column in the List layout

const SITE_NAMES = {
  "youtube.com": "YouTube", "google.com": "Google Search", "github.com": "GitHub", "docs.google.com": "Google Docs",
  "drive.google.com": "Google Drive", "mail.google.com": "Gmail", "calendar.google.com": "Google Calendar",
  "reddit.com": "Reddit", "x.com": "X", "twitter.com": "Twitter", "wikipedia.org": "Wikipedia", "en.wikipedia.org": "Wikipedia",
  "stackoverflow.com": "Stack Overflow", "twitch.tv": "Twitch", "netflix.com": "Netflix", "amazon.com": "Amazon",
  "instagram.com": "Instagram", "tiktok.com": "TikTok", "linkedin.com": "LinkedIn", "figma.com": "Figma", "notion.so": "Notion"
};
const siteName = host => SITE_NAMES[host] || host;

// "Some video - YouTube" on youtube.com reads better as "Some video": the site is already shown next to it.
// A name you gave the tab yourself is never changed.
function shortTitle(t) {
  if (t.name) return t.name;
  const title = t.title || t.url;
  const m = title.match(/^(.+)\s+[-–—|·•]\s+([^-–—|·•]+)$/);
  if (!m) return title;
  const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const host = hostOf(t.url), end = norm(m[2]);
  return end && [siteName(host), host, ...host.split(".").slice(0, -1)].some(x => norm(x) === end) ? m[1].trim() : title;
}

function shortDate(ts) {
  if (!ts) return "";
  if (Date.now() - ts < 86400e3) return timeAgo(ts);
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

// Sites of a workflow, most tabs first: [{ host, icon tab, items: [{ t, ti }] }]
const siteKey = t => (isDividerTab(t) ? "Dividers" : hostOf(t.url));
function sitesOf(tabs) {
  const map = new Map();
  tabs.forEach((t, ti) => {
    const host = siteKey(t);
    if (!map.has(host)) map.set(host, { host, tab: t, items: [] });
    map.get(host).items.push({ t, ti });
  });
  return [...map.values()].sort((a, b) => b.items.length - a.items.length);
}
const siteIcon = s => (s.host === "Dividers" ? el("span", { className: "fav", html: svgIcon("divider", 11) }) : favicon(s.tab.url, s.tab.favIconUrl));

const cardWidth = wf => {
  const p = canvas.pos[wf.id];
  return settings.display === "list" ? FULL_WIDTH[layoutStyle()] : settings.display === "board" ? boardWidth() : (p && p.w) || 392;
};
const cardColumns = wf => {
  const w = cardWidth(wf);
  return layoutStyle() === "sites" ? (w >= 1100 ? 3 : w >= 620 ? 2 : 1) : w >= 640 ? 2 : 1;
};

const shownInFull = new Set();      // workflows where "Show N more tabs" was pressed (until the page is reloaded)

function moreRow(card, wf, n, text) {
  const paint = () => { btn.innerHTML = svgIcon("chevron", 14) + "<span></span>"; btn.lastChild.textContent = shownInFull.has(wf.id) ? "Show fewer" : text; };
  const btn = el("button", { type: "button", className: "add-link more-link", on: { click: () => {
    shownInFull.has(wf.id) ? shownInFull.delete(wf.id) : shownInFull.add(wf.id);
    const full = shownInFull.has(wf.id);
    card.classList.toggle("full", full);
    card.querySelectorAll(".more-link").forEach(b => b._paint());
    if (full) makeRoomBelow(card, card.offsetHeight);
  } } });
  btn._paint = paint;
  paint();
  return btn;
}

function renderStyledCard(wf, i) {
  const style = layoutStyle(), folders = style === "folders", list = settings.display === "list";
  const q = query.trim().toLowerCase();
  const loose = wf.id === LOOSE, active = isActive(wf), live = isLive(wf);
  const tabs = (wf.windows || []).flatMap(w => w.tabs), n = tabs.length;
  const windows = wf.windows && wf.windows.length ? wf.windows : [{ tabs: [] }];
  const nameMatch = !!q && (wf.name + " " + (wf.note || "") + " " + (wf.tags || []).join(" ")).toLowerCase().includes(q);
  const shut = collapsed.has(wf.id) && !q;
  const cols = cardColumns(wf);
  const card = el("article", {
    className: `card styled ${style}` + (active ? " active" : "") + (shut ? " collapsed" : "") + (loose ? " loose" : "")
      + (shownInFull.has(wf.id) || q ? " full" : "") + (cols > 1 ? " multi" : ""),
    style: `--i:${i};--cols:${cols}`, "data-id": wf.id, "data-color": wf.color || null
  });

  // ---- header ----
  const rename = { title: loose ? null : "Double-click to rename", on: { dblclick: () => { if (!loose) editWorkflow(wf); } } };
  const state = active ? "Open now" : "";
  const saved = live ? "saved " + timeAgo(wf.savedAt) : settings.autosaveEnabled ? "autosave off" : "autosave paused";
  const facts = [!active && wf.autosave === false && !loose ? "autosave off" : "", wf.noPins && settings.keepPinnedTabs ? "own pinned tabs" : ""];
  const elsewhere = active && settings.switchMode === "windows" && !isFocused(wf);
  const openBtn = loose
    ? el("button", { type: "button", className: "open-btn", textContent: "Add tab", on: { click: () => newTabDialog(LOOSE) } })
    : active && !elsewhere ? null
    : el("button", { type: "button", className: "open-btn", textContent: elsewhere ? "Show" : "Open",
        title: elsewhere ? "Show its window" : settings.switchMode === "windows" ? "Open in a new window" : "Open this workflow (closes and saves current tabs)",
        on: { click: () => openWorkflow(wf) } });
  const moreBtn = loose && !n ? null : el("button", { type: "button", className: "iconbtn flat", title: "More", "aria-label": "More", html: svgIcon("more", 16),
    on: { click: e => loose ? openMenu(e.currentTarget, [{ icon: "trash", label: "Delete all unsorted tabs", danger: true, action: () => clearLoose(n) }], { title: "Unsorted tabs", icon: "list" })
                            : cardMenu(e.currentTarget, wf) } });
  const actions = el("div", { className: "card-actions" }, [openBtn, moreBtn, collapseButton(wf, card, shut)]);
  const strip = el("div", { className: "site-strip only-shut" }, sitesOf(tabs).slice(0, folders ? 8 : 9).map(s =>
    el("span", { title: `${siteName(s.host)}, ${plural(s.items.length, "tab")}` }, [siteIcon(s), !folders && s.items.length > 1 ? s.items.length : null])));
  const note = loose ? "Not in any workflow" : wf.hidden ? "Hidden from popup" : "";

  let head;
  if (folders) {
    head = el("div", { className: "card-head" }, [
      el("div", { className: "ftab", ...rename }, [
        el("span", { className: "ftab-icon", html: svgIcon(loose ? "list" : resolveIcon(wf.icon), 16), title: loose ? null : "Change icon", on: { click: () => { if (!loose) editWorkflow(wf); } } }),
        el("span", { className: "card-name" }, [highlight(wf.name, q)]),
        el("b", { textContent: n })
      ]),
      list ? strip : null,
      el("div", { className: "when", title: loose ? null : `Saved ${new Date(wf.savedAt || 0).toLocaleString()}` },
        loose ? [] : active ? [el("strong", { textContent: state }), el("span", { textContent: saved })] : [el("span", { textContent: shortDate(wf.savedAt) })]),
      actions
    ]);
  } else {
    const bits = [plural(n, "tab"), windows.length > 1 ? plural(windows.length, "window") : "", loose ? "not in any workflow" : active ? saved : shortDate(wf.savedAt),
      ...facts, wf.hidden ? "hidden from popup" : ""].filter(Boolean).join(", ");
    head = el("div", { className: "card-head" }, [
      el("div", { className: "shead" }, [
        el("span", { className: "sdot" }),
        el("span", { className: "card-name", ...rename }, [highlight(wf.name, q)]),
        list ? el("span", { className: "scount only-shut", textContent: n }) : null
      ]),
      list ? strip : null,
      list ? el("div", { className: "when only-shut", textContent: loose ? "" : shortDate(wf.savedAt) }) : null,
      actions,
      el("div", { className: "smeta" }, [active ? el("strong", { textContent: state + ", " }) : null, bits])
    ]);
  }

  // ---- tabs ----
  const body = el("div", { className: "card-body" });
  if (!loose) body.append(...cardExtras(wf));
  if (!loose && !wf.noPins) { const pins = sharedPinsBlock(q); if (pins) body.append(pins); }
  // How many rows fit: the height you gave the card on the canvas, otherwise a sensible length.
  const p = settings.display === "canvas" ? canvas.pos[wf.id] : null;
  const rowH = folders ? 32 : 28;
  let room = p && p.h ? Math.max(3, Math.floor((p.h - (folders ? 128 : 150)) / rowH)) * cols : folders ? (cols > 1 ? 24 : 14) : 40;
  let matches = 0, over = 0, cutInSites = 0;
  // A card that would hide only one or two rows shows them instead of the button.
  if (folders && n <= room + 2) room = Infinity;
  windows.forEach((w, wi) => {
    if (windows.length > 1) body.append(el("div", { className: "win-label", textContent: `Window ${wi + 1}` }));
    const ul = el("ul", { className: "tab-list" + (w.tabs.length ? "" : " empty-list"), "data-id": wf.id, "data-win": wi });
    if (!w.tabs.length) ul.textContent = loose ? "Drop tabs here to keep them outside any workflow" : "Drop tabs here";
    const hit = t => !q || nameMatch || ((t.name || "") + " " + (t.title || "") + " " + t.url).toLowerCase().includes(q);
    const make = (t, ti) => {
      const m = hit(t);
      if (m && q) matches++;
      const r = renderRow(wf, wi, ti, t, !m, nameMatch ? "" : q);
      const g = t.group && w.groups && w.groups[t.group];
      if (g) { r.classList.add("in-group"); r.dataset.gcolor = isDividerTab(t) ? r.dataset.gcolor : g.color || "grey"; }
      return { r, g };
    };
    const hide = node => { node.classList.add("over"); return node; };
    if (folders) {
      let lastGroup = null, lastHost = null;
      w.tabs.forEach((t, ti) => {
        const { r, g } = make(t, ti);
        const extra = [];
        if (t.section && !q && !loose) extra.push(labelRow(wf, wi, ti, t.section));
        if (t.group !== lastGroup) {
          lastGroup = t.group;
          if (g && !q) { extra.push(groupHeader(g, w.tabs.filter(x => x.group === t.group).length)); lastHost = null; }
        }
        const host = siteKey(t);
        if (host === lastHost || /^(chrome|edge|brave|about):/.test(t.url)) r.classList.add("same-host");
        lastHost = host;
        if (room <= 0) { over++; hide(r); extra.forEach(hide); }
        room -= 1 + extra.length;
        ul.append(...extra, r);
      });
    } else {
      for (const s of sitesOf(w.tabs)) {
        const any = s.items.some(x => hit(x.t)), many = s.items.length > 1;
        const cap = many ? (s.items.length <= 10 ? 10 : 8) : 1;
        if (many) {
          const h = el("li", { className: "site-head" + (any ? "" : " hide") }, [siteIcon(s), el("span", { textContent: siteName(s.host) }), el("em", { textContent: s.items.length })]);
          if (room <= 0) hide(h);
          room--;
          ul.append(h);
        }
        let cut = 0;
        const dropped = room <= 0;
        s.items.forEach(({ t, ti }, k) => {
          const { r, g } = make(t, ti);
          if (many) r.classList.add("in-site");
          if (g) r.append(el("span", { className: "g-mark", title: `Tab group: ${g.title || "Unnamed group"}` }));
          if (k >= cap || room <= 0) { over++; cut++; hide(r); if (!dropped) cutInSites++; } else room--;
          ul.append(r);
        });
        if (many && cut && !dropped) ul.append(el("li", { className: "site-more" }, [moreRow(card, wf, cut, `${cut} more`)]));
      }
    }
    attachListDrop(ul);
    body.append(ul);
  });

  const foot = addTabFoot(wf);
  if (note && folders) foot.append(el("span", { className: "foot-note", textContent: note }));
  if (over > cutInSites && !q) foot.prepend(moreRow(card, wf, over, `Show ${plural(over, "more tab")}`));
  const shutNote = folders && note && !list ? el("div", { className: "shut-note only-shut", textContent: note }) : null;
  card.append(head, el("div", { className: "sheet" }, [body, foot, shutNote]));
  attachCardDrop(card, head, wf);
  enableCardMove(card, head);
  enableCardResize(card);
  if (q && !nameMatch && !matches) card.classList.add("hidden");
  if (tagFilter && (loose || !(wf.tags || []).includes(tagFilter))) card.classList.add("hidden");
  return card;
}

// Open workflows first, Unsorted tabs last (Board and List).
const styledOrder = list => [...list.filter(isFocused), ...list.filter(w => isActive(w) && !isFocused(w)), ...list.filter(w => !isActive(w)), looseWorkflow()];
