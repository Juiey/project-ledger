@echo off
setlocal
chcp 65001 >nul
title iPhone - Expo Go
cd /d "%~dp0" || exit /b 1

if not exist "node_modules\.bin\expo.cmd" (
    call npm.cmd ci || goto failed
)

call node_modules\.bin\expo.cmd whoami
if errorlevel 1 (
    echo 请在浏览器中登录 Expo。iPhone 上的 Expo Go 也要登录同一账号。
    call node_modules\.bin\expo.cmd login --browser || goto failed
)

echo 请让 iPhone 和电脑连接同一路由器，用系统相机扫描下方二维码。
echo 预览时请保持这个窗口开启，按 Ctrl+C 可停止服务。
call npm.cmd start || goto failed
exit /b 0

:failed
echo 启动失败，请查看上面的提示。
pause
exit /b 1
