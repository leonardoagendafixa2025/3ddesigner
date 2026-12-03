@echo off
title Instalador Primacor CAD 3D - Adobe Illustrator
echo ===================================================
echo   Instalando Plugin Primacor CAD 3D no Illustrator
echo ===================================================
echo.

set "DEST=%APPDATA%\Adobe\CEP\extensions\Plugin_Primacor3D_Illustrator"
if not exist "%APPDATA%\Adobe\CEP\extensions" mkdir "%APPDATA%\Adobe\CEP\extensions"
if exist "%DEST%" rmdir /s /q "%DEST%"
mkdir "%DEST%"

xcopy "%~dp0CSXS" "%DEST%\CSXS\" /E /I /Y >nul
xcopy "%~dp0jsx" "%DEST%\jsx\" /E /I /Y >nul
copy "%~dp0index.html" "%DEST%\index.html" /Y >nul

reg add HKCU\Software\Adobe\CSXS.9 /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add HKCU\Software\Adobe\CSXS.10 /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add HKCU\Software\Adobe\CSXS.11 /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
reg add HKCU\Software\Adobe\CSXS.12 /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1

echo.
echo [OK] Plugin instalado com sucesso!
echo.
echo Agora abra (ou reinicie) o Adobe Illustrator e acesse:
echo   Janela ^> Extensoes ^> Primacor CAD 3D
echo.
pause
