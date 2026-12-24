<div align="center">

<img src="icons/icon128.png" alt="" width="72" height="72">

# Tab Workflows

Save the tabs of each project as a workflow, and switch between them in one click.

[**Add to Chrome**](https://chromewebstore.google.com/detail/ipfjagejbpcgddgbcpllbiahgaljmclg) &nbsp;·&nbsp; [What's new](CHANGELOG.md) &nbsp;·&nbsp; [Report a bug](https://github.com/reapertakumi/Tab-Workflows/issues)

Free, with no account, ads or tracking. For Chrome, Edge, Brave and other Chromium browsers.

</div>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="store-assets/readme/classic-board-light.webp">
  <img src="store-assets/readme/classic-board-dark.webp" alt="The Session Manager with six workflows on a board, each with its tabs" width="100%">
</picture>

## How it works

<img src="store-assets/readme/popup.webp" alt="The popup with a list of workflows and an Open button on each" width="300" align="right">

**1. Save.** Open the tabs you need for something, click the extension and choose **Save current**. That's a workflow.

**2. Switch.** Click **Open** on another workflow. The tabs you have are saved and closed, and the other ones open in the same window, in the same order and tab groups.

**3. Forget about it.** Every change to your tabs is saved into the workflow you're in. Closed the browser, or deleted something by mistake? It's still there.

Only the tab you look at loads, so switching stays fast with large workflows. If you'd rather keep several open at once, each workflow can have its own window.

<br clear="both">

## Make it look the way you like

Three styles, on a board, in a list or on an endless canvas. Light, dark or following your system.

| Folders | Classic | Sites |
|:---:|:---:|:---:|
| <img src="store-assets/readme/style-folders.webp" alt="Folders: coloured folders with one line per tab"> | <img src="store-assets/readme/style-classic.webp" alt="Classic: cards with an icon and the address below each tab"> | <img src="store-assets/readme/style-sites.webp" alt="Sites: tabs grouped by website"> |

## Find any tab from anywhere

Press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>K</kbd> on any website to search all your saved tabs, open a workflow or run a command. Pick a simple list, one with a preview, or a panel at the side.

| Preview | Side panel |
|:---:|:---:|
| <img src="store-assets/readme/panel-preview.webp" alt="Command panel with a list on the left and the selected workflow's tabs on the right"> | <img src="store-assets/readme/panel-side.webp" alt="Command panel at the right edge, with a workflow unfolded and command buttons at the bottom"> |

| Shortcut | What it does |
|---|---|
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>K</kbd> | Command panel on any website |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>M</kbd> | Open the Session Manager |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>D</kbd> | Add a divider after the current tab |
| <kbd>Ctrl</kbd> <kbd>K</kbd>, <kbd>/</kbd>, <kbd>Ctrl</kbd> <kbd>Z</kbd> | Command panel, search and undo in the Session Manager |

All of them can be changed. On a Mac, use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd>.

## Everything else

- **Organise:** drag tabs between workflows, select several at once, remove duplicates, sort by title or website, and add notes, tags, colours and icons.
- **Undo:** each of the last 25 changes can be undone on its own. ⋯ → History shows a workflow's earlier versions by day, with the tabs that were removed. Deleted workflows and tabs stay in the trash for 30 days.
- **Backups:** made every day, with the last 10 kept. They can also be saved to your Downloads folder.
- **Profiles:** separate sets of workflows, for example Personal and Work. Off until you turn them on in Settings.
- **Dividers:** named, coloured tabs that split up your tab strip.
- **Right-click menu:** send a page or a link straight into a workflow.
- **Import and export:** all workflows as a file, or a plain list of links.

## Sync, if you want it

Sync is off until you choose a method in Settings → Sync. Except with a Chrome profile, workflows are encrypted with your passphrase (AES-256) before they leave the browser, so the storage can't read them.

| Method | Works in | Good to know |
|---|---|---|
| Chrome profile | Chrome | Uses your Chrome account. Room for about 100 KB. |
| Shared folder | Chrome, Helium, Brave | A folder on this computer or in Dropbox, OneDrive or Google Drive. Syncs while the Session Manager is open. |
| GitHub Gist | All | A private gist on your GitHub account. |
| WebDAV | All | Nextcloud, Koofr, ownCloud and others. |
| Your own server | All | A free Cloudflare Worker. See the [setup guide](sync-server/README.md). |

<details>
<summary>More about syncing</summary>

- Use the same passphrase in every browser. To change it, save the new one in each browser and use **Overwrite synced copy** once.
- The newest version of each workflow wins, and deletions carry over.
- **Chrome profile:** sign in to Chrome itself, not only to google.com, and turn on sync for **Extensions**.
- **Shared folder in Brave:** first enable `brave://flags/#file-system-access-api`.
- **GitHub Gist:** the token only needs the `gist` scope.

</details>

## Privacy

Your workflows are stored in your browser. Nothing is collected or sold, and there are no analytics. Your workflows leave your computer only if you turn on sync, and then only to the place you chose. Website icons come from Chrome's own cache.

<details>
<summary>What each permission is for</summary>

| Permission | Used for |
|---|---|
| `tabs` | Saving the address and title of your open tabs, and opening, moving and closing tabs when you switch |
| `tabGroups` | Saving and restoring tab groups with their name and colour |
| `storage`, `unlimitedStorage` | Keeping workflows, settings, undo history, trash and backups |
| `alarms` | Making backups and syncing on time |
| `favicon` | Showing website icons from Chrome's cache |
| `contextMenus` | The right-click menu. It sees only the address and title of the page or link you clicked, and only when you pick an item |
| `activeTab`, `scripting` | Showing the command panel on the page you're on when you press the shortcut. It reads nothing from the page |
| `downloads` (optional) | Asked only if you save backups to your Downloads folder |
| Access to a website (optional) | Asked only for the address of your own sync storage |

</details>

The details are in the [privacy policy](SECURITY.md).

## Install without the store

1. Download the ZIP from [Releases](https://github.com/reapertakumi/Tab-Workflows/releases) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder.

## For developers

Plain JavaScript (Manifest V3) with no build step and no dependencies. Clone the repository, load the folder as above, and reload the extension after a change.

```bash
git clone https://github.com/reapertakumi/Tab-Workflows.git
node tests/profiles.test.js
node tests/whats-new.test.js
```

<details>
<summary>Which file does what</summary>

| File | Purpose |
|---|---|
| `background.js` | Autosave, switching, and every change to workflows and tabs |
| `bg-extras.js` | Undo, trash, tab groups, backups and sync in the background |
| `profiles.js`, `profiles-ui.js` | Profiles |
| `sync-core.js`, `webdav.js` | Encrypting and merging, and the WebDAV client |
| `context-menu.js` | The right-click menu |
| `popup.*` | The toolbar popup |
| `history.js` | ⋯ → History of a workflow, in the popup and the Session Manager |
| `manager.*`, `manager-design.css` | The Session Manager |
| `cards.js` | The Folders and Sites styles |
| `divider.*` | The divider tabs |
| `palette.*`, `page-palette.*` | The command panel, and the version for websites |
| `settings.js`, `theme.*`, `icons.js` | Shared settings, colours and icons |
| `whats-new.md` | The notes shown after an update |
| `sync-server/` | The Cloudflare Worker for syncing through your own server |
| `tests/`, `store-assets/` | Tests and pictures, not part of the extension |

</details>

Found a bug or have an idea? [Open an issue](https://github.com/reapertakumi/Tab-Workflows/issues). Pull requests are welcome.
