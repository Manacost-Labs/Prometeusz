# Runs a command under the shared-PC mutex Hearthpulse.LocalCheck (pattern of Hearthpulse tools/dev/check.ps1) and
# refuses to run while Hearthstone.exe is open. Used for npm install/ci and the Playwright shots.
$Exe = $args[0]; $Rest = @($args | Select-Object -Skip 1)
$busy = Get-Process -Name Hearthstone -ErrorAction SilentlyContinue
if ($busy) { Write-Host 'Hearthstone.exe is running: close it first.'; exit 2 }
$gate = [Threading.Mutex]::new($false, 'Hearthpulse.LocalCheck')
$owns = $false
try {
    try {
        $owns = $gate.WaitOne(0)
        if (-not $owns) { Write-Host 'Waiting for Hearthpulse.LocalCheck...'; $owns = $gate.WaitOne() }
    } catch [Threading.AbandonedMutexException] { $owns = $true }
    & $Exe @Rest
    $code = $LASTEXITCODE
} finally {
    if ($owns) { $gate.ReleaseMutex() }
    $gate.Dispose()
}
exit $code
