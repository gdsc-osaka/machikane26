param([string]$Compiler)
$ErrorActionPreference='Stop'
if(-not $Compiler){$installation=& "${env:ProgramFiles(x86)}/Microsoft Visual Studio/Installer/vswhere.exe" -latest -products '*' -property installationPath;$Compiler=Join-Path $installation 'MSBuild/Current/Bin/Roslyn/csc.exe'}
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$target=Join-Path ([IO.Path]::GetTempPath()) ('machikane-visual-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $target|Out-Null
Copy-Item "$PSScriptRoot/Stubs.cs","$PSScriptRoot/Runner.cs","$root/Assets/Scripts/UnknownSubstancePresenter.cs","$root/Assets/Scripts/AdoptedStopWaveHud.cs","$root/Assets/Scripts/GameState/ArGameState.cs" $target
$json=Join-Path (Split-Path (Split-Path $Compiler)) 'Newtonsoft.Json.dll'
Copy-Item $json $target
Push-Location $target
try{
& $Compiler /nologo /define:UNITY_ANDROID /target:library /out:hud-android-boundary-check.dll /r:Newtonsoft.Json.dll AdoptedStopWaveHud.cs Stubs.cs UnknownSubstancePresenter.cs ArGameState.cs
if($LASTEXITCODE -ne 0){throw 'Android C# HUD boundary compilation failed'}
& $Compiler /nologo /out:visual-tests.exe /r:Newtonsoft.Json.dll AdoptedStopWaveHud.cs Stubs.cs Runner.cs UnknownSubstancePresenter.cs ArGameState.cs
if($LASTEXITCODE -ne 0){throw 'Visual presenter compilation failed'}
& ./visual-tests.exe
if($LASTEXITCODE -ne 0){throw 'Visual regression failed'}
}finally{Pop-Location}
