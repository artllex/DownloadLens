[Setup]
AppId=Artllex.DownloadRouter.Support
AppName=DownloadLens Support
AppVersion=1.2.7
SetupIconFile=..\assets\DownloadLens.ico
UninstallDisplayIcon={app}\FirefoxDownloadHost.exe
AppPublisher=Arkadiusz Pajda (artllex)
AppPublisherURL=https://github.com/artllex/DownloadLens
DefaultDirName={localappdata}\Programs\DownloadRouterSupport
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=no
PrivilegesRequired=lowest
MinVersion=10.0
WizardStyle=modern
LanguageDetectionMethod=none
OutputDir=..\dist
OutputBaseFilename=DownloadLens-Support-Setup-1.2.7
Compression=lzma2
SolidCompression=yes
CloseApplications=no
RestartApplications=no
LicenseFile=..\LICENSE
[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "polish"; MessagesFile: "compiler:Languages\Polish.isl"
[Files]
Source: "FirefoxDownloadHost.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "README.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "Configure-Firefox.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "Shared-AutoConfig.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "Run-Firefox-Configuration.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "firefox\*"; DestDir: "{app}\firefox"; Flags: ignoreversion
[Code]
const HostKey = 'Software\Mozilla\NativeMessagingHosts\com.artllex.download_router';
function Escape(S: String; Json: Boolean): String;
begin
  if Json then begin
    StringChangeEx(S, '\', '\\', True);
    StringChangeEx(S, '"', '\"', True);
  end else begin
    StringChangeEx(S, '&', '&amp;', True);
    StringChangeEx(S, '<', '&lt;', True);
    StringChangeEx(S, '>', '&gt;', True);
  end;
  Result := S;
end;
procedure BackupHost(Root: Integer; Suffix: String);
var Previous, Backup: String;
begin
  Backup := ExpandConstant('{app}\previous-' + Suffix + '.txt');
  if not FileExists(Backup) then begin
    Previous := '';
    RegQueryStringValue(Root, HostKey, '', Previous);
    if not SaveStringToFile(Backup, Previous, False) then RaiseException('Cannot back up host registration.');
  end;
end;
procedure RegisterHost(Root: Integer);
begin
  if not RegWriteStringValue(Root, HostKey, '', ExpandConstant('{app}\firefox-native-host.json')) then RaiseException('Cannot register host.');
end;
procedure RestoreHost(Root: Integer; Suffix: String);
var Current: String; Previous: AnsiString;
begin
  if RegQueryStringValue(Root, HostKey, '', Current) and
    (CompareText(Current, ExpandConstant('{app}\firefox-native-host.json')) = 0) then begin
    if LoadStringFromFile(ExpandConstant('{app}\previous-' + Suffix + '.txt'), Previous) then begin
      if (Previous <> '') and (CompareText(String(Previous), Current) <> 0) and FileExists(String(Previous)) then
        RegWriteStringValue(Root, HostKey, '', String(Previous))
      else RegDeleteValue(Root, HostKey, '');
    end;
  end;
end;
function PrepareToInstall(var NeedsRestart: Boolean): String;
var ExitCode: Integer;
begin
  Result := '';
  if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -NonInteractive -Command "if (Get-Process -Name firefox -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"',
      '', SW_HIDE, ewWaitUntilTerminated, ExitCode) or (ExitCode <> 0) then begin
    if ActiveLanguage = 'polish' then
      Result := 'Zamknij wszystkie okna i procesy Firefoxa, a następnie ponów próbę. Pliki nie zostały zmienione.'
    else
      Result := 'Close all Firefox windows and processes, then retry. No files have been changed.';
  end;
end;
procedure InitializeWizard;
begin
  if ActiveLanguage = 'polish' then
    WizardForm.WelcomeLabel2.Caption := 'DownloadLens: synchronizacja pobran, rozpakowywanie ZIP i usuwanie plikow w panelu oraz Bibliotece. Zamknij Firefox. Integracja AutoConfig wymaga UAC. Rozszerzenie XPI instaluje sie osobno.'
  else
    WizardForm.WelcomeLabel2.Caption := 'DownloadLens: path synchronization, ZIP extraction and file deletion in the panel and Library. Close Firefox. AutoConfig integration requires UAC approval. Install the extension XPI separately.';
end;
procedure CurStepChanged(CurStep: TSetupStep);
var Settings, Legacy, Manifest: String; ResultCode: Integer; Detail: AnsiString;
begin
  if CurStep = ssPostInstall then begin
    if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\Run-Firefox-Configuration.ps1') + '"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) then RaiseException('Cannot start Firefox integration.');
    if ResultCode <> 0 then begin
      Detail := '';
      LoadStringFromFile(ExpandConstant('{app}\integration-error.txt'), Detail);
      RaiseException('Firefox integration failed: ' + String(Detail));
    end;
    Settings := ExpandConstant('{app}\folders.xml');
    Legacy := ExpandConstant('{localappdata}\Programs\ChatGPTFolderLauncher\folders.xml');
    if not FileExists(Settings) then begin
      if FileExists(Legacy) then begin
        if not CopyFile(Legacy, Settings, False) then RaiseException('Cannot import folder settings.');
      end;
    end;
    Manifest := '{"name":"com.artllex.download_router","description":"DownloadLens Support","path":"' +
      Escape(ExpandConstant('{app}\FirefoxDownloadHost.exe'), True) +
      '","type":"stdio","allowed_extensions":["download-router@artllex"]}';
    if not SaveStringToFile(ExpandConstant('{app}\firefox-native-host.json'), Manifest, False) then RaiseException('Cannot save manifest.');
    { HKCU views may be shared. Read both before registering either one. }
    BackupHost(HKCU32, '32');
    if IsWin64 then BackupHost(HKCU64, '64');
    RegisterHost(HKCU32);
    if IsWin64 then RegisterHost(HKCU64);
  end;
end;
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var ResultCode: Integer;
begin
  if CurUninstallStep = usUninstall then begin
    if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\Run-Firefox-Configuration.ps1') + '" -Action Remove', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) then RaiseException('Cannot remove Firefox integration.');
    if ResultCode <> 0 then RaiseException('Firefox integration kept for safety. Close Firefox and retry.');
    RestoreHost(HKCU32, '32');
    if IsWin64 then RestoreHost(HKCU64, '64');
  end;
end;
