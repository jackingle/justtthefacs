param([switch]$Cuda, [string]$PythonPath)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
function Check-Native([string]$What) {
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)." }
}
function Find-Uv {
    $cmd=Get-Command uv -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates=@("$env:LOCALAPPDATA\Microsoft\WinGet\Links\uv.exe","$env:USERPROFILE\.local\bin\uv.exe","$env:LOCALAPPDATA\uv\bin\uv.exe")
    foreach($c in $candidates){ if (Test-Path -LiteralPath $c) { return $c } }
    return $null
}
try {
    $uv=Find-Uv
    if (-not $uv) {
        Write-Host "Installing uv with WinGet..."
        winget install --id astral-sh.uv -e --accept-package-agreements --accept-source-agreements
        Check-Native "uv installation"
        $env:Path=[System.Environment]::GetEnvironmentVariable("Path","Machine")+";"+[System.Environment]::GetEnvironmentVariable("Path","User")+";"+$env:Path
        $uv=Find-Uv
        if(-not $uv){throw "Open a new PowerShell window, then run setup.bat again."}
    }
    if($PythonPath) {
        $python=(Resolve-Path -LiteralPath $PythonPath).Path
    } elseif(Test-Path -LiteralPath ".venv\Scripts\python.exe") {
        $python=(Resolve-Path -LiteralPath ".venv\Scripts\python.exe").Path
    } elseif(Test-Path -LiteralPath "..\.venv\Scripts\python.exe") {
        $python=(Resolve-Path -LiteralPath "..\.venv\Scripts\python.exe").Path
    } else {
        & $uv python install 3.12
        Check-Native "Python installation"
        & $uv venv --python 3.12
        Check-Native "Virtual environment"
        $python=(Resolve-Path -LiteralPath ".venv\Scripts\python.exe").Path
    }
    & $python -c "import sys; assert sys.version_info[:2]==(3,12) and sys.prefix!=sys.base_prefix, 'Use a Python 3.12 virtual environment'"
    Check-Native "Python environment check"
    # Pin wheels for the selected backend. Native CUDA torchcodec 0.11 has no Win64 wheel.
    # CUDA builds of 0.13 are published for CPython 3.12 and support torch >=2.11.
    if($Cuda){
        Write-Host "Installing NVIDIA CUDA 13.0 packages. A compatible NVIDIA driver/GPU is required."
        $index="https://download.pytorch.org/whl/cu130"
        $torch="torch==2.11.0+cu130"; $vision="torchvision==0.26.0+cu130"; $codec="torchcodec==0.13.0+cu130"
    } else {
        $index="https://download.pytorch.org/whl/cpu"
        $torch="torch==2.11.0+cpu"; $vision="torchvision==0.26.0+cpu"; $codec="torchcodec==0.11.0+cpu"
    }
    & $uv pip install --python $python --index-url $index $torch $vision $codec
    Check-Native "PyTorch installation"
    & $uv pip install --python $python --extra-index-url $index -r research/requirements.txt $torch $vision $codec
    Check-Native "Py-Feat installation"
    $root=Join-Path $env:LOCALAPPDATA "JustTheFACS\ffmpeg"
    $bin=Join-Path $root "ffmpeg-8.1-full_build-shared\bin"
    if($env:JTF_FFMPEG_BIN -and (Test-Path -LiteralPath $env:JTF_FFMPEG_BIN)){$bin=$env:JTF_FFMPEG_BIN}
    if(-not (Test-Path -LiteralPath (Join-Path $bin "avcodec-62.dll")) -or -not (Test-Path -LiteralPath (Join-Path $bin "ffprobe.exe"))){
        $bin=Join-Path $root "ffmpeg-8.1-full_build-shared\bin"
        New-Item -ItemType Directory -Force -Path $root | Out-Null
        $zip=Join-Path ([System.IO.Path]::GetTempPath()) ("jtf-ffmpeg-"+[guid]::NewGuid()+".zip")
        try{
            Write-Host "Downloading pinned FFmpeg 8.1 full-shared..."
            Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/GyanD/codexffmpeg/releases/download/8.1/ffmpeg-8.1-full_build-shared.zip" -OutFile $zip
            $hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
            if($hash -ne "E184E012CA9A3527ED45D61F8E250C50B07B8661D90849820EA754239049EFB4"){throw "FFmpeg download checksum mismatch."}
            Expand-Archive -LiteralPath $zip -DestinationPath $root -Force
        }finally{if(Test-Path -LiteralPath $zip){Remove-Item -LiteralPath $zip}}
    }
    $env:JTF_FFMPEG_BIN=$bin
    & $python -c "import sys; sys.path.insert(0,'research'); import torch; from win_runtime import configure_ffmpeg; configure_ffmpeg(); import torchcodec; from feat import Detectorv2; print('TorchCodec and Py-Feat import successfully. CUDA available:', torch.cuda.is_available())"
    Check-Native "Runtime smoke test"
    if($Cuda){& $python -c "import torch; assert torch.cuda.is_available(), 'CUDA not available; update NVIDIA driver or use CPU setup'";Check-Native "CUDA check"}
    Write-Host "Setup complete. Run start.bat to launch the companion. If you supplied -PythonPath, pass that same path to start.bat."
} catch {
    Write-Host "Setup failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
