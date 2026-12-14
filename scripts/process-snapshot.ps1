function Initialize-MultiCodexProcessSnapshot {
    if (-not ('MultiCodex.ProcessSnapshot' -as [type])) {
        [Console]::Error.WriteLine('MULTICODEX_STAGE=compile-process-reader')
        Add-Type -Path (Join-Path $PSScriptRoot 'ProcessSnapshot.cs')
    }
}
function Get-MultiCodexProcessSnapshot {
    Initialize-MultiCodexProcessSnapshot
    [Console]::Error.WriteLine('MULTICODEX_STAGE=process-snapshot')
    [MultiCodex.ProcessSnapshot]::Read()
}
function Get-MultiCodexDesktopRoots {
    param([object[]]$Processes, [string]$ExpectedPath)
    $taskById = @{}
    foreach ($taskRow in $Processes) { $taskById[[uint32]$taskRow.ProcessId] = $taskRow }
    foreach ($taskRow in $Processes) {
        if (-not $taskRow.ExecutablePath) { continue }
        if ($ExpectedPath) {
            if ($taskRow.ExecutablePath -ne $ExpectedPath) { continue }
        } elseif ($taskRow.ExecutablePath -notmatch '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$') { continue }
        $taskParent = $taskById[[uint32]$taskRow.ParentProcessId]
        if (-not $taskParent -or $taskParent.ExecutablePath -ne $taskRow.ExecutablePath) { $taskRow }
    }
}
