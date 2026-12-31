# DownloadLens

Firefox extension by **Arkadiusz Pajda (artllex), 2026**.

Canonical repository: https://github.com/artllex/DownloadLens

The legacy extension ID `download-router@artllex`, native-host names and
AutoConfig ownership markers are intentionally retained for upgrade compatibility.
They are internal identifiers, not the product name. Previously published 1.3.6
packages retain their original bytes and checksums; their old GitHub links redirect
to this renamed repository. Source links on the main branch use the new URL.

Route downloads by filename or website, with optional ChatGPT conversation folders.
Filename rules take priority by default; Advanced offers a shared priority order.
Includes PL/EN settings, combined filename/website conditions,
and a switch for the built-in ChatGPT rule. Existing settings retain their precedence.

## DownloadLens 1.3.7 and Windows Support 1.2.7

Close Firefox and run `dist/DownloadLens-Support-Setup-1.2.7.exe` to update the
Windows host and the browser integration. This also repairs a legacy host
registration. Keep your existing folders and rules.

Install DownloadLens 1.3.7 from [Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/downloadlens/)
or use the Mozilla-signed XPI in the [GitHub release](https://github.com/artllex/DownloadLens/releases/tag/v1.3.7).
Update without uninstalling to preserve your settings. Windows Support is required for routing.

Configuration backup has dedicated, visible Export and Import buttons. Import stages changes
in the form; review destinations and Save to apply. Consent and activity are excluded.
Folder paths accept `{domain}`, `{year}` and `{month}`. A filename rule's Advanced
section can restrict the match to one website (including subdomains).

The context menu's “DownloadLens — Save to…” starts a user-requested HTTP(S)
download and moves it with existing native support. Use the website's normal button
for generated blob/data URLs, container tabs, or downloads requiring special requests.
Automatic routing never cancels/re-downloads files. Completed blob/data files can
still match filename rules or a verified source context, without passing their opaque
URL payload to the native host. Other URL schemes are left untouched.

For each relocated file, the Windows host waits up to four seconds for a
matching Firefox confirmation. An amber badge means that the file was saved
but the new location could not be confirmed. Use the toolbar popup to show
the latest saved file in Explorer. An older host cannot confirm updates.
The panel and Library use the new path for matching public downloads.
Firefox may omit generated blob/data entries after restart. We do not add
synthetic history entries or rewrite unrelated past downloads.

This repository owns the extension **and its Windows native host / AutoConfig integration**.
Install DownloadLens Support, then the separate XPI. Firefox Enhancements is
not required for routing or the extension's Explorer reveal button.

Support 1.2.7 includes ZIP extraction and confirmed file deletion in the native
panel and Library, as well as its own Firefox AutoConfig module for native
download-path synchronization and pre-collision filename capture. It adds no
unrelated browser features and does not require Firefox Enhancements. Close Firefox
before installation; UAC is required only for integration in its program directory.
Firefox Enhancements 0.1.18 can run alongside Support 1.2.7 using cooperative
loaders. Unknown or incompatible AutoConfig is rejected without overwriting it.
Build the support installer with
`Build-Support.ps1 -Compiler <path-to-ISCC.exe>`. See `support/README.txt`.

## Build and test

Run `Build.ps1` in PowerShell to create `dist/DownloadLens-1.3.7.xpi`.
Run `node tests/firefox-extension.test.js` and `node tests/filename-rules.test.js`.
Run `node tests/location-sync.test.cjs` for path matching, retries and collision
handling. In PowerShell, run `./tests/host-sync.test.ps1` after building the host
and `./tests/firefox-integration.test.ps1` for isolated installer checks.
The optional UI test requires Playwright and Microsoft Edge.

Local builds are unsigned and can be loaded temporarily in `about:debugging`.
SHA256SUMS.txt covers the published Mozilla-signed XPI and the Windows installer and review source archive.
The separate AutoConfig integration disables the AutoConfig sandbox, not the web-content sandbox.
The extension ID remains `download-router@artllex`.
Updating this extension does not require reinstalling Firefox Enhancements unless
the native protocol changes. Existing settings remain in Firefox extension storage.

## Project split

Extracted from the extension in ChatGPT-Workspace-Setup. Historical source:
https://github.com/artllex/ChatGPT-Workspace-Setup/commit/97229e4d53ab217d5fe5031e18450e7c79c349c1
New changes and extension releases belong here. The original repository and its
published history are not deleted or rewritten.

MIT license. [GitHub](https://github.com/artllex) · [LinkedIn](https://www.linkedin.com/in/arkadiusz-pajda)

