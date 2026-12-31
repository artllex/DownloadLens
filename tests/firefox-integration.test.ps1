$ErrorActionPreference='Stop'
$root=Join-Path $PSScriptRoot ('support-test-'+[Guid]::NewGuid().ToString('N'))
$prefs=Join-Path $root 'defaults\pref'
New-Item -ItemType Directory -Path $prefs -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $root 'firefox.exe'),'fixture')
$disabled=Join-Path $prefs 'zipquickextract-autoconfig.js.disabled'
[IO.File]::WriteAllText($disabled,'disabled fixture')
function Get-Process {param($Name,$ErrorAction) return @()}
$script=Join-Path (Split-Path $PSScriptRoot) 'support\Configure-Firefox.ps1'
& $script -FirefoxDirectory $root
if(!(Test-Path (Join-Path $prefs 'download-router-support.js'))) {throw 'Bootstrap missing'}
if([IO.File]::ReadAllText($disabled) -ne 'disabled fixture') {throw 'Disabled integration changed'}
& $script -FirefoxDirectory $root
if(!(Get-ChildItem $root -Directory -Filter 'artllex-backup-*' | Where-Object {Test-Path -LiteralPath (Join-Path $_.FullName 'download-router-sync.sys.mjs')})) {throw 'Update backup missing'}
& $script -FirefoxDirectory $root -Action Remove
if(Test-Path (Join-Path $prefs 'download-router-support.js')) {throw 'Bootstrap left behind'}
$peerName='zipquickextract-autoconfig.js'
$peer=Join-Path $prefs $peerName
$module=Join-Path $root 'zipquickextract.cfg'
$peerState=Join-Path $root 'firefox-enhancements-state.json'
[IO.File]::WriteAllText($peer,'pref("general.config.filename", "artllex.cfg");')
[IO.File]::WriteAllText($module,'// fixture peer')
$hashes=@{'FirefoxEnhancementsLibrary.sys.mjs'='fixture-other-module'}
$hashes[$peerName]=(Get-FileHash -LiteralPath $peer).Hash
$hashes['zipquickextract.cfg']=(Get-FileHash -LiteralPath $module).Hash
[IO.File]::WriteAllText($peerState,(@{owner='FirefoxEnhancements';hashes=$hashes} | ConvertTo-Json))
& $script -FirefoxDirectory $root
$peerBefore=(Get-FileHash -LiteralPath $peerState).Hash
& $script -FirefoxDirectory $root
& $script -FirefoxDirectory $root -Action Remove
if ((Get-FileHash -LiteralPath $peerState).Hash -ne $peerBefore -or
    (Get-Content -LiteralPath $peerState -Raw | ConvertFrom-Json).hashes.'FirefoxEnhancementsLibrary.sys.mjs' -ne 'fixture-other-module') {
    throw 'Support update lost ownership data for newer Firefox Enhancements'
}
$conflict=Join-Path $prefs 'other.js'
[IO.File]::WriteAllText($conflict,'pref("general.config.filename","other.cfg");')
$rejected=$false
try {& $script -FirefoxDirectory $root} catch {$rejected=$true}
if(!$rejected -or (Test-Path (Join-Path $root 'download-router-support.cfg'))) {throw 'Conflict not safely rejected'}
Write-Output 'Integration install/update/remove, backup, disabled preservation and conflict rejection: PASS'
