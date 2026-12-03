$ErrorActionPreference = 'Stop'
$appDir = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw -LiteralPath (Join-Path $appDir 'package.json') | ConvertFrom-Json).version
$target = Join-Path $appDir 'src-tauri/target/release'
$output = Join-Path $appDir 'release/windows'
$portable = Join-Path $target 'lightpage.exe'
$setup = Join-Path $target "bundle/nsis/LightPage_${version}_x64-setup.exe"

foreach ($artifact in @($portable, $setup)) {
    $file = Get-Item -LiteralPath $artifact
    if ($file.VersionInfo.ProductVersion -notlike "$version*") {
        throw "Unexpected version in $($file.FullName). Expected $version."
    }
}

New-Item -ItemType Directory -Path $output -Force | Out-Null
$baseName = "LightPage_${version}_windows-x64"
$names = @("$baseName-setup.exe", "$baseName.exe")
Copy-Item -LiteralPath $setup -Destination (Join-Path $output $names[0]) -Force
Copy-Item -LiteralPath $portable -Destination (Join-Path $output $names[1]) -Force
Copy-Item -LiteralPath $portable -Destination (Join-Path $output 'LightPage.exe') -Force

$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
    $hashes = foreach ($name in $names) {
        $stream = [IO.File]::OpenRead((Join-Path $output $name))
        try {
            $hash = [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
            "$hash  $name"
        } finally {
            $stream.Dispose()
        }
    }
} finally {
    $sha256.Dispose()
}
$hashes | Set-Content -Encoding ASCII -LiteralPath (Join-Path $output 'SHA256SUMS.txt')
$names | ForEach-Object { Join-Path $output $_ }
