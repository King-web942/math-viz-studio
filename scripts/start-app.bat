@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."

where node >nul 2>&1
if errorlevel 1 (
  echo 未检测到 Node.js 环境，请先安装 Node.js 后再启动 MathViz Studio。
  pause
  exit /b 1
)

node "scripts\launch.mjs" %*
if errorlevel 1 (
  echo.
  echo MathViz Studio 启动失败，请查看上方错误信息。
  pause
  exit /b 1
)
