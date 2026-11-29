param([switch] $LocalSceneMqtt)

$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$backend = Join-Path $repoRoot 'backend'
$jar = Join-Path $backend 'target\backend-0.0.1-SNAPSHOT.jar'
$runId = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
$out = Join-Path ([IO.Path]::GetTempPath()) "casahost-wave1-spring-$runId.out.log"
$err = Join-Path ([IO.Path]::GetTempPath()) "casahost-wave1-spring-$runId.err.log"

function UserValue([string] $name) {
    return [Environment]::GetEnvironmentVariable($name, 'User')
}

$env:CASAHOST_ML_BASE_URL = 'http://127.0.0.1:8000'
$env:CASAHOST_ML_ENABLED = 'true'
$env:CASAHOST_AI_SEMANTIC_ENABLED = 'true'
$env:CASAHOST_ML_SERVICE_TOKEN = UserValue 'CASAHOST_ML_SERVICE_TOKEN'
$env:CASAHOST_AI_SERVICE_TOKEN = $env:CASAHOST_ML_SERVICE_TOKEN
$env:CASAHOST_E2E_ENABLED = 'true'
$env:CASAHOST_E2E_ACCESS_KEY = 'wave1-local-e2e-key'
$env:CASAHOST_AUTH_TEST_HARNESS = 'true'
$env:CASAHOST_DATA_ENVIRONMENT = 'TEST'
$env:CASAHOST_COOKIE_SECURE = 'false'
$env:CASAHOST_JWT_SECRET = [Convert]::ToBase64String(
    [Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
$env:SPRING_DATASOURCE_URL = 'jdbc:postgresql://127.0.0.1:5432/casahost_r144_test'
$env:SPRING_DATASOURCE_USERNAME = 'postgres'
$env:SERVER_PORT = '8086'
if ($LocalSceneMqtt) {
    # An isolated loopback broker must never receive a real MQTT account.
    $env:CASAHOST_MQTT_USERNAME = ''
    $env:CASAHOST_MQTT_PASSWORD = ''
}

if ([string]::IsNullOrWhiteSpace($env:CASAHOST_ML_SERVICE_TOKEN)) {
    throw 'CASAHOST_ML_SERVICE_TOKEN is missing at Windows User scope.'
}
if (-not (Test-Path -LiteralPath $jar)) { throw "Spring jar not found: $jar" }

$arguments = @(
    '-jar', 'target\backend-0.0.1-SNAPSHOT.jar',
    '--spring.profiles.active=e2e',
    '--server.port=8086',
    '--casahost.e2e.enabled=true',
    '--casahost.e2e.access-key=wave1-local-e2e-key',
    '--spring.datasource.url=jdbc:postgresql://127.0.0.1:5432/casahost_r144_test',
    '--spring.datasource.username=postgres',
    '--spring.datasource.password=',
    '--casahost.mqtt.enabled=false',
    '--casahost.mqtt.broker=tcp://127.0.0.1:1',
    '--casahost.ml.gateway.enabled=true',
    '--casahost.ml.gateway.base-url=http://127.0.0.1:8000',
    '--casahost.ai.semantic.enabled=true'
)
if ($LocalSceneMqtt) {
    $arguments = @($arguments | Where-Object { $_ -notlike '--casahost.mqtt.*' })
    $arguments += @(
        '--casahost.e2e.local-mqtt-simulator.enabled=true',
        '--casahost.mqtt.enabled=true',
        '--casahost.mqtt.broker=tcp://127.0.0.1:18884',
        '--casahost.mqtt.username=',
        '--casahost.mqtt.password='
    )
}
$process = Start-Process -FilePath 'java' -ArgumentList $arguments -WorkingDirectory $backend -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
Write-Output ("SPRING_PID={0}" -f $process.Id)
Write-Output 'ML_SERVICE_TOKEN: PRESENT'
Write-Output 'DATABASE: LOCAL_E2E_ONLY'
Write-Output ("SPRING_LOGS={0}" -f $out)
