# Isolated, authenticated device-command acceptance. Never targets port 8085.
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8086'
$simulator = 'http://127.0.0.1:18885'
$key = 'wave1-local-e2e-key' # E2E-only local fixture key; not a deployed credential.

function Send-Json([string] $method, [string] $url, [object] $body, [hashtable] $headers, $session) {
    $options = @{ Uri = $url; Method = $method; WebSession = $session; Headers = $headers; UseBasicParsing = $true }
    if ($null -ne $body) {
        $options.ContentType = 'application/json'
        $options.Body = $body | ConvertTo-Json -Depth 10 -Compress
    }
    $response = Invoke-WebRequest @options
    if ([string]::IsNullOrWhiteSpace($response.Content)) { return $null }
    return $response.Content | ConvertFrom-Json
}

$fixture = Send-Json GET "$base/api/dev/e2e/fixtures" $null @{ 'X-Casahost-E2E-Key' = $key } $null
if ($null -eq $fixture -or $null -eq $fixture.curtainAId -or $null -eq $fixture.airConditionerAId) {
    throw 'ISOLATED_E2E_FIXTURE_MISSING'
}
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$challenge = Send-Json POST "$base/api/auth/owner/challenges" @{ mode = 'TEMPORARY_CODE' } @{} $session
$challengeId = [uri]::EscapeDataString($challenge.challengeId)
[void](Send-Json POST "$base/api/dev/e2e/auth/temporary-code?challengeId=$challengeId" $null @{ 'X-Casahost-E2E-Key' = $key } $session)
$temporaryCode = (Send-Json GET "$base/api/dev/e2e/auth/temporary-code?challengeId=$challengeId" $null @{ 'X-Casahost-E2E-Key' = $key } $session).code
[void](Send-Json POST "$base/api/auth/owner/challenges/$challengeId/temporary-code/verify" @{ code = $temporaryCode } @{ 'X-Casahost-Browser-Token' = $challenge.browserToken } $session)
$me = Send-Json GET "$base/api/auth/me" $null @{} $session
if ($me.role -ne 'OWNER') { throw 'ISOLATED_E2E_OWNER_AUTH_FAILED' }
[void](Send-Json GET "$base/api/auth/csrf" $null @{} $session)
$cookie = $session.Cookies.GetCookies([uri]$base) | Where-Object Name -eq 'XSRF-TOKEN' | Select-Object -Last 1
if ($null -eq $cookie) { throw 'ISOLATED_E2E_CSRF_MISSING' }
$csrf = @{ 'X-XSRF-TOKEN' = [uri]::UnescapeDataString($cookie.Value) }
$csrf['Cookie'] = (($session.Cookies.GetCookies([uri]$base) | ForEach-Object { '{0}={1}' -f $_.Name, $_.Value }) -join '; ')
Write-Host ("AUTH_READY=true CSRF_COOKIE_PRESENT={0} CSRF_COOKIE_COUNT={1} CSRF_SECURE={2} CSRF_PATH={3} CSRF_QUOTED={4}" -f (-not [string]::IsNullOrWhiteSpace($cookie.Value)), @($session.Cookies.GetCookies([uri]$base) | Where-Object Name -eq 'XSRF-TOKEN').Count, $cookie.Secure, $cookie.Path, $cookie.Value.StartsWith('"'))
$curtainDetail = Send-Json GET "$base/api/owner/devices/$($fixture.curtainAId)" $null @{} $session
if (-not $curtainDetail.canControl) { throw 'ISOLATED_E2E_CURTAIN_NOT_AUTHORIZED' }

function Invoke-Case([string] $name, [long] $deviceId, [string] $capability,
                     [hashtable] $parameters, [string] $expected) {
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $harnessInteractionAt = [DateTime]::UtcNow
    $before = Invoke-RestMethod -Uri "$simulator/status"
    $requestStartedAt = [DateTime]::UtcNow
    $requestStartedMs = $clock.Elapsed.TotalMilliseconds
    $submission = Send-Json POST "$base/api/owner/devices/$deviceId/commands" @{
        command = $capability
        parameters = ($parameters | ConvertTo-Json -Compress)
    } $csrf $session
    $requestRoundTripMs = $clock.Elapsed.TotalMilliseconds - $requestStartedMs
    $submissionReceivedAt = [DateTime]::UtcNow
    if ([string]::IsNullOrWhiteSpace($submission.requestId)) { throw "$name`: SUBMISSION_WITHOUT_REQUEST_ID" }
    $initial = $submission.status
    $terminal = $null
    for ($attempt = 0; $attempt -lt 22; $attempt++) {
        $observed = Send-Json GET "$base/api/owner/devices/$deviceId/commands/$($submission.requestId)" $null @{} $session
        if ($observed.requestId -ne $submission.requestId) { throw "$name`: COMMAND_CORRELATION_MISMATCH" }
        if ($observed.status -in @('SUCCESS', 'FAILED', 'REJECTED', 'TIMEOUT')) {
            $terminal = $observed
            $terminalObservedAt = [DateTime]::UtcNow
            $terminalObservedMs = $clock.Elapsed.TotalMilliseconds
            break
        }
        Start-Sleep -Milliseconds 1000
    }
    if ($null -eq $terminal) { throw "$name`: NO_TERMINAL_STATUS" }
    $after = Invoke-RestMethod -Uri "$simulator/status"
    [pscustomobject]@{
        case = $name
        deviceId = $deviceId
        requestId = $submission.requestId
        initialStatus = $initial
        terminalStatus = $terminal.status
        failureCode = $terminal.failureCode
        harnessInteractionAtUtc = $harnessInteractionAt.ToString('o')
        requestStartedAtUtc = $requestStartedAt.ToString('o')
        submissionReceivedAtUtc = $submissionReceivedAt.ToString('o')
        terminalObservedAtUtc = $terminalObservedAt.ToString('o')
        requestRoundTripMs = [Math]::Round($requestRoundTripMs, 2)
        terminalObservationMs = [Math]::Round($terminalObservedMs, 2)
        simulatorCommandReceivedAtUtc = $after.lastCommandReceivedAt
        simulatorAckPublishedAtUtc = $after.lastAckPublishedAt
        simulatorReceiveToAckMs = $after.lastReceiveToAckMs
        receivedAndAppliedDelta = $after.mutationCount - $before.mutationCount
        droppedDelta = $after.droppedCount - $before.droppedCount
        duplicateDelta = $after.duplicateCount - $before.duplicateCount
        lastDeviceKey = $after.lastDevice
        lastCapability = $after.lastCapability
        simulatorState = $after.deviceStates.$($name -eq 'LIGHT' ? 'e2e-r144-light-a' : $name -like 'CURTAIN*' ? 'e2e-wave1-curtain-a' : 'e2e-wave1-ac-a')
        passed = ($terminal.status -eq $expected)
    }
}

$results = @()
$results += Invoke-Case 'CURTAIN_40' $fixture.curtainAId 'SET_POSITION' @{ position = 40 } 'SUCCESS'
[void](Invoke-WebRequest -Uri "$simulator/drop-ack" -Method POST -UseBasicParsing)
try {
    $results += Invoke-Case 'CURTAIN_60_NO_ACK' $fixture.curtainAId 'SET_POSITION' @{ position = 60 } 'TIMEOUT'
} finally {
    [void](Invoke-WebRequest -Uri "$simulator/ack" -Method POST -UseBasicParsing)
}
$results += Invoke-Case 'LIGHT' $fixture.deviceAId 'TURN_ON' @{} 'SUCCESS'
$results += Invoke-Case 'AC' $fixture.airConditionerAId 'SET_TEMPERATURE' @{ temperature = 24 } 'SUCCESS'
$results | ConvertTo-Json -Depth 8
