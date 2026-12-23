// Session Manager – profiles: the switcher in the top bar and Settings → Profiles.
// What a profile is and how switching works: profiles.js (background).
let profiles = null;              // { list, active, syncId }, see getProfiles in settings.js
let profileStats = {};            // { [id]: { workflows, tabs } }

const activeProfile = () => (profiles ? profiles.list.find(p => p.id === profiles.active) : null) || { id: "default", name: "Personal", color: "blue" };
const manyProfiles = () => !!profiles && profiles.list.length > 1;
const avatar = (p, size = "") => el("span", { className: "avatar " + size, "data-pcolor": p.color, "aria-hidden": "true",
  ...(ICON_PATHS[p.icon] ? { html: svgIcon(p.icon, size === "lg" ? 20 : size === "sm" ? 14 : 16) } : { textContent: ([...p.name.trim()][0] || "?").toUpperCase() }) });

async function loadProfiles() {
  profiles = await getProfiles();
  const p = activeProfile();
  $("profileBtn").replaceChildren(avatar(p, "sm"), el("span", { className: "profile-name", textContent: p.name }), el("span", { className: "chev", html: svgIcon("chevron", 14) }));
  $("profileBtn").title = `Profile: ${p.name}`;
  $("profileBtn").classList.toggle("hidden", !settings.profilesEnabled);
}

async function readProfileStats() {
  const others = profiles.list.filter(p => p.id !== profiles.active);
  const parked = await chrome.storage.local.get(others.map(p => "profile:" + p.id));
  const count = wfs => ({ workflows: Object.keys(wfs || {}).length, tabs: Object.values(wfs || {}).reduce((n, w) => n + countTabs(w), 0) });
  profileStats = Object.fromEntries(others.map(p => [p.id, count((parked["profile:" + p.id] || {}).workflows)]));
  profileStats[profiles.active] = count(state.workflows);
}
const statsText = p => { const s = profileStats[p.id] || { workflows: 0, tabs: 0 }; return `${plural(s.workflows, "workflow")}, ${plural(s.tabs, "tab")}`; };

// ---------- switcher ----------
async function profileMenu(anchor) {
  if (!$("menu").classList.contains("hidden") && $("menu").classList.contains("profile-menu")) { closeMenu(); return; }
  await loadProfiles();
  await readProfileStats();
  openMenu(anchor, [
    ...profiles.list.map(p => ({ icon: "user", label: p.name, action: () => switchToProfile(p) })),
    "sep",
    { icon: "plus", label: "New profile", action: () => { openSettingsPage("profiles"); focusNewProfile(); } },
    { icon: "user", label: "Manage profiles", action: () => openSettingsPage("profiles") }
  ], { title: "Profiles", icon: "users" });
  const m = $("menu");
  m.classList.add("profile-menu");
  const buttons = m.querySelectorAll("button");
  profiles.list.forEach((p, i) => {
    const b = buttons[i], on = p.id === profiles.active;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "true");
    b.replaceChildren(avatar(p), el("span", { className: "pm-text" }, [el("span", { textContent: p.name }),
      el("small", { textContent: statsText(p) + (on ? ", in use" : "") })]), ...(on ? [el("span", { className: "pm-check", html: svgIcon("check", 16) })] : []));
  });
  m.style.left = Math.max(8, anchor.getBoundingClientRect().left) + "px";
}

let switchingProfile = false;
async function switchToProfile(p) {
  if (switchingProfile || p.id === profiles.active) return;
  switchingProfile = true;
  try {
    await flushCanvas();                         // a card moved a moment ago belongs to the profile you leave
    toast(`Switching to “${p.name}”…`);
    const r = await send("switchProfile", { id: p.id });
    toast(r.ok ? `Now in “${p.name}”` : "Couldn’t switch: " + (r.error || "try again"));
  } finally { switchingProfile = false; }
  if (!$("settingsView").classList.contains("hidden")) renderSettings();
}

// ---------- Settings → Profiles ----------
let profileDraft = null;           // what's typed in "New profile", kept while the page redraws
const emptyDraft = () => ({ name: "", color: PROFILE_COLORS[Math.min(profiles.list.length, PROFILE_COLORS.length - 1)], icon: "", start: "empty" });
const focusNewProfile = () => setTimeout(() => { const i = $("newProfileName"); if (i) i.focus(); }, 60);

function colorPicker(value, onPick) {
  const box = el("div", { className: "pswatches", role: "radiogroup", "aria-label": "Colour" });
  const paint = () => box.replaceChildren(...PROFILE_COLORS.map(c => el("button", { type: "button", className: "pswatch" + (c === value ? " on" : ""), role: "radio",
    "aria-checked": String(c === value), "data-pcolor": c, title: c[0].toUpperCase() + c.slice(1), "aria-label": c, on: { click: () => { value = c; onPick(c); paint(); } } })));
  paint();
  return box;
}

// The first choice is no icon: the first letter of the name.
function iconPicker(value, onPick) {
  const box = el("div", { className: "icon-grid profile-icons", role: "radiogroup", "aria-label": "Icon" });
  const paint = () => {
    const scroll = box.scrollTop;
    box.replaceChildren(...["", ...ICON_NAMES].map(n => el("button", { type: "button", className: n === value ? "sel" : "", role: "radio", "aria-checked": String(n === value),
      title: n ? n[0].toUpperCase() + n.slice(1) : "First letter", "aria-label": n || "First letter", ...(n ? { html: svgIcon(n, 17) } : { textContent: "A" }),
      on: { click: () => { value = n; onPick(n); paint(); } } })));
    box.scrollTop = scroll;
  };
  paint();
  return box;
}

async function profilesPage(section) {
  await loadProfiles();
  await readProfileStats();
  const others = profiles.list.length - 1;
  const toggle = section(null, [row("Use profiles", settings.profilesEnabled || !others
    ? "Keep separate sets of workflows, for example Personal and Work. Switch between them in the top bar"
    : `You stay in “${activeProfile().name}”. Your ${others === 1 ? "other profile is" : `${others} other profiles are`} kept, turn this on to use ${others === 1 ? "it" : "them"} again`,
    switchCtl("profilesEnabled"))]);
  if (!settings.profilesEnabled) return [toggle];
  const syncOwner = settings.syncMethod !== "off" && manyProfiles() ? profiles.syncId : null;
  const rows = profiles.list.map(p => {
    const on = p.id === profiles.active;
    return el("div", { className: "set-row profile-row" }, [
      avatar(p, "lg"),
      el("div", { className: "set-text" }, [el("div", { className: "set-label", textContent: p.name }),
        el("div", { className: "set-desc", textContent: statsText(p) + (p.id === syncOwner ? ", synced" : "") })]),
      el("div", { className: "row-btns" }, [
        on ? el("span", { className: "in-use", textContent: "In use" }) : el("button", { className: "btn", textContent: "Switch", on: { click: () => switchToProfile(p) } }),
        el("button", { className: "iconbtn flat", title: "Edit name, colour and icon", "aria-label": `Edit ${p.name}`, html: svgIcon("edit", 15), on: { click: () => editProfileDialog(p) } }),
        el("button", { className: "iconbtn flat", title: "More", "aria-label": `More for ${p.name}`, html: svgIcon("more", 16), on: { click: e => openMenu(e.currentTarget, [
          { icon: "edit", label: "Edit name, colour and icon", action: () => editProfileDialog(p) },
          on ? { heading: "Switch away to delete it" } : { icon: "trash", label: "Delete profile", danger: true, action: () => removeProfile(p) }
        ], { title: p.name, icon: p.icon || "user" }) } })
      ])
    ]);
  });
  return [
    toggle,
    section("Your profiles", rows),
    section("When you switch profile", [
      row("Open tabs", settings.profileTabs === "window"
        ? "The windows you leave stay open. They’re saved now, and again after you switch back"
        : "Saved to the profile you leave, either way", segText("profileTabs", [["swap", "Swap them"], ["window", "New window"]])),
      row("Separate appearance", "Each profile keeps its own theme, accent and layout style", switchCtl("profileAppearance"))
    ]),
    syncOwner ? el("p", { className: "set-intro", textContent: `Sync only runs in “${(profiles.list.find(p => p.id === syncOwner) || {}).name}”, so profiles never mix. It waits while you’re in another one` }) : null
  ].filter(Boolean);
}

function newProfileForm() {
  profileDraft = profileDraft || emptyDraft();
  const d = profileDraft;
  const name = el("input", { type: "text", id: "newProfileName", className: "field", value: d.name, maxLength: 40, placeholder: "Name", "aria-label": "Name", autocomplete: "off" });
  const create = el("button", { className: "btn primary", textContent: "Create profile", disabled: !d.name.trim() });
  name.addEventListener("input", () => { d.name = name.value; create.disabled = !d.name.trim(); });
  name.addEventListener("keydown", e => { if (e.key === "Enter" && !create.disabled) create.click(); });
  const wfN = Object.keys(state.workflows).length;
  const starts = [["empty", "Nothing", "An empty board"], ["tabs", "The tabs open now", "Saved as its first workflow"],
    ["copy", `A copy of ${activeProfile().name}`, `${wfN === 1 ? "Its workflow" : `All ${wfN} workflows`}, ${activeProfile().name} stays as it is`]];
  const radios = el("div", { className: "starts", role: "radiogroup", "aria-label": "Start with" }, starts.map(([v, label, desc]) => el("label", { className: "start" }, [
    el("input", { type: "radio", name: "profileStart", value: v, checked: d.start === v, on: { change: () => { d.start = v; } } }),
    el("span", {}, [el("span", { textContent: label }), el("small", { textContent: desc })])
  ])));
  create.addEventListener("click", async () => {
    create.disabled = true;
    const r = await send("createProfile", { name: d.name, color: d.color, icon: d.icon, start: d.start });
    if (!r.ok) { create.disabled = false; return toast("Couldn’t create it: " + (r.error || "try again")); }
    const made = { id: r.result, name: d.name.trim() };
    profileDraft = null;
    await loadProfiles();
    renderSettings();
    toast(`Created “${made.name}”`, { label: "Switch to it", run: () => switchToProfile(made) });
  });
  return el("section", { className: "side-panel" }, [
    el("h2", { textContent: "New profile" }),
    el("div", { className: "side-label", textContent: "Name" }), name,
    el("div", { className: "side-label", textContent: "Colour" }), colorPicker(d.color, c => { d.color = c; }),
    el("div", { className: "side-label", textContent: "Icon" }), iconPicker(d.icon, n => { d.icon = n; }),
    el("div", { className: "side-label", textContent: "Start with" }), radios,
    el("div", { className: "side-foot" }, [create,
      el("button", { className: "btn", textContent: "Clear", on: { click: () => { profileDraft = null; renderSettings(); } } })])
  ]);
}

function editProfileDialog(p) {
  const m = $("modal");
  let color = p.color, icon = p.icon || "";
  const input = el("input", { type: "text", value: p.name, maxLength: 40 });
  const save = async () => {
    if (!input.value.trim()) return input.focus();
    closeModal();
    const r = await send("editProfile", { id: p.id, name: input.value, color, icon });
    if (!r.ok) toast("Couldn’t save: " + r.error);
    await loadProfiles();
    renderSettings();
  };
  input.addEventListener("keydown", e => { if (e.key === "Enter") save(); });
  m.replaceChildren(el("div", { className: "dialog", role: "dialog", "aria-modal": "true" }, [
    dialogTitle("Edit profile", p.icon || "user"),
    el("div", { className: "side-label", textContent: "Name" }), el("div", { className: "field" }, [input]),
    el("div", { className: "side-label", textContent: "Colour" }), colorPicker(color, c => { color = c; }),
    el("div", { className: "side-label", textContent: "Icon" }), iconPicker(icon, n => { icon = n; }),
    el("div", { className: "buttons" }, [el("button", { className: "btn ghost", textContent: "Cancel", on: { click: closeModal } }),
      el("button", { className: "btn primary", textContent: "Save", on: { click: save } })])
  ]));
  m.classList.remove("hidden");
  m.onmousedown = e => { if (e.target === m) closeModal(); };
  m._cancel = closeModal;
  setTimeout(() => { input.focus(); input.select(); }, 0);
}

async function removeProfile(p) {
  const s = profileStats[p.id] || { workflows: 0 };
  if (!(await confirmDialog(`Delete the profile “${p.name}”?`,
    s.workflows ? `Its ${plural(s.workflows, "workflow")}, canvas and history are removed. One backup of its workflows is kept in Settings → Backups.` : "It has no workflows.",
    "Delete profile", true))) return;
  const r = await send("deleteProfile", { id: p.id });
  toast(r.ok ? `Deleted “${p.name}”` : r.error || "Couldn’t delete it");
  await loadProfiles();
  renderSettings();
}
