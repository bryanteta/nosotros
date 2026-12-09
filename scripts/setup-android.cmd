@echo off
setlocal EnableDelayedExpansion
rem Instala las herramientas de linea de comandos de Android (sin Android Studio)
rem y deja ANDROID_HOME y JAVA_HOME configurados para tu usuario.

set "SDK=%LOCALAPPDATA%\Android\Sdk"
set "ZIP=%TEMP%\android-cmdline-tools.zip"
set "URL=https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip"

rem --- Java 17 ---
for /d %%J in ("C:\Program Files\Microsoft\jdk-17*") do set "JDK=%%~J"
if not defined JDK (
  echo No encontre Java 17 en C:\Program Files\Microsoft. Instala Microsoft.OpenJDK.17 primero.
  exit /b 1
)
echo Java: !JDK!
setx JAVA_HOME "!JDK!" >nul
set "JAVA_HOME=!JDK!"
set "PATH=!JDK!\bin;%PATH%"

rem --- Herramientas de linea de comandos ---
if not exist "%SDK%\cmdline-tools\latest\bin\sdkmanager.bat" (
  echo Descargando herramientas de Android...
  curl -L --fail -o "%ZIP%" "%URL%" || exit /b 1
  if not exist "%SDK%\cmdline-tools" mkdir "%SDK%\cmdline-tools"
  if exist "%SDK%\cmdline-tools\tmp" rmdir /s /q "%SDK%\cmdline-tools\tmp"
  mkdir "%SDK%\cmdline-tools\tmp"
  tar -xf "%ZIP%" -C "%SDK%\cmdline-tools\tmp" || exit /b 1
  move "%SDK%\cmdline-tools\tmp\cmdline-tools" "%SDK%\cmdline-tools\latest" >nul || exit /b 1
  rmdir /s /q "%SDK%\cmdline-tools\tmp"
  del "%ZIP%"
)
setx ANDROID_HOME "%SDK%" >nul
set "ANDROID_HOME=%SDK%"

set "SDKMANAGER=%SDK%\cmdline-tools\latest\bin\sdkmanager.bat"

echo Aceptando licencias de Android...
(for /l %%i in (1,1,30) do @echo y) | call "%SDKMANAGER%" --sdk_root="%SDK%" --licenses >nul

echo Instalando plataforma, build-tools, NDK y CMake (puede tardar varios minutos)...
call "%SDKMANAGER%" --sdk_root="%SDK%" "platform-tools" "platforms;android-36" "build-tools;36.0.0" "ndk;27.1.12297006" "cmake;3.22.1" || exit /b 1

echo.
echo LISTO: herramientas de Android instaladas en %SDK%
endlocal
