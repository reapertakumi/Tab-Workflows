// Applies theme/accent/background/density to <html> and builds the theme toggle.
// Needs settings.js (and icons.js for themeToggle) loaded first.
const THEME_CACHE_KEY = "tm-settings";

function applyAppearance(s) {
  const r = document.documentElement;
  if (s.theme === "light" || s.theme === "dark") r.dataset.theme = s.theme;
  else delete r.dataset.theme;
  r.dataset.accent = s.accent || "mono";
  r.dataset.bg = s.background || "dots";
  // "Tab display" belongs to the Classic layout style; Folders and Sites have their own rows.
  r.dataset.style = s.layoutStyle || DEFAULT_SETTINGS.layoutStyle;
  r.dataset.density = r.dataset.style === "classic" ? s.density || "comfortable" : "comfortable";
  if (s.reduceMotion) r.dataset.motion = "reduce";
  else delete r.dataset.motion;
}

// Fast path: apply the cached settings synchronously to avoid a flash of the wrong theme.
try {
  const cached = JSON.parse(localStorage.getItem(THEME_CACHE_KEY) || "null");
  if (cached) applyAppearance({ ...DEFAULT_SETTINGS, ...cached });
} catch (_) {}

const settingsListeners = [];
let lastSettings = null;
// Listeners registered after settings already arrived get them immediately.
function onSettings(fn) {
  settingsListeners.push(fn);
  if (lastSettings) fn(lastSettings);
}

let newestSettings = null;
function publishSettings(s) {
  const old = lastSettings;
  newestSettings = s;
  // Always the newest: an animated change is applied a frame later, and another one may have come by then.
  const apply = () => {
    const now = newestSettings;
    lastSettings = now;
    applyAppearance(now);
    try { localStorage.setItem(THEME_CACHE_KEY, JSON.stringify(now)); } catch (_) {}
    settingsListeners.forEach(fn => fn(now));
  };
  const dark = x => x.theme === "dark" || (x.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  const kind = !old ? "" : dark(old) !== dark(s) ? "theme" : old.display !== s.display && moveCards ? "layout" : "";
  if (!kind || !motionOk(s)) return apply();
  if (kind === "layout") moveCards(apply);
  else smoothly(apply, s);
}

// Light/dark spreads out from the theme button; Board, List and Canvas move the workflows to their new places.
// The styles are in theme.css.
let moveCards = null;            // set by the Session Manager: makes the change and moves the cards
const motionOk = s => !document.hidden && !(s && s.reduceMotion) && !matchMedia("(prefers-reduced-motion: reduce)").matches;
// Nothing is set on <html> for this (an attribute or a variable there makes the browser restyle everything once more
// at the start and at the end). A style sheet, as animate() on the new picture repaints the page in every frame.
let sweep = null;
function smoothly(change, s) {
  if (!document.startViewTransition || !motionOk(s)) return change();
  const b = document.querySelector(".theme-btn"), at = b && b.getBoundingClientRect(), shown = at && at.width;
  const x = shown ? at.left + at.width / 2 : innerWidth / 2, y = shown ? at.top + at.height / 2 : 0;
  const far = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)));     // just past the farthest corner
  sweep = sweep || document.head.appendChild(document.createElement("style"));
  sweep.textContent = `@keyframes vt-sweep { from { clip-path: circle(0 at ${x}px ${y}px); } to { clip-path: circle(${far}px at ${x}px ${y}px); } }
    ::view-transition-new(root) { animation: vt-sweep .55s cubic-bezier(.45, .05, .35, 1) both; }`;
  const t = document.startViewTransition(() => {
    change();
    // No separate colour fades of cards and buttons underneath.
    for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  });
  for (const p of [t.ready, t.finished]) p.catch(() => {});       // skipped, e.g. because the next change came already
}

getSettings().then(publishSettings);
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && ch.settings) publishSettings({ ...DEFAULT_SETTINGS, ...(ch.settings.newValue || {}) });
});

// One button that cycles System → Light → Dark; its icon shows the current choice.
const THEME_CYCLE = [
  ["system", "monitor", "System"],
  ["light", "sun", "Light"],
  ["dark", "moon", "Dark"]
];

function themeToggle() {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "iconbtn theme-btn";
  let current = "system";
  const paint = s => {
    current = s.theme || "system";
    const i = Math.max(0, THEME_CYCLE.findIndex(([v]) => v === current));
    const [, icon, label] = THEME_CYCLE[i];
    const next = THEME_CYCLE[(i + 1) % THEME_CYCLE.length][2];
    b.innerHTML = svgIcon(icon, 16);
    b.title = `Theme: ${label} (click for ${next})`;
    b.setAttribute("aria-label", b.title);
  };
  b.addEventListener("click", () => {
    const i = Math.max(0, THEME_CYCLE.findIndex(([v]) => v === current));
    const next = THEME_CYCLE[(i + 1) % THEME_CYCLE.length][0];
    paint({ theme: next });          // instant feedback
    setSetting("theme", next);
  });
  onSettings(paint);
  try { paint({ ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(THEME_CACHE_KEY) || "{}") }); } catch (_) { paint(DEFAULT_SETTINGS); }
  return b;
}
