$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$targetPath = Join-Path $projectRoot 'scripts\start-app.bat'
$iconPath = Join-Path $projectRoot 'assets\math-viz-studio.ico'

if (-not (Test-Path -LiteralPath $targetPath)) {
  throw "未找到启动脚本: $targetPath"
}

if (-not (Test-Path -LiteralPath $iconPath)) {
  throw "未找到图标文件: $iconPath，请先运行 node scripts/generate-icon.mjs"
}

$desktopDir = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopDir '数学可视化实验室.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $targetPath
$shortcut.WorkingDirectory = $projectRoot
$shortcut.IconLocation = "$iconPath,0"
$shortcut.WindowStyle = 7
$shortcut.Description = 'Math Viz Studio 全学段数学交互可视化平台'
$shortcut.Save()

Write-Host "已创建桌面快捷方式: $shortcutPath"
Write-Host "  TargetPath       : $($shortcut.TargetPath)"
Write-Host "  WorkingDirectory : $($shortcut.WorkingDirectory)"
Write-Host "  IconLocation     : $($shortcut.IconLocation)"
Write-Host "  WindowStyle      : $($shortcut.WindowStyle)"
Write-Host "  Description      : $($shortcut.Description)"
