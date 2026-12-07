@echo off
setlocal

cd /d "%~dp0backend"

powershell -NoProfile -Command "try { $client = New-Object System.Net.Sockets.TcpClient; $client.Connect('127.0.0.1',5000); $client.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 (
    where py >nul 2>&1
    if errorlevel 1 (
        echo Python launcher "py" was not found. Install Python, then try again.
        pause
        exit /b 1
    )
    start "Foodie Backend" /D "%~dp0backend" cmd /k py app.py
)

for /l %%i in (1,1,30) do (
    powershell -NoProfile -Command "try { $client = New-Object System.Net.Sockets.TcpClient; $client.Connect('127.0.0.1',5000); $client.Close(); exit 0 } catch { exit 1 }" >nul 2>&1
    if not errorlevel 1 goto open_site
    timeout /t 1 /nobreak >nul
)

echo Flask did not respond on port 5000. Check the Foodie Backend terminal.
pause
exit /b 1

:open_site
start "" "http://127.0.0.1:5000"
exit /b 0
