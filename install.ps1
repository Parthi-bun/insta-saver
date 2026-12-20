# Installs or updates Insta Saver on Windows. No administrator rights needed.
# Everything goes in %USERPROFILE%\.insta-saver, including its own copy of Python.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072

    $app = if ($env:INSTA_SAVER_APP) { $env:INSTA_SAVER_APP } else { Join-Path $HOME '.insta-saver' }
    $source = if ($env:INSTA_SAVER_SOURCE) { $env:INSTA_SAVER_SOURCE } else { 'https://github.com/Parthi-bun/insta-saver/archive/refs/heads/main.zip' }
    $uv = Join-Path $app 'uv\uv.exe'
    $exe = Join-Path $app 'bin\insta-saver.exe'
    $settings = @{
        INSTA_SAVER_APP = $app; UV_TOOL_DIR = "$app\app"; UV_TOOL_BIN_DIR = "$app\bin"
        UV_PYTHON_INSTALL_DIR = "$app\python"; UV_CACHE_DIR = "$app\cache"
        UV_PYTHON_PREFERENCE = 'only-managed'; UV_NO_CONFIG = '1'
    }
    $before = @{}
    foreach ($name in $settings.Keys) {
        $before[$name] = [Environment]::GetEnvironmentVariable($name)
        [Environment]::SetEnvironmentVariable($name, $settings[$name])
    }
    try {
        Write-Host 'Installing Insta Saver (about a minute)...'
        New-Item -ItemType Directory -Force $app | Out-Null
        if (-not (Test-Path $uv)) {
            $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'aarch64' } else { 'x86_64' }
            $zip = Join-Path $app 'uv.zip'
            Invoke-WebRequest -UseBasicParsing "https://github.com/astral-sh/uv/releases/latest/download/uv-$arch-pc-windows-msvc.zip" -OutFile $zip
            Expand-Archive -Force $zip (Join-Path $app 'uv')
            Remove-Item $zip
        }
        if (Test-Path $exe) { & $exe stop }
        # Windows PowerShell treats anything a program prints to stderr as an error, so check exit codes instead.
        $ErrorActionPreference = 'Continue'
        & $uv tool install --quiet --force --reinstall --python 3.12 $source
        if ($LASTEXITCODE) { throw 'The download did not finish. Check your internet connection and try again.' }
        Remove-Item -Recurse -Force "$app\cache" -ErrorAction SilentlyContinue
        & $exe install
        if ($LASTEXITCODE) { throw 'Insta Saver was installed but could not start.' }
        & $exe open
        Write-Host "Done. Insta Saver is open in your browser, and there's an icon for next time."
    } finally {
        foreach ($name in $before.Keys) { [Environment]::SetEnvironmentVariable($name, $before[$name]) }
    }
}
