# Vertal Camera Bridge · instalação no Windows (PowerShell). Precisa do Node.js 18+ (nodejs.org).
# Baixa o go2rtc v1.10.0 (MIT) da página oficial de releases para a pasta da Ponte.
$ErrorActionPreference = "Stop"
$Version = "v1.10.0"
$Dir = if ($env:VERTAL_BRIDGE_HOME) { $env:VERTAL_BRIDGE_HOME } else { Join-Path $HOME "vertal-camera-bridge" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Error "Instale o Node.js 18+ (https://nodejs.org) e rode de novo." }
New-Item -ItemType Directory -Force -Path (Join-Path $Dir "data") | Out-Null
Copy-Item -Recurse -Force -Path (Join-Path $PSScriptRoot "bin"), (Join-Path $PSScriptRoot "src"), (Join-Path $PSScriptRoot "presets.json"), (Join-Path $PSScriptRoot "package.json") -Destination $Dir
Push-Location $Dir; npm install --omit=dev --no-audit --no-fund; Pop-Location
$Arch = if ([Environment]::Is64BitOperatingSystem) { "win64" } else { "win32" }
$Zip = Join-Path $env:TEMP "go2rtc.zip"
Invoke-WebRequest -Uri "https://github.com/AlexxIT/go2rtc/releases/download/$Version/go2rtc_$Arch.zip" -OutFile $Zip
Expand-Archive -Force -Path $Zip -DestinationPath $Dir
$Yaml = Join-Path $Dir "data\go2rtc.yaml"
if (-not (Test-Path $Yaml)) { "api:`n  listen: `"127.0.0.1:1984`"`nrtsp:`n  listen: `"`"`nstreams: {}`n" | Set-Content -Encoding UTF8 $Yaml }
Write-Host ""
Write-Host "Instalado em $Dir. Abra dois terminais nessa pasta:"
Write-Host "  1) .\go2rtc.exe -config data\go2rtc.yaml"
Write-Host "  2) `$env:VERTAL_BRIDGE_DIR='$Dir\data'; node bin\vertal-camera-bridge.mjs discover"
Write-Host "     node bin\vertal-camera-bridge.mjs add `"Portao`" --brand intelbras --ip 192.168.0.20 --user admin --pass SENHA"
Write-Host "     node bin\vertal-camera-bridge.mjs pair CODIGO --server ... --key ...   (comando pronto no painel)"
Write-Host "     node bin\vertal-camera-bridge.mjs run"
Write-Host "Para iniciar com o Windows, crie uma Tarefa Agendada 'Ao fazer logon' para os dois comandos (ou use o NSSM)."
