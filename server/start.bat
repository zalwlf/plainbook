@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

rem 简记后端启动脚本：优先使用 JAVA_HOME，其次探测 Adoptium 安装目录。

if defined JAVA_HOME (
    if exist "%JAVA_HOME%\bin\java.exe" goto :run
)

for /d %%d in ("C:\Program Files\Eclipse Adoptium\jdk-*") do (
    if exist "%%d\bin\java.exe" set "JAVA_HOME=%%d"
)

if not defined JAVA_HOME (
    echo [错误] 未找到 JDK。请安装 OpenJDK 21+ 或设置 JAVA_HOME 后重试。
    pause
    exit /b 1
)

:run
cd /d "%~dp0"
set "JAR=%~dp0target\jianji-ledger.jar"
if not exist "%JAR%" (
    echo [错误] 未找到 %JAR%
    echo 请先在 server 目录执行：mvn -DskipTests package
    pause
    exit /b 1
)

echo 使用 JDK: %JAVA_HOME%
echo 启动简记后端：http://localhost:8080
"%JAVA_HOME%\bin\java.exe" -jar "%JAR%"

pause
