param(
    [string]$HostExe = (Join-Path $PSScriptRoot '..\support\FirefoxDownloadHost.exe'),
    [string]$ScratchDirectory = [IO.Path]::GetTempPath()
)
$ErrorActionPreference = 'Stop'
$executable = (Resolve-Path -LiteralPath $HostExe).ProviderPath
$scratch = (Resolve-Path -LiteralPath $ScratchDirectory).ProviderPath
$token = 'downloadlens-host-' + [Guid]::NewGuid().ToString('N')
$sandbox = (New-Item -ItemType Directory -Path (Join-Path $scratch $token)).FullName
$destination = Join-Path $sandbox 'output'
$encoding = [Text.UTF8Encoding]::new($false)

function Test-NativeMove {
    param([string]$Case, [string]$Url, [string]$Expected, [string]$Ack = 'true')

    $local = (New-Item -ItemType Directory -Path (Join-Path $sandbox $Case)).FullName
    $queue = Join-Path $local 'Programs\ChatGPTFolderLauncher\sync-requests'
    $source = Join-Path $local 'file(1).txt'
    [IO.File]::WriteAllText($source, $Case, $encoding)
    $time = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $message = @{
        action = 'move'
        source = $source
        folder = if ($Case -eq 'unchanged') { $local } else { $destination }
        mode = 'folder'
        isPrivate = $Case -eq 'private'
        startTime = $time
        sourceUrl = $Url
    }
    if ($Case -eq 'blocked') {
        [IO.File]::WriteAllText((Join-Path $local 'Programs'), 'Blocked queue')
    } elseif ($Expected -in 'synced', 'unconfirmed') {
        [IO.Directory]::CreateDirectory($queue) | Out-Null
        $safeUrl = if ($Url -match '^https?://') { $Url } else { '' }
        $capture = @{ source = $source; startTime = $time; sourceUrl = $safeUrl; name = 'file.txt' }
        $metadata = ConvertTo-Json -InputObject @($capture) -Compress
        [IO.File]::WriteAllText((Join-Path $queue 'original-names.json'), $metadata, $encoding)
        [IO.File]::WriteAllText((Join-Path $queue 'last-result.json'), '{"applied":true}', $encoding)
    }

    $process = [Diagnostics.Process]::new()
    $process.StartInfo.FileName = $executable
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.EnvironmentVariables['LOCALAPPDATA'] = $local
    $process.StartInfo.RedirectStandardInput = $true
    $process.StartInfo.RedirectStandardOutput = $true
    $record = $null
    try {
        if (!$process.Start()) { throw "Cannot start host for $Case" }
        $packet = $encoding.GetBytes((ConvertTo-Json -InputObject $message -Compress))
        $pipe = $process.StandardInput.BaseStream
        $pipe.Write([BitConverter]::GetBytes($packet.Length), 0, 4)
        $pipe.Write($packet, 0, $packet.Length)
        $pipe.Flush()
        $process.StandardInput.Close()
        if ($Expected -in 'synced', 'unconfirmed') {
            $clock = [Diagnostics.Stopwatch]::StartNew()
            do {
                $request = Get-ChildItem -LiteralPath $queue -File |
                    Where-Object Name -Match '^[0-9a-f]{32}\.json$'
                if (!$request) { Start-Sleep -Milliseconds 20 }
            } until ($request -or $process.HasExited -or $clock.ElapsedMilliseconds -gt 3000)
            if (@($request).Count -ne 1) { throw "Expected one relocation request for $Case" }
            $record = [IO.File]::ReadAllText($request.FullName) | ConvertFrom-Json
            $target = Get-Item -LiteralPath $record.destination
            $stamp = ([DateTimeOffset]$target.LastWriteTimeUtc).ToUnixTimeMilliseconds()
            if ($record.syncVersion -ne 2 -or $record.startTime -ne $time -or
                $record.queuedAt -lt $time -or $record.queuedAt -gt [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -or
                $record.modifiedMs -ne $stamp -or $record.fileSize -ne $target.Length -or
                $record.source -cne $source -or $record.sourceUrl -cne $safeUrl -or
                $target.Name -notmatch '^file( \(\d+\))?\.txt$') {
                throw "Incorrect queued identity for $Case"
            }
            if ($Case -eq 'blob') {
                # Another download reuses the same source while Firefox catches up.
                [IO.File]::WriteAllText($source, 'replacement')
            }
            if ($Ack -ne 'none') {
                $replyPath = Join-Path $queue ($request.BaseName + '.ack.json')
                [IO.File]::WriteAllText("$replyPath.tmp", ('{"applied":' + $Ack + '}'), $encoding)
                [IO.File]::Move("$replyPath.tmp", $replyPath)
            }
        }
        if (!$process.WaitForExit(7000)) { throw "Host did not exit for $Case" }
        $reader = [IO.BinaryReader]::new($process.StandardOutput.BaseStream)
        $reply = $encoding.GetString($reader.ReadBytes($reader.ReadInt32())) | ConvertFrom-Json
        if (!$reply.ok -or $reply.syncStatus -cne $Expected -or
            [IO.File]::ReadAllText($reply.destination) -cne $Case) {
            throw "Unexpected host result for $Case ($($reply.syncStatus), $($reply.error))"
        }
        if ($record -and ($record.destination -cne $reply.destination -or
            (Get-ChildItem -LiteralPath $queue -Filter '*.ack.json'))) {
            throw "Acknowledgment not consumed or incorrect destination for $Case"
        }
        if ($Expected -in 'unavailable','unchanged' -and [IO.Directory]::Exists($queue)) {
            throw "Unexpected disk metadata for $Case"
        }
        if ($Case -eq 'blob' -and [IO.File]::ReadAllText($source) -cne 'replacement') {
            throw 'The subsequent download was modified'
        }
        $reply.destination
    } finally { $process.Dispose() }
}

try {
    $first = Test-NativeMove 'https' 'https://example.org/a%20b?x=1&z=2' 'synced'
    $second = Test-NativeMove 'blob' 'blob:https://example.org/opaque-id' 'synced'
    if ($first -eq $second -or [IO.File]::ReadAllText($first) -cne 'https') {
        throw 'Same-name downloads collided'
    }
    Test-NativeMove 'inline' 'data:text/plain,sensitive' 'synced' | Out-Null
    Test-NativeMove 'empty' '' 'synced' | Out-Null
    Test-NativeMove 'long' ('https://example.org/?q=' + ('a' * 70000)) 'synced' | Out-Null
    Test-NativeMove 'rejected' 'https://example.org/file' 'unconfirmed' 'false' | Out-Null
    Test-NativeMove 'timeout' 'https://example.org/file' 'unconfirmed' 'none' | Out-Null
    Test-NativeMove 'unchanged' '' 'unchanged' | Out-Null
    Test-NativeMove 'private' 'https://example.org/private' 'unavailable' | Out-Null
    Test-NativeMove 'blocked' 'https://example.org/file' 'unavailable' | Out-Null
    Test-NativeMove 'oversize' ('https://example.org/?q=' + ('a' * 262144)) 'unavailable' | Out-Null
    Test-NativeMove 'credentials' 'https://someone:password@example.org/' 'unavailable' | Out-Null
    Write-Output 'Native host sync PASS (12 isolated moves, acknowledgments, privacy, collision and timeout)'
} finally {
    if ([IO.Path]::GetDirectoryName($sandbox).TrimEnd('\') -eq $scratch.TrimEnd('\') -and
        [IO.Path]::GetFileName($sandbox) -eq $token) {
        Remove-Item -LiteralPath $sandbox -Recurse -Force
    }
}
