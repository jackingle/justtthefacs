param([ValidateSet("auto","cpu","cuda")][string]$Device="auto", [int]$Threads=4, [string]$PythonPath, [switch]$ResearchUse)
$ErrorActionPreference="Stop"
Set-Location -LiteralPath $PSScriptRoot
try{
    if(-not $ResearchUse){
      Write-Host "Py-Feat v2 model terms: https://huggingface.co/py-feat/face_multitask_v2"
      $confirm=Read-Host "Type YES if you reviewed the model terms and your intended use is permitted"
      if($confirm -cne "YES"){Write-Host "Companion not started.";exit 0}
    }
    if($PythonPath){$python=(Resolve-Path -LiteralPath $PythonPath).Path}
    elseif(Test-Path -LiteralPath ".venv\Scripts\python.exe"){$python=(Resolve-Path -LiteralPath ".venv\Scripts\python.exe").Path}
    elseif(Test-Path -LiteralPath "..\.venv\Scripts\python.exe"){$python=(Resolve-Path -LiteralPath "..\.venv\Scripts\python.exe").Path}
    else{throw "Run setup.bat first or pass -PythonPath with your existing Python 3.12 virtual environment."}
    if($Threads -lt 1 -or $Threads -gt 64){throw "Threads must be 1–64."}
    & $python research/server.py --research-use --device $Device --threads $Threads
    if($LASTEXITCODE -ne 0){throw "Companion stopped with exit code $LASTEXITCODE. Run setup.bat if dependencies are missing."}
}catch{
    Write-Host "Start failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
