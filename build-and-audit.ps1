param(
  [string]$CommitMessage = "Update Passport Community portal",
  [switch]$SkipLighthouse
)

$ErrorActionPreference = "Continue"
Set-Location "C:\Users\David Resetar\OneDrive\Documents\passport-community"
$log = @()

npx @tailwindcss/cli -i ./input.css -o ./styles.min.css --minify 2>&1 | Out-Null
npx esbuild app.js --minify --format=esm --outfile=app.min.js 2>&1 | Out-Null
npx esbuild admin.js --minify --format=esm --outfile=admin.min.js 2>&1 | Out-Null
npx esbuild session-window.js --minify --format=esm --outfile=session-window.min.js 2>&1 | Out-Null

if ((Test-Path "styles.min.css") -and (Test-Path "fonts/fonts.css")) {
    $fontsCss = (Get-Content "fonts/fonts.css" -Raw) -replace '\./', './fonts/'
    $twCss = Get-Content "styles.min.css" -Raw
    $html = (Get-Content "index.html" -Raw) -replace '(?s)<style>.*?</style>', "<style>`n$fontsCss`n$twCss`n</style>"
    Set-Content -Path "index.html" -Value $html -Encoding UTF8 -NoNewline
}

git add index.html app.js app.min.js admin.js admin.min.js session-window.js session-window.min.js styles.min.css knowledge.txt
$log += (git commit -m $CommitMessage 2>&1)
$log += (git push origin main 2>&1)

if (-not $SkipLighthouse) {
    Start-Sleep -Seconds 45
    npx lighthouse https://leaderboard.foundersfirstcdc.org/ --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=./lighthouse-report.json --chrome-flags="--headless" 2>&1 | Out-Null
    if (Test-Path "./lighthouse-report.json") {
        $lh = Get-Content "./lighthouse-report.json" -Raw | ConvertFrom-Json
        $log += "`n=== LIGHTHOUSE SCORES ==="
        $log += "Performance:    $([math]::Round($lh.categories.performance.score * 100))"
        $log += "Accessibility:  $([math]::Round($lh.categories.accessibility.score * 100))"
        $log += "Best Practices: $([math]::Round($lh.categories.'best-practices'.score * 100))"
        $log += "SEO:            $([math]::Round($lh.categories.seo.score * 100))"
        Remove-Item -Path ".\lighthouse-report*" -Force -ErrorAction SilentlyContinue
    }
}

$output = $log -join "`n"
Write-Output $output
$output | Set-Clipboard
Write-Host "`nDone! Report copied to clipboard." -ForegroundColor Green