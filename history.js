// ⋯ → History of one workflow, in the popup and in the Session Manager: its earlier versions by day, with the tabs
// that went, and a way back. Uses el(), plural(), timeAgo() and favicon() of the page. Styles: theme.css.

function dayName(ts) {
  const d = new Date(ts), today = new Date(), y = new Date();
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}
const histTime = ts => (dayName(ts) === "Today" ? timeAgo(ts) : new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));

const flatTabs = windows => (windows || []).flatMap(w => w.tabs || []);

// wfCopies[id] (newest first) → [{ at, tabs, gone }]: `at` = when it changed into the next version,
// `gone` = the tabs the next version doesn't have.
function workflowVersions(wf, copies) {
  let next = flatTabs(wf.windows);
  return (copies || []).map(c => {
    const tabs = flatTabs(c.windows), has = new Set(next.map(t => t.url));
    const v = { at: c.takenAt || c.at, tabs, gone: tabs.filter(t => !has.has(t.url)), fewer: tabs.length - next.length };
    next = tabs;
    return v;
  });
}

// back(version): go back to it. add(tab): put one removed tab back into the workflow as it is now.
const VERSION_TABS = 5;
const versionsOpen = new Set();     // versions whose removed tabs are all shown
function versionList(wf, copies, { back, add }) {
  const list = el("div", { className: "vh-list" });
  const now = new Set(flatTabs(wf.windows).map(t => t.url));
  let day = "";
  for (const v of workflowVersions(wf, copies)) {
    if (dayName(v.at) !== day) list.append(el("div", { className: "vh-day", textContent: day = dayName(v.at) }));
    const what = !v.gone.length ? (v.fewer < 0 ? `${plural(-v.fewer, "tab")} added` : v.fewer ? `${plural(v.fewer, "tab")} removed` : "Tabs rearranged")
      : `${plural(v.gone.length, "tab")} removed${v.fewer < v.gone.length ? " or changed" : ""}`;
    const key = wf.id + ":" + v.at, tabs = el("ul", { className: "vh-tabs" });
    const paint = () => {
      const all = versionsOpen.has(key) || v.gone.length <= VERSION_TABS + 1;
      tabs.replaceChildren(...(all ? v.gone : v.gone.slice(0, VERSION_TABS)).map(t => {
        const name = t.name || t.title || t.url;
        return el("li", { title: `${name}\n${t.url}` }, [favicon(t.url, t.favIconUrl), el("span", { className: "vh-name", textContent: name }),
          now.has(t.url) ? el("span", { className: "vh-note", textContent: "Back again" })
            : el("button", { type: "button", className: "vh-add", textContent: "Put back", "aria-label": `Put back ${name}`, on: { click: e => { e.currentTarget.disabled = true; add(t); } } })]);
      }), ...(all ? [] : [el("li", {}, [el("button", { type: "button", className: "vh-more", textContent: `Show ${v.gone.length - VERSION_TABS} more`,
        on: { click: e => { e.stopPropagation(); versionsOpen.add(key); paint(); } } })])]));
    };
    paint();
    list.append(el("div", { className: "vh-item" }, [
      el("div", { className: "vh-head" }, [
        el("div", { className: "vh-text" }, [el("div", { className: "vh-what", textContent: what }),
          el("div", { className: "vh-when", title: new Date(v.at).toLocaleString(), textContent: `${histTime(v.at)}, ${plural(v.tabs.length, "tab")} before` })]),
        el("button", { type: "button", className: "vh-back", textContent: "Go back", title: `Go back to these ${plural(v.tabs.length, "tab")}`, on: { click: e => back(v, e.currentTarget) } })
      ]),
      v.gone.length ? tabs : null
    ]));
  }
  if (!list.childNodes.length) list.append(el("div", { className: "vh-empty", textContent: "Nothing here yet. From now on, earlier versions are kept when this workflow’s tabs change." }));
  return list;
}
