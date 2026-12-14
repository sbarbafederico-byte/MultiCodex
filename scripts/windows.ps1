param([Parameter(Mandatory=$true)][ValidateSet('Notify','Protect','Unprotect','Discover','HostStatus','OpenLogin','StopApp','LaunchApp','Restrict')][string]$Action)
$ErrorActionPreference = 'Stop'
[Console]::Error.WriteLine('MULTICODEX_STAGE=input')
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    $taskInput = [Console]::In.ReadToEnd() | ConvertFrom-Json
    [Console]::Error.WriteLine('MULTICODEX_STAGE=execute')
    switch ($Action) {
        'Notify' {
            Add-Type -AssemblyName System.Windows.Forms
            Add-Type -AssemblyName System.Drawing
            $taskIcon = New-Object System.Windows.Forms.NotifyIcon
            try {
                $taskIcon.Icon = [System.Drawing.SystemIcons]::Information
                $taskIcon.Text = 'MultiCodex'
                $taskIcon.Visible = $true
                $taskIcon.ShowBalloonTip(8000, 'MultiCodex - Quota in esaurimento', [string]$taskInput.message, [System.Windows.Forms.ToolTipIcon]::Warning)
                Start-Sleep -Seconds 10
            } finally { $taskIcon.Dispose() }
            '{"ok":true}'
        }
        'Protect' {
            Add-Type -AssemblyName System.Security
            $taskBytes = [Convert]::FromBase64String($taskInput.data)
            $taskCipher = [Security.Cryptography.ProtectedData]::Protect($taskBytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
            [Convert]::ToBase64String($taskCipher)
        }
        'Unprotect' {
            Add-Type -AssemblyName System.Security
            $taskBytes = [Convert]::FromBase64String($taskInput.data)
            $taskPlain = [Security.Cryptography.ProtectedData]::Unprotect($taskBytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
            [Convert]::ToBase64String($taskPlain)
        }
        'Restrict' {
            $taskDir = [IO.Path]::GetFullPath($taskInput.path)
            $taskInfo = New-Object IO.DirectoryInfo($taskDir)
            $taskAcl = $taskInfo.GetAccessControl([Security.AccessControl.AccessControlSections]::Access)
            $taskSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
            $taskRules = @($taskAcl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
            $taskInheritance = [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
            # Reapplying an inheritable ACL traverses the browser profiles. Avoid
            # that expensive write when the required private ACL is already set.
            if ($taskAcl.AreAccessRulesProtected -and $taskRules.Count -eq 1 -and
                $taskRules[0].IdentityReference -eq $taskSid -and
                $taskRules[0].AccessControlType -eq [Security.AccessControl.AccessControlType]::Allow -and
                $taskRules[0].FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl -and
                $taskRules[0].InheritanceFlags -eq $taskInheritance -and
                $taskRules[0].PropagationFlags -eq [Security.AccessControl.PropagationFlags]::None -and
                -not $taskRules[0].IsInherited) {
                '{"ok":true,"unchanged":true}'
                break
            }
            $taskAcl.SetAccessRuleProtection($true, $false)
            $taskRule = New-Object Security.AccessControl.FileSystemAccessRule($taskSid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
            $taskAcl.AddAccessRule($taskRule)
            [Console]::Error.WriteLine('MULTICODEX_STAGE=permissions')
            $taskInfo.SetAccessControl($taskAcl)
            '{"ok":true}'
        }
        'Discover' {
            . (Join-Path $PSScriptRoot 'process-snapshot.ps1')
            Initialize-MultiCodexProcessSnapshot
            [Console]::Error.WriteLine('MULTICODEX_STAGE=process-snapshot')
            $taskProcesses = [MultiCodex.ProcessSnapshot]::CodexProcesses()
            [Console]::Error.WriteLine('MULTICODEX_STAGE=desktop-selection')
            $taskApp = @(Get-MultiCodexDesktopRoots -Processes $taskProcesses)[0]
            $taskAppPath = if ($taskApp) { $taskApp.ExecutablePath } else { $null }
            if (-not $taskAppPath) {
                [Console]::Error.WriteLine('MULTICODEX_STAGE=package-scan')
                $taskPackages = @(Get-ChildItem -LiteralPath "$env:ProgramFiles\WindowsApps" -Directory -Filter 'OpenAI.Codex_*' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
                foreach ($taskPackage in $taskPackages) {
                    foreach ($taskName in @('ChatGPT.exe','Codex.exe')) {
                        $taskCandidate = Join-Path $taskPackage.FullName "app\$taskName"
                        if (Test-Path -LiteralPath $taskCandidate) { $taskAppPath = $taskCandidate; break }
                    }
                    if ($taskAppPath) { break }
                }
            }
            $taskCli = $null
            $taskAppAgent = $null
            foreach ($candidate in $taskProcesses) {
                if ($candidate.Name -ine 'codex.exe' -or $candidate.ExecutablePath -notmatch '\\OpenAI\\Codex\\bin\\') { continue }
                if (-not $taskCli) { $taskCli = $candidate }
                if ($taskApp -and $candidate.ParentProcessId -eq $taskApp.ProcessId) {
                    $taskAppAgent = $candidate
                    $taskCli = $candidate
                    break
                }
            }
            $taskCliPath = if ($taskCli) { $taskCli.ExecutablePath } elseif ($taskAppPath) { Join-Path (Split-Path $taskAppPath) 'resources\codex.exe' } else { $null }
            [Console]::Error.WriteLine('MULTICODEX_STAGE=window-check')
            $taskWindowReady = if ($taskApp) { [bool](Get-Process -Id $taskApp.ProcessId -ErrorAction SilentlyContinue).MainWindowHandle } else { $false }
            @{ appPath=$taskAppPath; cliPath=$taskCliPath; pid=$(if ($taskApp) { $taskApp.ProcessId } else { $null }); appRunning=[bool]$taskApp; agentReady=[bool]$taskAppAgent; windowReady=$taskWindowReady } | ConvertTo-Json -Compress
        }
        'HostStatus' {
            . (Join-Path $PSScriptRoot 'process-snapshot.ps1')
            $taskProcesses = @(Get-MultiCodexProcessSnapshot)
            $taskCurrentPid = [int]$taskInput.pid
            $taskChain = @()
            $taskSeen = @{}
            for ($taskIndex = 0; $taskIndex -lt 24 -and $taskCurrentPid -gt 0; $taskIndex++) {
                if ($taskSeen.ContainsKey($taskCurrentPid)) { break }
                $taskSeen[$taskCurrentPid] = $true
                $taskProcess = $taskProcesses | Where-Object { $_.ProcessId -eq $taskCurrentPid } | Select-Object -First 1
                if (-not $taskProcess) { break }
                $taskChain += @{name=$taskProcess.Name;pid=$taskProcess.ProcessId;parentPid=$taskProcess.ParentProcessId}
                $taskCurrentPid = $taskProcess.ParentProcessId
            }
            $taskCodexAncestor = @($taskChain | Where-Object { $_.name -in @('ChatGPT.exe','codex.exe') }).Count -gt 0
            $taskSchedulerAncestor = @($taskChain | Where-Object { $_.name -in @('svchost.exe','taskeng.exe','taskhostw.exe') }).Count -gt 0
            @{codexAncestor=$taskCodexAncestor;taskSchedulerAncestor=$taskSchedulerAncestor;chain=$taskChain} | ConvertTo-Json -Compress -Depth 4
        }
        'OpenLogin' {
            $taskUri = [Uri]$taskInput.url
            if ($taskUri.Scheme -ne 'https' -or $taskUri.Host -notin @('auth.openai.com','chatgpt.com','auth0.openai.com')) { throw 'URL accesso non consentito.' }
            $taskBrowser = $null
            foreach ($taskCandidate in @(
                "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
                "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
                "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
                "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe",
                "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
            )) { if (Test-Path -LiteralPath $taskCandidate) { $taskBrowser=$taskCandidate; break } }
            if (-not $taskBrowser) { throw 'Installa Edge o Chrome per usare gli accessi separati.' }
            $taskProfile = [IO.Path]::GetFullPath($taskInput.profile)
            $taskAllowed = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'MultiCodex\browser')) + '\'
            if (-not $taskProfile.StartsWith($taskAllowed, [StringComparison]::OrdinalIgnoreCase) -or $taskProfile.Contains('"')) { throw 'Profilo browser non valido.' }
            # Interactive login window: the user must see and complete it.
            Start-Process -FilePath $taskBrowser -ArgumentList ('--user-data-dir="' + $taskProfile + '" --no-first-run --new-window "' + $taskUri.AbsoluteUri + '"')
            '{"ok":true}'
        }
        'StopApp' {
            $taskExpected = [IO.Path]::GetFullPath($taskInput.path)
            if ($taskExpected -notmatch '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$') { throw 'Percorso app non valido.' }
            # CloseMainWindow sends a synchronous WM_CLOSE and can hang when Electron
            # is busy or unresponsive. Post the request and retain our own deadline.
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace MultiCodex {
    public static class WindowCloser {
        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    }
}
'@
            . (Join-Path $PSScriptRoot 'desktop-process.ps1')
            Stop-MultiCodexDesktop -ExpectedPath $taskExpected
            '{"ok":true}'
        }
        'LaunchApp' {
            $taskPath = [IO.Path]::GetFullPath($taskInput.path)
            if ($taskPath -notmatch '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$' -or -not (Test-Path -LiteralPath $taskPath)) { throw 'Installazione Codex non trovata.' }
            # Microsoft Store packages must be activated by their registered app identity.
            # Starting the executable directly can return ERROR_ACCESS_DENIED.
            $taskPackage = Split-Path (Split-Path $taskPath)
            if ((Split-Path $taskPackage -Leaf) -notmatch '^(OpenAI\.Codex)_[^\\]+__([a-z0-9]+)$') { throw 'Identita pacchetto non riconosciuta.' }
            $taskFamily = $Matches[1] + '_' + $Matches[2]
            [xml]$taskManifest = Get-Content -LiteralPath (Join-Path $taskPackage 'AppxManifest.xml')
            $taskRelative = 'app/' + (Split-Path $taskPath -Leaf)
            $taskApplication = @($taskManifest.Package.Applications.Application | Where-Object { $_.Executable.Replace('\','/') -eq $taskRelative })
            if ($taskApplication.Count -ne 1) { throw 'App non individuata nel manifesto Windows.' }
            $taskAumid = $taskFamily + '!' + $taskApplication[0].Id
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace MultiCodex {
    [ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IApplicationActivationManager {
        [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId, [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint processId);
        [PreserveSig] int ActivateForFile([MarshalAs(UnmanagedType.LPWStr)] string appId, IntPtr items, [MarshalAs(UnmanagedType.LPWStr)] string verb, out uint processId);
        [PreserveSig] int ActivateForProtocol([MarshalAs(UnmanagedType.LPWStr)] string appId, IntPtr items, out uint processId);
    }
    public static class StoreLauncher {
        [DllImport("ole32.dll", ExactSpelling=true, PreserveSig=true)]
        private static extern int CoCreateInstance(ref Guid classId, IntPtr outer, uint context, ref Guid interfaceId, [MarshalAs(UnmanagedType.Interface)] out IApplicationActivationManager manager);
        public static uint Activate(string appId) {
            Guid clsid = new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C");
            Guid iid = typeof(IApplicationActivationManager).GUID;
            IApplicationActivationManager manager;
            // Local server lifetime is independent of this short-lived PowerShell process.
            Marshal.ThrowExceptionForHR(CoCreateInstance(ref clsid, IntPtr.Zero, 4, ref iid, out manager));
            try {
                uint pid;
                Marshal.ThrowExceptionForHR(manager.ActivateApplication(appId, "", 2, out pid));
                return pid;
            } finally { Marshal.ReleaseComObject(manager); }
        }
    }
}
'@
            $taskActivatedPid = [MultiCodex.StoreLauncher]::Activate($taskAumid)
            @{ok=$true;pid=$taskActivatedPid;method='windows-package-activation';appId=$taskAumid} | ConvertTo-Json -Compress
        }
    }
    [Console]::Error.WriteLine('MULTICODEX_STAGE=complete')
} catch {
    [Console]::Error.WriteLine('Operazione Windows non riuscita: ' + $_.Exception.Message)
    exit 1
}
