param(
    [string]$ArduinoCliPath = "arduino-cli",
    [switch]$SelfTest,
    [switch]$SerialDiagnostic
)

$ErrorActionPreference = "Stop"

$sourcePath = Join-Path $PSScriptRoot "sketch.ino"
if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Kitchen firmware source was not found."
}

$stageRoot = Join-Path ([System.IO.Path]::GetTempPath()) (
    "casahost-kitchen-build-" + [guid]::NewGuid().ToString("N")
)
$sketchDirectory = Join-Path $stageRoot "Kitchen"
$buildDirectory = Join-Path $stageRoot "build"
New-Item -ItemType Directory -Path $sketchDirectory -Force | Out-Null
New-Item -ItemType Directory -Path $buildDirectory -Force | Out-Null

# Arduino CLI requires the primary INO name to match its containing folder.
Copy-Item -LiteralPath $sourcePath -Destination (Join-Path $sketchDirectory "Kitchen.ino")

$arguments = @(
    "compile",
    "--fqbn", "esp32:esp32:esp32",
    "--build-path", $buildDirectory
)
$compileFlags = @()
if ($SelfTest) {
    $compileFlags += "-DCASAHOST_VELXIO_SELF_TEST=1"
}
if ($SerialDiagnostic) {
    $compileFlags += "-DCASAHOST_VELXIO_SERIAL_DIAGNOSTIC=1"
}
if ($compileFlags.Count -gt 0) {
    $arguments += @("--build-property", "compiler.cpp.extra_flags=$($compileFlags -join ' ')")
}
$arguments += $sketchDirectory

Write-Output "CASAHOST Kitchen ESP32 compile: esp32:esp32:esp32"
Write-Output "Staged source: $sketchDirectory\Kitchen.ino"
Write-Output "Build output: $buildDirectory"
Write-Output "Simulation self-test: $(if ($SelfTest) { 'ENABLED' } else { 'DISABLED' })"
Write-Output "Serial diagnostic: $(if ($SerialDiagnostic) { 'ENABLED' } else { 'DISABLED' })"

& $ArduinoCliPath @arguments
if ($LASTEXITCODE -ne 0) {
    throw "Arduino CLI compilation failed with exit code $LASTEXITCODE."
}

Write-Output "Kitchen firmware compile: PASS"
