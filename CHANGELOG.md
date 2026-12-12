# Changelog

## 1.0.7

### Added
* **Backups on your sync storage.** With sync through a shared folder, GitHub Gist, your own server or WebDAV, every backup is also saved there, encrypted with your sync passphrase, next to the sync file (GitHub Gist: in a second private gist). Settings → Backups → Show lists them, and each one can be restored in any browser that syncs there. If another browser has just made a backup, an automatic one is skipped, so they don't pile up. Turn it off with "Also back up to your sync storage".
* **Choose how often backups are made and how many are kept.** Settings → Backups has "Back up every" (1 hour to 1 week, default 1 day) and "Keep" (3 to 50, default 10). Older backups are deleted, both in this browser and on your sync storage.
* **Restore a backup from a file.** Settings → Backups → Restore from a file takes a backup from your computer: one saved to Downloads, a downloaded backup, an export, or an encrypted backup copied from your sync storage. If it was encrypted with another passphrase, you're asked for it. Like every restore, it can be undone.
* **Remove a browser from sync.** Under Connected browsers, every other browser has a Remove button. The next time that browser syncs, it stops syncing and forgets its login, and its Sync page says why. Its workflows stay there, and you can connect it again any time.
* **More detailed History.** Recent changes now say what happened, for example "Moved “anthropics/skills” from “Work” to “Research”", "Copied …", "Removed 3 tabs from …", "Deleted “Work” (12 tabs)" or "Renamed … to …". Entries that involve tabs, such as closing a tab group, removing, moving or copying tabs, or deleting a workflow, have a small arrow next to the label that shows those tabs; each one opens on click.

### Changed
* WebDAV: access is now asked for the exact address and port. A new address on the same computer with another port (e.g. :9999 instead of :8086) now asks again instead of saying it's already allowed.
* The popup keeps room for its scrollbar from the start, so it no longer shifts sideways when you have 6 or more workflows.

## 1.0.6

### Added
* **Shortcut for the Session Manager.** "Open the Tab Session Manager" is on the browser's shortcuts page (default Alt+Shift+M). It switches to the manager if it's already open, otherwise opens it.
* **Layout sync.** With sync on, collapsed workflows, canvas positions and sizes, and board column width are shared between your browsers. The newest change wins. Turn it off with Settings → Appearance → Sync layout (on by default).
* **Connected browsers (experimental).** The Sync page lists the browsers using the same synced copy, for Shared folder, GitHub Gist, your own server and WebDAV.

### Changed
* The default shortcut for inserting a divider tab is now Ctrl+Shift+D. This applies to new installs; an existing shortcut isn't changed.
* Opening a workflow now reveals its tabs without fading or sliding them.

### Fixed
* On the canvas, opening a workflow no longer covers the ones below it: they move further down.
* Tabs no longer jump after a workflow finishes opening.
* Ticking or unticking a tab no longer scrolls the workflow back to the top.

## 1.0.5

### Added
* **Command palette on any website.** Press Ctrl+Shift+K on any page and the command palette opens in the middle of the screen, on top of the page. The page behind is dimmed, not blurred. It does everything the Ctrl+K palette in the Session Manager does: search every tab in every workflow, switch workflows and run any command. Commands that need the Session Manager, like New workflow, Settings or Export, open it and run there. Keys you type in it never trigger the website's own shortcuts. Press Esc, click outside or press Ctrl+Shift+K again to close it. On pages extensions can't open anything on (chrome:// pages, the New Tab page, the Web Store), the Session Manager's palette opens instead. Tab Workflows can only see the tab you pressed the shortcut on, and only at that moment, so it still doesn't need access to your websites.
* **Don't copy a pinned tab to other workflows.** With Keep pinned tabs open on, right-click a pinned tab at the top of a workflow and choose "Don't copy to other workflows". It stays pinned in the window it's in, but it isn't copied into workflows or windows you open, or onto your other browsers. Choose "Copy to other workflows again" to undo it.
* **Leave out pinned tabs for a whole workflow.** With Keep pinned tabs open on, a workflow's ⋯ menu has "Leave out pinned tabs". That workflow then keeps its own pinned tabs and saves them, so they close when you switch away. Pinned tabs from other workflows don't come into it, and its pinned tabs aren't shared with anything else. Its card shows an OWN PINS label. Choose "Share pinned tabs again" to turn it off. When you switch back to a normal workflow, your shared pinned tabs come back.
* Settings → Keyboard shows the shortcut for the command palette on websites, with a button to change it.

### Changed
* **Ctrl+Shift+K now opens the command palette instead of the popup.** The popup has no shortcut by default now. You can give it one at chrome://extensions/shortcuts ("Open Tab Workflows"). If you updated and Ctrl+Shift+K still opens the popup, Chrome kept your old shortcut. Set Ctrl+Shift+K for "Command palette on the page you're on" there.

## 1.0.4

### Added
* **Select tabs by hovering.** Hover a tab and its site icon turns into a checkbox. Once one tab is ticked, every tab shows a checkbox, and clicking a row ticks it too. Shift+click ticks a range, Ctrl+click ticks a tab straight away, and Esc clears the selection. You can tick tabs in several workflows at once.
* **Selection bar.** While tabs are ticked, a bar at the bottom of the page shows how many are selected, with Move to…, Copy to…, Open, Copy links, Trash, Select all / Deselect all and ✕ to close it.
* **Drag several tabs at once.** Dragging one of the ticked tabs takes all of them along, shown as a stack with a count, and drops them exactly where you let go – also inside the same workflow. Hold Ctrl while dropping to copy them.
* **Right-click menu on tabs.** Open, Edit name and link, Copy link, Move to…, Copy to…, Duplicate, Add a divider above, Pin tab / Unpin tab, Select and Remove. Right-click a ticked tab to act on every ticked tab.
* **Keep pinned tabs open** (Settings → Switching, off by default). Pinned tabs belong to no workflow: switching only closes and opens your normal tabs, and pinned tabs stay. Unpin a tab to make it part of the workflow you're in. Pinned tabs can stay in their window, be copied into every workflow you open, be copied into every new browser window (also ones you open yourself), or do that and stay the same on all your browsers through sync.
* **Pinned tabs show in every workflow.** With Keep pinned tabs open on, each workflow lists your pinned tabs at the top. Double-click one to go to it, or right-click to unpin or close it.
* **Older workflows with pinned tabs saved in them.** When you open one, you're asked whether to pin those tabs, open them as normal tabs or remove them from the workflow. Tick "Do this every time", or set it in Settings → Switching.

### Changed
* **Collapsing and expanding a workflow is animated.** The workflow glides open and closed instead of jumping.
* The "Select tabs" checkbox above the first tab and the buttons that replaced a workflow's header while selecting are gone – the checkboxes and the selection bar do this now.

### Fixed
* **Empty space after moving tabs out of a workflow.** On the canvas, a workflow you had resized kept its height after tabs were moved out, leaving a big gap. It now shrinks to fit its tabs; the size you dragged it to is the most it grows to.
