$ErrorActionPreference = 'Stop'
$prefix = Join-Path ([IO.Path]::GetTempPath()) 'casahost-r15-local-mqtt'
& npm install --prefix $prefix --no-save --no-package-lock --ignore-scripts aedes@0.51.3 mqtt@5.10.4 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'LOCAL_MQTT_TEST_DEPENDENCIES_FAILED' }
foreach ($name in @('aedes', 'mqtt')) {
    $package = Join-Path $prefix "node_modules/$name/package.json"
    if (-not (Test-Path -LiteralPath $package)) { throw "LOCAL_MQTT_TEST_PACKAGE_MISSING_$name" }
}
Write-Output 'LOCAL_MQTT_TEST_DEPENDENCIES=READY'
