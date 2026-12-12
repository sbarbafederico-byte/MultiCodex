$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$projects = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -Path (Join-Path $PSScriptRoot 'ProjectSize.cs')
$pending = @{}
$queue = New-Object System.Collections.Queue
foreach ($project in $projects) { $queue.Enqueue($project) }
while ($pending.Count -or $queue.Count) {
    while ($pending.Count -lt 4 -and $queue.Count) {
        $project = $queue.Dequeue()
        $pending[$project.id] = [MultiCodex.ProjectSize]::Start($project.root)
    }
    $keys = @($pending.Keys)
    $tasks = [System.Threading.Tasks.Task[]]@($keys | ForEach-Object { $pending[$_] })
    $index = [System.Threading.Tasks.Task]::WaitAny($tasks)
    $id = $keys[$index]
    $pending.Remove($id)
    try {
        $size = $tasks[$index].Result
        if ($size) { [Console]::WriteLine((@{id=$id;disk=$size} | ConvertTo-Json -Compress -Depth 5)) }
    } catch { continue }
}
