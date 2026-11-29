param([switch] $SkipWebSmoke, [switch] $PersistentOnly)

$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8086'
$ml = 'http://127.0.0.1:8000'
$e2eKey = 'wave1-local-e2e-key'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

function RequestJson {
    param([string]$Method, [string]$Uri, [hashtable]$Headers = @{}, [object]$Body = $null,
          [Microsoft.PowerShell.Commands.WebRequestSession]$Session)
    $params = @{ Method = $Method; Uri = $Uri; Headers = $Headers; UseBasicParsing = $true; TimeoutSec = 20 }
    if ($null -ne $Session) { $params.WebSession = $Session }
    if ($null -ne $Body) { $params.ContentType = 'application/json'; $params.Body = ($Body | ConvertTo-Json -Depth 20 -Compress) }
    try {
        $response = Invoke-WebRequest @params
        $parsed = if ($response.Content) { $response.Content | ConvertFrom-Json } else { $null }
        return [pscustomobject]@{ Status = [int]$response.StatusCode; Json = $parsed }
    } catch {
        $response = $_.Exception.Response
        if ($null -eq $response) { return [pscustomobject]@{ Status = 0; Json = $null } }
        if ($response -is [System.Net.Http.HttpResponseMessage]) {
            $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            $status = [int]$response.StatusCode
        } else {
            $reader = [IO.StreamReader]::new($response.GetResponseStream())
            $body = $reader.ReadToEnd(); $reader.Dispose(); $status = [int]$response.StatusCode
        }
        $parsed = $null
        if ($body) { try { $parsed = $body | ConvertFrom-Json } catch { } }
        return [pscustomobject]@{ Status = $status; Json = $parsed }
    }
}

function RequireOk($Result, [string]$Name) {
    if ($Result.Status -ne 200) { throw "$Name failed: HTTP $($Result.Status)" }
    return $Result.Json
}

function CsrfHeaders([Microsoft.PowerShell.Commands.WebRequestSession]$Session) {
    [void](RequestJson GET "$base/api/auth/csrf" @{} $null $Session)
    $cookie = $Session.Cookies.GetCookies([uri]$base) | Where-Object Name -eq 'XSRF-TOKEN' | Select-Object -Last 1
    if ($null -eq $cookie -or [string]::IsNullOrWhiteSpace($cookie.Value)) { throw 'CSRF_NOT_ISSUED' }
    return @{ 'X-XSRF-TOKEN' = $cookie.Value; Origin = 'http://127.0.0.1:3002'; Referer = 'http://127.0.0.1:3002/' }
}

$fixture = RequireOk (RequestJson GET "$base/api/dev/e2e/fixtures" @{ 'X-Casahost-E2E-Key' = $e2eKey }) 'E2E fixtures'
if (-not $fixture.uniqueBedroomLightAId -or -not $fixture.foreignLightBId -or -not $fixture.doorLockAId) {
    throw 'E2E_FIXTURE_INCOMPLETE'
}
$session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$challenge = RequireOk (RequestJson POST "$base/api/auth/owner/challenges" @{} @{ mode = 'TEMPORARY_CODE' } $session) 'Owner challenge'
if (-not $challenge.challengeId -or -not $challenge.browserToken) { throw 'OWNER_CHALLENGE_INCOMPLETE' }
$controlHeader = @{ 'X-Casahost-E2E-Key' = $e2eKey }
[void](RequireOk (RequestJson POST "$base/api/dev/e2e/auth/temporary-code?challengeId=$([uri]::EscapeDataString($challenge.challengeId))" $controlHeader $null $session) 'E2E code delivery')
$code = RequireOk (RequestJson GET "$base/api/dev/e2e/auth/temporary-code?challengeId=$([uri]::EscapeDataString($challenge.challengeId))" $controlHeader $null $session) 'E2E code read'
if (-not $code.code) { throw 'E2E_CODE_MISSING' }
[void](RequireOk (RequestJson POST "$base/api/auth/owner/challenges/$($challenge.challengeId)/temporary-code/verify" @{ 'X-Casahost-Browser-Token' = $challenge.browserToken } @{ code = $code.code } $session) 'Owner verification')
$me = RequireOk (RequestJson GET "$base/api/auth/me" @{} $null $session) 'Owner session'
if ($me.role -notin @('OWNER','VIP_OWNER')) { throw 'OWNER_ROLE_INVALID' }

$pin = [string](Get-Random -Minimum 100000 -Maximum 999999)
[void](RequireOk (RequestJson POST "$base/api/auth/owner/mobile-pin" (CsrfHeaders $session) @{ pin = $pin } $session) 'Mobile PIN setup')
$login = RequireOk (RequestJson POST "$base/api/auth/owner/login" @{} @{ email = $fixture.ownerEmail; pin = $pin; credentialFingerprint = 'e2e-r144-trusted-device' }) 'Mobile login'
if ([string]::IsNullOrWhiteSpace($login.token)) { throw 'MOBILE_TOKEN_NOT_ISSUED' }

$env:CASAHOST_LOCAL_ASSISTANT_E2E = 'true'
$env:CASAHOST_LOCAL_E2E_KEY = $e2eKey
$env:CASAHOST_LOCAL_E2E_TOKEN = $login.token
$env:EXPO_PUBLIC_APP_ENV = 'development'
$env:EXPO_PUBLIC_API_URL = $base
Write-Output 'LOCAL_AUTH: PASS (credentials kept in process memory)'
Push-Location (Join-Path $repoRoot 'mobile')
try {
    $jestArgs = @('jest', 'src/__tests__/assistant-local-security-e2e.test.ts', '--runInBand', '--silent=false')
    if ($PersistentOnly) { $jestArgs += @('--testNamePattern', 'persisted schedule update') }
    & npx.cmd @jestArgs
    if ($LASTEXITCODE -ne 0) { throw 'MOBILE_LOCAL_E2E_FAILED' }
} finally { Pop-Location; $env:CASAHOST_LOCAL_E2E_TOKEN = '' }

if (-not $SkipWebSmoke) {
    $conversation = RequireOk (RequestJson POST "$base/api/owner/properties/$($fixture.propertyAId)/assistant/conversations" (CsrfHeaders $session) @{} $session) 'Web conversation'
    [void](RequireOk (RequestJson POST "$base/api/dev/e2e/assistant/commands/reset" $controlHeader) 'Web command reset')
    $expiry = [DateTime]::UtcNow.AddMinutes(2).ToString('o')
    $guard = @{ mode = 'EXACT_DEVICE_ACTION'; conversationId = $conversation.conversationId;
        propertyId = $fixture.propertyAId; deviceId = $fixture.airConditionerAId;
        deviceReference = 'E2E AC A'; resourceType = 'AIR_CONDITIONER'; action = 'TURN_ON';
        capability = 'TURN_ON'; riskClass = 'LOW'; confirmationPolicy = 'NO_CONFIRMATION_REQUIRED';
        maximumMutations = 1; parametersJson = '{}'; expiresAt = $expiry }
    [void](RequireOk (RequestJson POST "$base/api/dev/e2e/assistant/mutation-guard" $controlHeader $guard) 'Web mutation guard')
    $plan = @{ case_id = 'web-ac-turn-on-parity'; expected_property_id = [string]$fixture.propertyAId;
        intent = @{ intent = 'DEVICE_ACTION_REQUEST'; language = 'ENGLISH'; response_language = 'ENGLISH';
            room_reference = 'E2E R144 Bedroom A'; device_reference = 'E2E AC A'; requested_action = 'TURN_ON';
            needs_clarification = $false; confirmation_state = 'NO_CONFIRMATION_REQUIRED';
            execution_allowed = $false; safety_reason = 'TEST_ONLY_SEMANTIC_PROPOSAL' } }
    [void](RequireOk (RequestJson POST "$ml/local-e2e/plan" @{ 'X-Casahost-Local-E2E-Key' = $e2eKey } $plan) 'Web semantic plan')
    $turn = RequireOk (RequestJson POST "$base/api/owner/properties/$($fixture.propertyAId)/assistant/conversations/$($conversation.conversationId)/turns" (CsrfHeaders $session) @{ text = 'Turn on the bedroom AC.' } $session) 'Web AC turn'
    $commands = RequireOk (RequestJson GET "$base/api/dev/e2e/assistant/commands" $controlHeader) 'Web command evidence'
    if ($turn.response.type -ne 'DEVICE_ACTION_RESULT' -or $commands.count -ne 1 -or $commands.commands[0].deviceId -ne $fixture.airConditionerAId) {
        throw 'WEB_AC_PARITY_FAILED'
    }
    Write-Output 'WEB_AC_TURN_ON: PASS (one canonical simulated mutation)'
    [void](RequestJson DELETE "$base/api/dev/e2e/assistant/mutation-guard/$($conversation.conversationId)" $controlHeader)
}

Write-Output 'HOSTED_CALLS: 0'
