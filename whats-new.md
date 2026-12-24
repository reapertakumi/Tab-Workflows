# What's new

The short list shown in the "What's new" window after an update. CHANGELOG.md has the details.

## 1.0.9

### Added
* **New popup.** One line per workflow. Click a workflow to open it, unfold it to see its tabs. Four more styles: Tiles, Side rail, Search first, which finds any tab as you type, and Old, the popup you know.
* **Settings → Popup.** Choose the style, the width, buttons at the top or bottom and what the popup shows, with a live preview. Workflows you unfold stay unfolded.
* **History of a workflow.** ⋯ → History shows its earlier versions by day and the tabs that were removed. Put one tab back, or go back to a whole version.

### Changed
* Undo only undoes the one change you pick. Everything else, also newer changes, stays as it is.
* Autosave, Edit, Reorder and Hide are in the ⋯ menu of the popup.

### Fixed
* Closing or moving a tab right after others changed never hits a different tab.
* "Remove duplicates" no longer removes dividers or loses labels.
* A browser that starts without your last tabs no longer overwrites the workflow you were in.
* Choosing the workflow you're already in no longer closes its tabs.
* A slow sync server no longer blocks saving and switching.
* "New window" mode: tabs of other windows no longer end up in the wrong workflow.
* Undo and deleted unsorted tabs are no longer reversed by sync.
* Many smaller fixes. CHANGELOG.md has them all.

## 1.0.8

### Added
* **Profiles.** Separate sets of workflows, for example Personal and Work, each with its own colour and icon. Off until you turn them on in Settings → Profiles.
* **Layout styles.** Folders is the new look. Classic (the one you know) and Sites are in Settings → Appearance. Menus and dialogs follow the style.
* **Command panel styles.** Classic, Preview or Side panel, in Settings → Appearance. They work on websites too.
* **More icons and colours.** 99 icons and 18 colours for your workflows.
* **Search in Settings.** Type to find a setting on any page.
* **Restore only this.** Bring back one deleted item in History and keep the changes you made after it.
* **What's new.** This window, after every update. Open it again in Settings → About.

### Changed
* New top bar, and redesigned Settings, History and "New tab" window.
* Board, List and Canvas, light and dark, and the tabs in History switch smoothly.

### Removed
* The line with the number of workflows and saved tabs at the top.

### Fixed
* The text in the command palette no longer jumps when it opens.
* Workflows moved on the canvas in one Session Manager tab stay where you put them when a second one is open.
* Clicking anywhere outside an open menu closes it.
