param([Parameter(Mandatory=$true)][ValidateSet('open','save')][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
if ($Mode -eq 'open') {
    $dialog = [System.Windows.Forms.OpenFileDialog]::new()
    $dialog.Title = 'Apri archivio MultiCodex'
    $dialog.CheckFileExists = $true
} else {
    $dialog = [System.Windows.Forms.SaveFileDialog]::new()
    $dialog.Title = 'Scegli un nuovo nome per un archivio MultiCodex'
    $dialog.OverwritePrompt = $false
    $dialog.DefaultExt = 'mcodex'
}
try {
    $dialog.Filter = 'Archivio MultiCodex (*.mcodex)|*.mcodex'
    $dialog.RestoreDirectory = $true
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        [Console]::Write($dialog.FileName)
    }
} finally { $dialog.Dispose() }
