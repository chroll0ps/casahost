param(
    [int]$Port = 8000,
    [string]$PropertyId = "r15-runtime-unblock",
    [switch]$StartOnly,
    [switch]$AcceptanceMode
)

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$mlRoot = Split-Path -Parent $scriptRoot
$python = Join-Path $mlRoot ".venv\Scripts\python.exe"
$artifact = Join-Path $mlRoot "evaluation\r15_hosted_runtime_unblock.json"
$envNames = @(
    "CASAHOST_LLM_PROVIDER",
    "CASAHOST_LLM_BASE_URL",
    "CASAHOST_LLM_MODEL",
    "CASAHOST_LLM_API_KEY",
    "CASAHOST_ML_SERVICE_TOKEN"
)

function Get-UserEnvironmentValue([string]$Name) {
    return [Environment]::GetEnvironmentVariable($Name, "User")
}

function Set-ChildEnvironment {
    foreach ($name in $envNames) {
        $value = Get-UserEnvironmentValue $name
        if ([string]::IsNullOrWhiteSpace($value)) {
            throw "Required User-scope variable is missing: $name"
        }
        Set-Item -Path ("Env:" + $name) -Value $value
    }
}

function Get-HttpSnapshot([string]$Uri, [hashtable]$Headers = @{}, [string]$Method = "GET", [string]$Body = $null) {
    $request = $null
    $response = $null
    try {
        $request = [System.Net.HttpWebRequest]::Create($Uri)
        $request.Method = $Method
        $request.Timeout = 15000
        $request.ReadWriteTimeout = 15000
        foreach ($key in $Headers.Keys) {
            if ($key -eq "Content-Type") {
                $request.ContentType = [string]$Headers[$key]
            } else {
                $request.Headers[$key] = [string]$Headers[$key]
            }
        }
        if ($null -ne $Body) {
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($Body)
            $request.ContentLength = $bytes.Length
            $stream = $request.GetRequestStream()
            $stream.Write($bytes, 0, $bytes.Length)
            $stream.Dispose()
        }
        $response = $request.GetResponse()
    } catch [System.Net.WebException] {
        $response = $_.Exception.Response
        if ($null -eq $response) {
            return [PSCustomObject]@{ Status = 0; Body = "REQUEST_FAILED"; Error = "WebException" }
        }
    } catch {
        return [PSCustomObject]@{ Status = 0; Body = "REQUEST_FAILED"; Error = $_.Exception.GetType().Name }
    }
    $status = 0
    try {
        $status = [int]$response.StatusCode
        $stream = $response.GetResponseStream()
        if ($null -eq $stream) {
            return [PSCustomObject]@{ Status = $status; Body = ""; Error = $null }
        }
        $reader = New-Object System.IO.StreamReader($stream)
        $content = $reader.ReadToEnd()
        $reader.Dispose()
        $stream.Dispose()
        return [PSCustomObject]@{ Status = $status; Body = $content; Error = $null }
    } catch {
        return [PSCustomObject]@{ Status = $status; Body = ""; Error = "ResponseReadError" }
    }
}

function Get-HttpStatus([string]$Uri) {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri $Uri -TimeoutSec 15
        return [int]$response.StatusCode
    } catch [System.Net.WebException] {
        if ($null -ne $_.Exception.Response) {
            return [int]$_.Exception.Response.StatusCode
        }
        return 0
    } catch {
        return 0
    }
}

Set-ChildEnvironment
$env:CASAHOST_LLM_ACCEPTANCE_MODE = if ($AcceptanceMode) { "true" } else { "false" }
$env:PYTHONPATH = $mlRoot

foreach ($name in $envNames) {
    $present = -not [string]::IsNullOrWhiteSpace((Get-Item ("Env:" + $name)).Value)
    Write-Output ("{0}: {1}" -f $name, ($(if ($present) { "PRESENT" } else { "MISSING" })))
}
Write-Output ("Provider: {0}" -f $env:CASAHOST_LLM_PROVIDER)
Write-Output ("Model: {0}" -f $env:CASAHOST_LLM_MODEL)
Write-Output ("429 retry policy: {0}" -f $(if ($AcceptanceMode) { "acceptance-zero-retries" } else { "production-configured" }))

$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
$startedProcess = $null
if ($StartOnly -and $null -ne $listener) {
    throw "StartOnly requires port $Port to be free; refusing to reuse an unknown ML process."
}
if ($null -eq $listener) {
    if (-not (Test-Path $python)) { throw "ML virtual-environment Python was not found." }
    $startedProcess = Start-Process -FilePath $python -WorkingDirectory $mlRoot -ArgumentList @(
        "-m", "uvicorn", "casahost_ml.api.app:app", "--host", "127.0.0.1", "--port", "$Port"
    ) -WindowStyle Hidden -PassThru
    $deadline = (Get-Date).AddSeconds(20)
    do {
        Start-Sleep -Milliseconds 250
        $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    } while ($null -eq $listener -and (Get-Date) -lt $deadline)
}

$base = "http://127.0.0.1:$Port"
$live = [PSCustomObject]@{ Status = Get-HttpStatus "$base/health/live"; Body = ""; Error = $null }
$ready = [PSCustomObject]@{ Status = Get-HttpStatus "$base/health/ready"; Body = ""; Error = $null }
if ($StartOnly) {
    $activeListener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    Write-Output ("ML_LISTENER_PID={0}" -f $(if ($null -ne $activeListener) { $activeListener.OwningProcess } else { "NOT_LISTENING" }))
    Write-Output ("FASTAPI_LIVENESS_HTTP={0}" -f $live.Status)
    Write-Output ("FASTAPI_READINESS_HTTP={0}" -f $ready.Status)
    return
}
$request = @{ text = "Which rooms are in this property?"; language = "ENGLISH"; conversation_id = "r15-runtime-unblock-$([guid]::NewGuid())"; context = @{}; referents = @() } | ConvertTo-Json -Compress
$unauth = Get-HttpSnapshot "$base/internal/v1/properties/$PropertyId/assistant/semantic-plan" @{} "POST" $request
$authHeaders = @{ Authorization = ("Bearer " + $env:CASAHOST_ML_SERVICE_TOKEN); "Content-Type" = "application/json" }
$auth = Get-HttpSnapshot "$base/internal/v1/properties/$PropertyId/assistant/semantic-plan" $authHeaders "POST" $request
$authBody = $null
if ($auth.Body -and $auth.Body -ne "REQUEST_FAILED") {
    try { $authBody = $auth.Body | ConvertFrom-Json } catch { $authBody = $null }
}

# The body is intentionally reduced to safe product metadata.  The request,
# token, provider response, reasoning and headers are never persisted.
$schemaPass = $false
$hostedReached = $false
$intent = $null
$provider = $null
$model = $null
$safeError = $null
if ($null -ne $authBody) {
    $provider = [string]$authBody.provider
    $model = [string]$authBody.model
    $intent = if ($null -ne $authBody.intent -and $authBody.intent.PSObject.Properties.Name -contains "intent") {
        [string]$authBody.intent.intent
    } else {
        [string]$authBody.intent
    }
    $safeError = [string]$authBody.safe_error_code
    $schemaPass = ($auth.Status -eq 200 -and [string]$authBody.status -eq "LLM_AVAILABLE" -and -not [string]::IsNullOrWhiteSpace($intent))
    $hostedReached = ($schemaPass -and $provider -eq "hosted_openai_compatible")
}

$evidence = [ordered]@{
    timestamp_utc = (Get-Date).ToUniversalTime().ToString("o")
    provider = $provider
    model = $model
    liveness = [ordered]@{ status = $live.Status }
    readiness = [ordered]@{ status = $ready.Status }
    semantic_endpoint = [ordered]@{ path = "/internal/v1/properties/{property_id}/assistant/semantic-plan"; unauthenticated_status = $unauth.Status; authenticated_status = $auth.Status }
    hosted_provider_reached = $hostedReached
    strict_schema = $schemaPass
    assistant_semantic_plan_status = if ($null -ne $authBody) { [string]$authBody.status } else { $null }
    intent = $intent
    safe_error_code = $safeError
    mutation_requested = $false
    mutation_executed = $false
    credential_exposed = $false
    reasoning_exposed = $false
}
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $artifact) | Out-Null
$json = $evidence | ConvertTo-Json -Depth 6
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($artifact, $json, $utf8NoBom)

Write-Output ("FastAPI liveness: HTTP {0}" -f $live.Status)
Write-Output ("FastAPI readiness: HTTP {0}" -f $ready.Status)
Write-Output ("Unauthenticated semantic endpoint: HTTP {0}" -f $unauth.Status)
Write-Output ("Authenticated semantic endpoint: HTTP {0}" -f $auth.Status)
Write-Output ("Hosted provider reached: {0}" -f ($(if ($hostedReached) { "YES" } else { "NO" })))
Write-Output ("Strict schema: {0}" -f ($(if ($schemaPass) { "PASS" } else { "FAIL" })))
Write-Output ("Intent: {0}" -f $intent)
Write-Output ("Mutation executed: NO")
Write-Output ("Sanitized evidence: {0}" -f $artifact)
