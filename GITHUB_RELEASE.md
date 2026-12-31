# DownloadLens 1.3.7

Open a moved download or show it in its new folder directly from the Firefox Downloads panel and Library. This update fixes path tracking for generated files, repeated filenames and redirects. A warning appears if Firefox cannot confirm the new path.

## Install on Windows
1. Close Firefox and run [DownloadLens Support 1.2.7](https://github.com/artllex/DownloadLens/releases/download/v1.3.7/DownloadLens-Support-Setup-1.2.7.exe). Update Support even if an earlier version is installed. It repairs the legacy host registration and preserves Firefox Enhancements.
2. Use [Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/downloadlens/) for permanent installation once Mozilla approves this version. The XPI attached here is unsigned and intended for temporary testing through `about:debugging`.
3. Review the local data transfer choice in the extension and configure your rules. Existing rules and the extension ID remain compatible.

Support installs a native host and privileged Firefox AutoConfig integration. It disables the AutoConfig sandbox and records local metadata for public downloads independently of extension consent. See [Privacy](https://github.com/artllex/DownloadLens/blob/v1.3.7/PRIVACY.md) before installing.

The fix applies to new downloads. Firefox may omit generated blob and data entries after restart. The release includes the review source archive and SHA256SUMS.txt.

MIT · Arkadiusz Pajda · artllex · 2026
