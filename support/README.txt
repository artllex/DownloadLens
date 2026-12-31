DownloadLens Support - Arkadiusz Pajda (artllex)

DownloadLens Support 1.2.7 includes the native host, path synchronization and download actions.
Install the extension XPI separately. ZIP extraction and confirmed permanent
deletion are available in both the downloads panel and Library, in this order:
extract, delete, native folder action. Missing files have no extract/delete buttons.
No hidden-profile, global hotkey or unrelated menu features are installed.

Firefox Enhancements is optional. Shared AutoConfig v2 loads each active product
once and preserves ownership records for newer Firefox Enhancements modules.
Disabled peer loaders are never reactivated. Old FE must
remain disabled until upgraded; unrelated AutoConfig remains blocked.
Close Firefox for install/uninstall. UAC applies only to the Firefox module.
Private downloads are not synchronized through the persistent queue. Without
captured original-name metadata, the current name is retained; no suffix guessing.
New downloads are supported. Old entries are not automatically repaired.
Generated blob/data downloads are matched by the original path and time,
without storing the URL payload. The host checks for a per-file confirmation
for up to four seconds. If Firefox cannot confirm the move, DownloadLens 1.3.7
shows a warning and can reveal the last saved file from the toolbar.
Firefox may omit generated downloads from history after a restart.

Existing TEMP configuration is imported from the legacy host on first install.
Without saved/imported settings, the Windows Downloads known folder is used. System TEMP is not changed.
The optional synchronization queue retains its legacy location for compatibility.
The old host is not removed. Reinstalling older support packages can reassign the
native-host registration. Rerun this installer if that happens.

Uninstall restores a previous existing host registration only if this install
still owns it. Settings and registration backups are retained for recovery.
No downloads, Firefox profile files or extension settings are removed.
The Firefox module is removed only when its files still match recorded hashes;
modified files are left untouched with an error. Previous module versions are
backed up in Firefox/artllex-backup-*. Full installer stages are not
transactional across UAC: an error after integration may require retry/uninstall.
