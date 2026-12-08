# temuul R2 bucket-ийг хуучин account-аас шинэ account руу хуулна (rclone ашиглана).
# Анхдагч нь DRY-RUN (юу ч хуулахгүй). Жинхэнэ хуулалт: .\r2-migrate.ps1 -Apply
# Утгыг scripts\r2-migrate.env-ээс уншина. Нууц утгыг дэлгэцэнд хэвлэхгүй.
param([switch]$Apply)
$ErrorActionPreference = 'Stop'
# rclone stderr-д NOTICE бичдэг тул native команд алдаа болгохгүй
if ($PSVersionTable.PSVersion.Major -ge 7) { $PSNativeCommandUseErrorActionPreference = $false }

$envFile = Join-Path $PSScriptRoot 'r2-migrate.env'
$v = @{}
foreach ($line in Get-Content $envFile -Encoding UTF8) {
  if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$' -and $line -notmatch '^\s*#') { $v[$Matches[1]] = $Matches[2] }
}
foreach ($k in 'OLD_ACCOUNT_ID','OLD_ACCESS_KEY_ID','OLD_SECRET_ACCESS_KEY','OLD_BUCKET','NEW_ACCOUNT_ID','NEW_ACCESS_KEY_ID','NEW_SECRET_ACCESS_KEY','NEW_BUCKET') {
  if (-not $v[$k]) { throw "$k хоосон байна ($envFile)." }
}
if ($v.OLD_ACCOUNT_ID -eq $v.NEW_ACCOUNT_ID) { throw 'OLD ба NEW account ижил байна. Шалгана уу.' }
if (-not (Get-Command rclone -ErrorAction SilentlyContinue)) { throw 'rclone суугаагүй байна. winget install Rclone.Rclone' }

# rclone-ийн remote-ыг env-ээр тодорхойлно (rclone.conf-д нууц үг үлдэхгүй).
foreach ($r in 'OLD','NEW') {
  Set-Item "env:RCLONE_CONFIG_${r}_TYPE" 's3'
  Set-Item "env:RCLONE_CONFIG_${r}_PROVIDER" 'Cloudflare'
  Set-Item "env:RCLONE_CONFIG_${r}_ENDPOINT" "https://$($v["${r}_ACCOUNT_ID"]).r2.cloudflarestorage.com"
  Set-Item "env:RCLONE_CONFIG_${r}_ACCESS_KEY_ID" $v["${r}_ACCESS_KEY_ID"]
  Set-Item "env:RCLONE_CONFIG_${r}_SECRET_ACCESS_KEY" $v["${r}_SECRET_ACCESS_KEY"]
  Set-Item "env:RCLONE_CONFIG_${r}_NO_CHECK_BUCKET" 'true'   # bucket-д хязгаарласан token-д шаардлагатай
}
$src = "OLD:$($v.OLD_BUCKET)"; $dst = "NEW:$($v.NEW_BUCKET)"

Write-Host "Эх:  $src"; Write-Host "Зорилго: $dst"
Write-Host '--- Эх bucket-ийн хэмжээ ---'
rclone size $src
Write-Host '--- Зорилго bucket-ийн одоогийн хэмжээ ---'
rclone size $dst

if (-not $Apply) {
  Write-Host '--- DRY-RUN ---'
  & { $ErrorActionPreference = "Continue"; rclone copy $src $dst --dry-run --checksum --transfers 16 -v 2>&1 | Select-Object -Last 15 }
  Write-Host "`nDRY-RUN дууслаа, юу ч хуулаагүй. Хуулахын тулд: .\r2-migrate.ps1 -Apply"
  return
}

Write-Host '--- ХУУЛЖ БАЙНА ---'
rclone copy $src $dst --checksum --transfers 16 --progress
Write-Host '--- ШАЛГАЖ БАЙНА ---'
rclone check $src $dst --one-way
if ($LASTEXITCODE -eq 0) { Write-Host 'OK: бүх файл таарлаа. Хуучин bucket-ийг устгаж БОЛОХГҮЙ, эхлээд DB-ийн URL-ыг шинэчилж шалгана.' }
else { Write-Host "АНХААР: зөрүү илэрлээ (exit $LASTEXITCODE). Дахин ажиллуулж үзнэ үү." }
