$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dist = Join-Path $root "dist"
$minifyScript = Join-Path $root "minify.mjs"
$hasNode = [bool](Get-Command node -ErrorAction SilentlyContinue)

$targets = @(
    @{ Name = "chrome"; Manifest = "manifest.json" },
    @{ Name = "firefox"; Manifest = "manifest(firefox).json" }
)

$copyItems = @(
    "favicon",
    "fonts",
    "images",
    "locales",
    "scripts",
    "svgs",
    "index.html",
    "spotify-player.html",
    "style.css",
    "docs\whats-new.html"
)

foreach ($target in $targets) {
    $outDir = Join-Path $dist $target.Name
    if (Test-Path $outDir) {
        Remove-Item -Recurse -Force $outDir
    }
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null

    foreach ($item in $copyItems) {
        $src = Join-Path $root $item
        if (-not (Test-Path $src)) {
            throw "Required build input missing: $item ($src)"
        }
        $dest = Join-Path $outDir $item
        $destParent = Split-Path -Parent $dest
        if (-not (Test-Path $destParent)) {
            New-Item -ItemType Directory -Force -Path $destParent | Out-Null
        }
        Copy-Item -Recurse -Force $src $dest
    }

    # Drop contributor READMEs from packaged folders
    Get-ChildItem -Path $outDir -Recurse -Filter "README.md" -File -ErrorAction SilentlyContinue | Remove-Item -Force

    Copy-Item -Force (Join-Path $root $target.Manifest) (Join-Path $outDir "manifest.json")

    if ($hasNode -and (Test-Path $minifyScript)) {
        node $minifyScript $outDir
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    $noticeText = @"
MYNT: Material You New Tab
Copyright (c) 2024-2026 Prem, 2023-2025 XengShi
Licensed under the GNU General Public License v3.0 (GPL-3.0)
Source code: https://github.com/prem-k-r/MaterialYouNewTab
License text: https://www.gnu.org/licenses/gpl-3.0.html

Original or modified distributions must comply with the GPL-3.0 terms,
including retaining copyright and license notices and providing the corresponding source code.
"@
    Set-Content -Path (Join-Path $outDir "NOTICE.txt") -Value $noticeText -Encoding UTF8

    $manifestData = Get-Content -Raw (Join-Path $outDir "manifest.json") | ConvertFrom-Json
    $zipPath = Join-Path $dist "mynt-$($target.Name)-v$($manifestData.version).zip"
    Get-ChildItem -Path $dist -Filter "mynt-$($target.Name)*.zip" -ErrorAction SilentlyContinue | Remove-Item -Force
    $zipArchive = [System.IO.Compression.ZipFile]::Open(
        $zipPath,
        [System.IO.Compression.ZipArchiveMode]::Create
    )
    try {
        $baseLen = $outDir.TrimEnd('\', '/').Length + 1
        foreach ($file in Get-ChildItem -Path $outDir -Recurse -File) {
            $entryName = $file.FullName.Substring($baseLen).Replace('\', '/')
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zipArchive,
                $file.FullName,
                $entryName,
                [System.IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    } finally {
        $zipArchive.Dispose()
    }

    $zipSizeKb = [Math]::Round(((Get-Item $zipPath).Length / 1KB), 1)
    Write-Host "Built $($target.Name) -> $outDir ($zipPath, $zipSizeKb KB)"
}
