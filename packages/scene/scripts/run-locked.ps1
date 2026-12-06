# Runs a command under the shared-PC mutex Hearthpulse.LocalCheck (pattern of Hearthpulse tools/dev/check.ps1), never
# while Hearthstone.exe runs: it waits for the game to close, and checks again once it holds the mutex (the game may
# have started while it queued). Used for npm install/ci and the Playwright shots.
$Exe = $args[0]; $Rest = @($args | Select-Object -Skip 1)
$gate = [Threading.Mutex]::new($false, 'Hearthpulse.LocalCheck')
$owns = $false
$code = 1
try {
    while ($true) {
        if (Get-Process -Name Hearthstone -ErrorAction SilentlyContinue) {
            Write-Host 'Hearthstone.exe is running: waiting for it to close...'
            while (Get-Process -Name Hearthstone -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 30 }
        }
        try {
            $owns = $gate.WaitOne(0)
            if (-not $owns) { Write-Host 'Waiting for Hearthpulse.LocalCheck...'; $owns = $gate.WaitOne() }
        } catch [Threading.AbandonedMutexException] { $owns = $true }
        if (-not (Get-Process -Name Hearthstone -ErrorAction SilentlyContinue)) { break }
        $gate.ReleaseMutex()
        $owns = $false
    }
    # The shots refuse to start without it (they check the game themselves as well).
    $env:HP_LOCKED = '1'
    & $Exe @Rest
    $code = $LASTEXITCODE
} finally {
    if ($owns) { $gate.ReleaseMutex() }
    $gate.Dispose()
}
exit $code
