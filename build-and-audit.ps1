param(
  [string]$CommitMessage = "Clean up duplicate tabs, fix PIN/OTP bugs, remove polling waste, and add self-diagnostics",
  [switch]$SkipLighthouse,
  [switch]$DryRun
)

$ErrorActionPreference = "Continue"
$ProjectRoot = "C:\Users\David Resetar\OneDrive\Documents\passport-community"
Set-Location $ProjectRoot

$Report = [System.Text.StringBuilder]::new()
function Add-Line([string]$Text = "") { [void]$Report.AppendLine($Text) }
function Add-Section([string]$Title) {
  Add-Line ""
  Add-Line "=========================================="
  Add-Line "## $Title"
  Add-Line "=========================================="
}

Add-Section "1. PRE-BUILD STATIC AND SECURITY SELF-AUDIT"
$scanFiles = @("index.html", "app.js", "admin.js", "session-window.js")
$auditErrors = @()

foreach ($f in $scanFiles) {
  if (-not (Test-Path $f)) { $auditErrors += "Missing required file: $f"; continue }
  $raw = Get-Content $f -Raw -Encoding UTF8
  if ($raw -match "(service_role|pwd=[a-zA-Z0-9]{12,}|AKfycb[a-zA-Z0-9_-]{30,})") {
    $auditErrors += "SECURITY: Secret or service_role detected in $f"
  }
  if ($raw -match "(fonts\.googleapis\.com|fonts\.gstatic\.com|hotjar|fullstory|logrocket|clarity\.ms|mixpanel)") {
    $auditErrors += "PRIVACY: Prohibited external CDN or tracker detected in $f"
  }
  if ($raw -match "\.from\(\s*['""](profiles|users|sessions|attendance_logs|homework_submissions|activity_work_submissions|public_leaderboard)['""]\s*\)") {
    $auditErrors += "SECURITY/HYGIENE: Direct .from() table/view query detected in $f"
  }
  if ($raw.Contains([string][char]0x00E2 + [string][char]0x20AC)) {
    $auditErrors += "ENCODING: Mojibake UTF-8 corruption detected in $f"
  }
}

$appRaw = Get-Content "app.js" -Raw -Encoding UTF8
$htmlRaw = Get-Content "index.html" -Raw -Encoding UTF8
if ($appRaw -match "dash-tab-btn" -or $htmlRaw -match "dash-tab-btn") {
  $auditErrors += "CLEANUP: Legacy .dash-tab-btn reference still present"
}
if ($appRaw -match "setInterval\(syncExecutiveUI" -or $appRaw -match "EMOJI_TO_MONOGRAM") {
  $auditErrors += "CLEANUP: Legacy interval DOM polling still present"
}
if ($appRaw -match "6 numeric digits") {
  $auditErrors += "TYPO: '6 numeric digits' PIN typo still present"
}

if ($auditErrors.Count -gt 0) {
  Add-Line "PRE-BUILD AUDIT FAILED:"
  $auditErrors | ForEach-Object { Add-Line "  [FAIL] $_" }
  $Report.ToString() | Set-Clipboard
  Write-Host "Pre-build self-audit failed! Details copied to clipboard." -ForegroundColor Red
  exit 1
}
Add-Line "[PASS] Zero secret leaks, zero external trackers, zero direct table queries, zero mojibake, zero dead tab/polling code."

Add-Section "2. BUNDLE, MINIFY AND CSS INLINING"
npx @tailwindcss/cli -i ./input.css -o ./styles.min.css --minify
npx esbuild app.js --minify --format=esm --outfile=app.min.js
npx esbuild admin.js --minify --format=esm --outfile=admin.min.js
npx esbuild session-window.js --minify --format=esm --outfile=session-window.min.js

if ((Test-Path "styles.min.css") -and (Test-Path "fonts/fonts.css")) {
  $fontsCss = (Get-Content "fonts/fonts.css" -Raw -Encoding UTF8) -replace '\./', './fonts/'
  $twCss = Get-Content "styles.min.css" -Raw -Encoding UTF8
  $html = (Get-Content "index.html" -Raw -Encoding UTF8) -replace '(?s)<style>.*?</style>', "<style>`n$fontsCss`n$twCss`n</style>"
  $buildStamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  $html = $html -replace '<!-- build: .*? -->', "<!-- build: $buildStamp -->"
  [System.IO.File]::WriteAllText((Join-Path $ProjectRoot "index.html"), $html, [System.Text.UTF8Encoding]::new($false))
}

$artifacts = @("index.html", "app.js", "app.min.js", "admin.js", "admin.min.js", "session-window.js", "session-window.min.js", "styles.min.css")
foreach ($a in $artifacts) {
  $item = Get-Item $a
  Add-Line ("  {0,-24} {1,8} bytes  ({2})" -f $item.Name, $item.Length, $item.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"))
}

Add-Section "3. GIT COMMIT AND DEPLOY TO origin/main"
$rollbackTag = (git tag --sort=-creatordate | Select-Object -First 1)
Add-Line "Latest Rollback Tag: $rollbackTag"
Add-Line "Rollback Command: git reset --hard $rollbackTag && git push --force-with-lease origin main"

if (-not $DryRun) {
  git add index.html app.js app.min.js admin.js admin.min.js session-window.js session-window.min.js styles.min.css knowledge.txt fastpath_intake_survey.py .gitignore
  $diffCached = git diff --cached --stat
  if ($diffCached) {
    Add-Line "--- Staged Diff Summary ---"
    Add-Line ($diffCached | Out-String)
    Add-Line (git commit -m $CommitMessage 2>&1 | Out-String)
    Add-Line (git push origin main 2>&1 | Out-String)
  } else {
    Add-Line "No staged changes to commit."
  }
} else {
  Add-Line "DryRun enabled - skipped git commit/push."
}

Add-Section "4. POST-DEPLOY LIVE ENDPOINT AND LIGHTHOUSE SELF-DIAGNOSTIC"
if (-not $DryRun) {
  Write-Host "Waiting 35s for GitHub Pages CDN propagation..." -ForegroundColor Yellow
  Start-Sleep -Seconds 35
  try {
    $resp = Invoke-WebRequest -Uri "https://leaderboard.foundersfirstcdc.org/" -UseBasicParsing -TimeoutSec 15
    $localBytes = (Get-Item "index.html").Length
    Add-Line "Live HTTP Status: $($resp.StatusCode)"
    Add-Line "Live Bytes: $($resp.RawContentLength) | Local index.html Bytes: $localBytes"
    Add-Line "ETag: $($resp.Headers['ETag']) | Cache-Control: $($resp.Headers['Cache-Control'])"
  } catch {
    Add-Line "Live Probe Warning: $($_.Exception.Message)"
  }

  if (-not $SkipLighthouse) {
    npx lighthouse https://leaderboard.foundersfirstcdc.org/ --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=./lighthouse-report.json --chrome-flags="--headless" 2>&1 | Out-Null
    if (Test-Path "./lighthouse-report.json") {
      $lh = Get-Content "./lighthouse-report.json" -Raw | ConvertFrom-Json
      Add-Line "Lighthouse Performance:    $([math]::Round($lh.categories.performance.score * 100))"
      Add-Line "Lighthouse Accessibility:  $([math]::Round($lh.categories.accessibility.score * 100))"
      Add-Line "Lighthouse Best Practices: $([math]::Round($lh.categories.'best-practices'.score * 100))"
      Add-Line "Lighthouse SEO:            $([math]::Round($lh.categories.seo.score * 100))"
      Remove-Item -Path ".\lighthouse-report*" -Force -ErrorAction SilentlyContinue
    }
  }
}

$finalReport = $Report.ToString()
Write-Output $finalReport
$finalReport | Set-Clipboard
Write-Host "`n[OK] BUILD, DEPLOY AND FULL SELF-DIAGNOSTIC COMPLETE! Report copied to clipboard." -ForegroundColor Green