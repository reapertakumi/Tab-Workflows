# Changelog

## 1.0.9

### Added
* **New popup**, in five styles:
  * Compact list: one line per workflow, the open one on top. This is the default.
  * Tiles: the open workflow as a bright panel, the others as tiles.
  * Side rail: icons on the left, tabs on the right.
  * Search first: opens with the cursor in a search field. Type to find any workflow or tab, choose with the arrow keys and Enter, or press a workflow's number to open it.
  * Old: the cards from before 1.0.9.
* **Settings → Popup.** Style, buttons at the top or bottom, width, open workflow first, show its tabs right away, remember what's unfolded, websites, divider button and hidden workflows, with a live preview.
* **The popup remembers what you unfolded.** Workflows with their tabs shown still show them the next time you open it.
* **History of a workflow.** ⋯ → History, in the popup and the Session Manager, lists earlier versions by day with the tabs that were removed. "Put back" returns one tab, "Go back" the whole version. Versions are kept for 30 days in this browser: up to 30 for the last 24 hours, then 3 a day. This replaces "Backup copies".

### Changed
* **Undo only undoes one change.** In History, any change can be undone on its own; workflows and changes made since then stay. "Restore only this" is gone, as every undo now works that way. "Undo" in a message undoes the change that message is about, also after later changes.
* Removing or moving ticked tabs of several workflows is one change in History.
* Syncing no longer holds up saving and switching, and gives up on a server that doesn't answer within 25 seconds.
* Exported files also contain colour, tags, note and "hidden".

### Removed
* Websites can no longer load site icons through the extension, which could have told them which sites you visited. The command panel on websites gets its icons from the extension itself.

### Fixed
* Undo made workflows created after the change disappear, left extra windows open, was reversed for pinned tabs and by sync, and didn't make a deleted open workflow the active one again.
* Closing a tab in the popup or Session Manager could close another one when tabs had just changed or a window was closed. Ticked tabs now stay ticked when others close.
* "Remove duplicates" removed dividers, and pages of web apps such as Gmail's Inbox and Sent.
* Popup: a Delete question took the keyboard while you typed the name of a new workflow.
* When the browser started without your last tabs, the start page was saved over the workflow you were in. Now you're in no workflow until you open one.
* Choosing the workflow you're already in from the command palette closed and reopened all its tabs, and unsaved tabs were lost.
* If opening a workflow fails before your tabs are closed, you stay in the workflow you were in.
* "New window" mode: deleting a workflow open in another window, or opening one while your tabs weren't in a workflow, saved those tabs in the wrong workflow. The active workflow is also updated after the extension was idle.
* "New window" mode: an update of the extension could add a window to a similar workflow, and a workflow deleted in another browser left its window behind, so "Save as new" made an empty workflow.
* A browser crash while switching can no longer save the wrong tabs in the workflow you were leaving.
* "Save & open" doesn't open the other workflow if saving failed.
* Sync: deleted unsorted tabs came back, a change to pinned tabs alone wasn't uploaded, and "Sync layout" left out the canvas positions of Folders and Sites.
* Chrome sync: a copy from another computer that wasn't merged yet could be overwritten. Shared folder: a deleted unsorted tab came back.
* Restoring an exported file deleted your unsorted tabs, which such a file doesn't contain.
* Restoring an exported file as a backup made workflows that couldn't be opened or deleted. Damaged files are now checked first.
* Export and import lost colour, tags and notes.
* With autosave off, clicking a tab of the open workflow opened it twice.
* Reordering tabs could change which tab is in front when you open the workflow.
* Canvas: "Tidy up" wasn't saved. "Add tab": what you typed disappeared when the board was redrawn.
* Editing or removing a label could change another tab when tabs had moved.
* "Remove duplicates" lost labels and could change which tab is in front.
* Pinned tabs brought back from the trash or the history went to the end or lost their pin.
* Closing a tab group with autosave off added a change to History, and undoing it doubled the tabs.
* The name of a divider was lost if you left its tab within half a second.
* "Backup saved" was shown even when the backup failed. The popup now also says when something didn't work.
* The divider shortcut was shown wrongly, the ✓ on the toolbar icon could stay, pressing Ctrl+K twice quickly could leave a second palette, and messages said "Deleted" or "Added" when it had failed.

## 1.0.8

### Added
* **Profiles.** Keep separate sets of workflows, for example Personal, Work and School. Each profile has its own workflows, unsorted tabs, canvas, history and trash. Off by default: turn on "Use profiles" in Settings → Profiles. Then switch from the button next to "Session Manager"; create, rename and delete them, and give each its own colour and icon, in Settings → Profiles. A new profile starts empty, with the tabs you have open, or as a copy of the one in use.
  * Turning profiles off again only hides the switcher: you stay in the profile in use and the others are kept.
  * Your workflows so far are the profile "Personal". A backup is made before the first extra profile is created.
  * When you switch, your open tabs are saved with the profile you leave and swapped for the other one's. With "New window" the windows you leave stay open instead.
  * With "Separate appearance" each profile keeps its own theme, accent colour, background and layout.
  * Sync belongs to one profile, the one in use when you turn sync on. In the others it waits, so profiles never mix. Backups show which profile they're from and are restored in that profile.
* **Layout style.** Settings → Appearance has a new choice for how a workflow looks, in Board, List and Canvas:
  * Folders: a coloured folder with one line per tab. This is the new default.
  * Classic: the cards you know. Pick it to get the look of 1.0.7 back, with your places on the canvas.
  * Sites: tabs grouped by website, with the open workflow as the one bright panel. The order of your tabs isn't changed. Labels aren't shown in this style.
  * Folders and Sites show long workflows shortened, with "Show more tabs", and each keeps its own places on the canvas.
  * Menus, dialogs, tips, the command palette in the Session Manager and the bar for selected tabs follow the style too: small folders in the colour of the workflow, or bright panels with the actions under headings.
* **Command panel styles.** Settings → Appearance has a new choice for the command palette, in the Session Manager and on websites:
  * Classic: the one you know, still the default.
  * Preview: the selected workflow's tabs, or the selected tab's workflow and neighbours, are shown on the right.
  * Side panel: at the right edge of the window. Workflows unfold to show their tabs, and common commands are buttons at the bottom.
* **More icons and colours.** 99 icons instead of 40, and 18 colour labels for workflows instead of 9. The icons can also be used on divider tabs.
* **Search in Settings.**
* **What's new.** After every update, and after installing, the first thing the Session Manager shows is a window with what was added, changed, removed and fixed. Settings → About opens it again.
* **Restore only this.** In History, a deletion can be brought back without undoing the changes you made after it.

### Changed
* New top bar for the Session Manager.
* Switching between Board, List and Canvas moves the workflows smoothly to their new places, and light and dark spread out from the theme button. Both follow "Reduce motion".
* Folders and Sites are drawn several times faster, so switching views, styles and light/dark no longer stutters.
* The window for adding a tab is redesigned: the link comes first and shows the website's icon, and you pick the workflow from a list with its icon and colour.
* Settings is redesigned: layouts and backgrounds are chosen from pictures, with a small live preview of your board.
* History is redesigned: Changes, Tab groups and Trash are tabs that slide when you switch, changes are listed by day, and the one you select shows its tabs and marks what an undo would include.

### Removed
* The line with the number of workflows and saved tabs, and whether autosave is on, at the top of the Session Manager.

### Fixed
* Clicking anywhere outside an open menu closes it, also on the canvas, and clicking the profile button again closes its menu.
* The text in the command palette no longer jumps into place when it opens.
* Moving workflows on the canvas in one Session Manager tab is no longer overwritten by another one that's still open.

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
