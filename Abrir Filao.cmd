@echo off
rem Liga o Filao e abre no navegador. Feche esta janela para desligar.
cd /d "%~dp0"
start "" /b cmd /c "timeout /t 3 >nul & start http://127.0.0.1:4317"
node servidor.mjs
pause
