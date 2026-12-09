param(
  [ValidateSet('Start', 'Stop')][string]$Action = 'Start',
  [switch]$NoWindow,
  [switch]$ShowLogs,
  [switch]$ShowPanel
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtimePath = Join-Path $projectRoot '.temp\local-desktop'
$statePath = Join-Path $runtimePath 'server.json'
$identityUrl = 'http://localhost:3000/__markdown_notes_local'
$appUrl = 'http://localhost:3000/'
$launchLock = $null
$script:startupPhase = '初始化'
$script:serviceOrigin = 'new'
$script:startupForm = $null
$script:browserWarning = $null
$script:browserInfo = $null
$script:startupBeganAt = [DateTime]::UtcNow

function Set-StartupStatus([string]$Phase, [string]$Detail) {
  $script:startupPhase = $Phase
  Write-Host "[$Phase] $Detail"
  if (!$ShowPanel -or $Action -ne 'Start') { return }
  if (!$script:startupForm) {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    [Windows.Forms.Application]::EnableVisualStyles()
    $script:startupForm = New-Object Windows.Forms.Form
    $script:startupForm.Text = '正在启动笔记'
    $script:startupForm.Size = New-Object Drawing.Size(580, 175)
    $script:startupForm.StartPosition = 'CenterScreen'
    $script:startupForm.ControlBox = $false
    $script:startupForm.Font = New-Object Drawing.Font('Microsoft YaHei UI', 10)
    $label = New-Object Windows.Forms.Label
    $label.Name = 'StartupStatus'
    $label.Dock = 'Fill'
    $label.Padding = New-Object Windows.Forms.Padding(18)
    $script:startupForm.Controls.Add($label)
    $script:startupForm.Show()
  }
  $script:startupForm.Controls['StartupStatus'].Text = "$Phase`r`n`r`n$Detail"
  $script:startupForm.Refresh()
  [Windows.Forms.Application]::DoEvents()
}

function Close-StartupStatus {
  if ($script:startupForm) { $script:startupForm.Dispose(); $script:startupForm = $null }
}

function Get-StartupFailureDetails([string]$Message) {
  $suggestion = '请根据下方原始错误处理后，重新双击启动笔记.bat。'
  if ($Message -match '端口') { $suggestion = '3000 端口已有其他服务。请到原启动终端正常停止该服务；启动器不会强制关闭其他程序。' }
  elseif ($Message -match 'Node.js') { $suggestion = '请安装项目可用的 Node.js，然后重新打开终端或重新登录 Windows 再试。' }
  elseif ($Message -match '依赖') { $suggestion = "请在 PowerShell 进入项目目录，运行 pnpm install --frozen-lockfile，完成后重新启动。" }
  elseif ($Message -match '另一个启动') { $suggestion = '请等待正在进行的启动或停止操作结束，再重试。' }
  elseif ($Message -match '60 秒|服务启动失败') { $suggestion = '服务未就绪。请检查下面的近期日志，确认依赖、配置和权限；不要删除笔记数据排错。' }
  $parts = @("失败阶段：$script:startupPhase", "原因：$Message", "处理建议：$suggestion", "项目目录：$projectRoot", "日志目录：$runtimePath")
  foreach ($name in @('server.err.log', 'server.out.log')) {
    $logPath = Join-Path $runtimePath $name
    if ((Test-Path -LiteralPath $logPath) -and (Get-Item -LiteralPath $logPath).LastWriteTimeUtc -ge $script:startupBeganAt -and (Get-Item -LiteralPath $logPath).Length -gt 0) {
      $parts += "--- 本次 $name 最近 20 行 ---"
      $parts += (Get-Content -LiteralPath $logPath -Tail 20 -Encoding UTF8) -join "`r`n"
    }
  }
  if (Test-Path -LiteralPath $statePath) { $parts += '注意：存在服务状态记录。浏览器或面板打开失败不代表后台服务一定停止；可用停止脚本核对后停止。' }
  return $parts -join "`r`n`r`n"
}

function Show-StartupFailure([string]$Detail) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $failureForm = New-Object Windows.Forms.Form
  $failureForm.Text = '笔记启动未完成 - 原因与处理建议'
  $failureForm.Size = New-Object Drawing.Size(780, 480)
  $failureForm.StartPosition = 'CenterScreen'
  $failureForm.Font = New-Object Drawing.Font('Microsoft YaHei UI', 10)
  $text = New-Object Windows.Forms.TextBox
  $text.Multiline = $true
  $text.ReadOnly = $true
  $text.ScrollBars = 'Both'
  $text.Dock = 'Fill'
  $text.Text = $Detail
  $failureForm.Controls.Add($text)
  $buttons = New-Object Windows.Forms.FlowLayoutPanel
  $buttons.Dock = 'Bottom'
  $buttons.Height = 52
  foreach ($caption in @('复制错误信息', '打开日志目录', '关闭')) {
    $button = New-Object Windows.Forms.Button
    $button.Text = $caption
    $button.Size = New-Object Drawing.Size(140, 36)
    $buttons.Controls.Add($button)
  }
  $failureForm.Controls.Add($buttons)
  $buttons.Controls[0].Add_Click({ try { [Windows.Forms.Clipboard]::SetText($text.Text) } catch { [Windows.Forms.MessageBox]::Show('复制失败，请直接选中错误文字复制。') | Out-Null } })
  $buttons.Controls[1].Add_Click({
    if (Test-Path -LiteralPath $runtimePath) { Start-Process -FilePath explorer.exe -ArgumentList ('"' + $runtimePath + '"') -WindowStyle Normal }
    else { [Windows.Forms.MessageBox]::Show('日志目录尚未创建，请检查项目目录权限。') | Out-Null }
  })
  $buttons.Controls[2].Add_Click({ $failureForm.Close() })
  try { $failureForm.ShowDialog() | Out-Null } finally { $failureForm.Dispose() }
}

function Open-ReadyApp {
  Set-StartupStatus '打开应用' '服务已就绪，正在准备浏览器和控制面板。'
  try { Open-App }
  catch { $script:browserWarning = $_.Exception.Message; Write-Host "服务已运行，但浏览器打开失败：$script:browserWarning" -ForegroundColor Yellow }
  Close-StartupStatus
}

function Read-Identity {
  foreach ($probeUrl in @('http://127.0.0.1:3000/__markdown_notes_local', $identityUrl)) {
  try {
    $request = [Net.HttpWebRequest]::Create($probeUrl)
    $request.Proxy = $null
    $request.Timeout = 1500
    $response = $request.GetResponse()
    try {
      $reader = New-Object IO.StreamReader($response.GetResponseStream())
      try { return ($reader.ReadToEnd() | ConvertFrom-Json) } finally { $reader.Dispose() }
    } finally { $response.Dispose() }
  } catch { $response = $null }
  }
  return $null
}

function Find-BrowserExecutable([string]$Executable, [string]$RelativePath) {
  $candidates = @()
  foreach ($registryRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths')) {
    $registryPath = Join-Path $registryRoot $Executable
    if (Test-Path -LiteralPath $registryPath) {
      $value = (Get-Item -LiteralPath $registryPath).GetValue('')
      if ($value -is [string] -and $value.Trim()) { $candidates += $value.Trim().Trim('"') }
    }
  }
  foreach ($basePath in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
    if ($basePath) { $candidates += Join-Path $basePath $RelativePath }
  }
  $command = Get-Command -Name $Executable -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { $candidates += $command.Source }
  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
  }
  return $null
}

function Resolve-AppBrowser {
  $browserPath = Find-BrowserExecutable 'chrome.exe' 'Google\Chrome\Application\chrome.exe'
  if ($browserPath) { return @{ Name = 'Google Chrome'; Path = $browserPath; Reason = '优先使用 Chrome'; Status = '待打开' } }
  $browserPath = Find-BrowserExecutable 'msedge.exe' 'Microsoft\Edge\Application\msedge.exe'
  if ($browserPath) { return @{ Name = 'Microsoft Edge'; Path = $browserPath; Reason = '未找到 Chrome，已回退到 Edge'; Status = '待打开' } }
  return @{ Name = '系统默认浏览器'; Path = ''; Reason = '未找到 Chrome 和 Edge，由 Windows 选择默认浏览器'; Status = '待打开' }
}

function Get-BrowserDescription {
  if (!$script:browserInfo) { return '浏览器：尚未打开；点击「打开应用」后显示本次选择的浏览器。' }
  $info = $script:browserInfo
  $pathLine = if ($info.Path) { "程序路径：$($info.Path)" } else { '程序路径：由 Windows 默认浏览器关联决定' }
  return "浏览器：$($info.Name) | $($info.Status) | $($info.Reason)`r`n$pathLine"
}

function Open-App {
  param([switch]$Force)
  if ($NoWindow -and !$Force) { return }
  $script:browserInfo = Resolve-AppBrowser
  try {
    if ($script:browserInfo.Path) {
      Start-Process -FilePath $script:browserInfo.Path -ArgumentList "--app=$appUrl" -WindowStyle Normal
    } else {
      Start-Process $appUrl
    }
    $script:browserInfo.Status = '已请求打开'
    $script:browserWarning = $null
    Write-Host (Get-BrowserDescription)
  } catch {
    $script:browserInfo.Status = '打开失败'
    $script:browserWarning = $_.Exception.Message
    throw
  }
}

function Stop-OwnedService($currentIdentity) {
  if (!(Test-Path -LiteralPath $statePath)) {
    Write-Host '没有脚本启动的服务需要停止。手动运行的 pnpm dev 请在原终端按 Ctrl+C。'
    return $false
  }
  $saved = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  if (!$currentIdentity -or $currentIdentity.root -ne $projectRoot -or !$currentIdentity.token -or $currentIdentity.token -ne $saved.token -or $currentIdentity.pid -ne $saved.pid) {
    Write-Host '未找到身份匹配的本地服务，未结束任何程序。'
    return $false
  }
  $ownedProcess = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
  if (!$ownedProcess -or $ownedProcess.ProcessName -ne 'node' -or $ownedProcess.StartTime.ToUniversalTime().Ticks.ToString() -ne $saved.startTicks) {
    throw '进程信息已经变化，为避免误关其他程序，停止操作已取消。'
  }
  Stop-Process -Id $ownedProcess.Id
  Remove-Item -LiteralPath $statePath
  Write-Host '本地笔记服务已停止。应用窗口可自行关闭，笔记数据仍保存在浏览器中。'
  return $true
}

function Show-LogMenu {
  Write-Host "`n[S] 停止服务  [R] 重新打开应用  [L] 打开日志目录  [E] 查看最近错误  [Q] 退出日志查看  [H] 显示菜单" -ForegroundColor Cyan
  Write-Host '直接按字母，无需回车。S 会停止服务，请先确认笔记已保存；Q 或关闭窗口会保留后台服务。'
}

function Read-LogMenuKey {
  try {
    if (![Console]::IsInputRedirected -and [Console]::KeyAvailable) { return [Console]::ReadKey($true).KeyChar }
  } catch { return $null }
  return $null
}

function Invoke-LogMenuAction([string]$Key, $serviceIdentity) {
  switch ($Key.ToUpperInvariant()) {
    'S' {
      $menuLock = $null
      try {
        $menuLock = [IO.File]::Open((Join-Path $runtimePath 'launcher.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        $currentIdentity = Read-Identity
        if (!$currentIdentity -or $currentIdentity.pid -ne $serviceIdentity.pid -or $currentIdentity.token -ne $serviceIdentity.token) {
          Write-Host '此日志窗口对应的服务已变化，未停止其他服务。' -ForegroundColor Yellow
          return $false
        }
        return (Stop-OwnedService $currentIdentity)
      } catch { Write-Host $_.Exception.Message -ForegroundColor Red }
      finally { if ($menuLock) { $menuLock.Dispose() } }
    }
    'R' { Open-App -Force; Write-Host '已请求重新打开应用窗口。' }
    'L' { Start-Process -FilePath explorer.exe -ArgumentList ('"' + $runtimePath + '"') -WindowStyle Normal }
    'E' {
      Write-Host "`n--- 最近错误日志（最多 30 行）---" -ForegroundColor Yellow
      $errorLog = Join-Path $runtimePath 'server.err.log'
      if ((Test-Path -LiteralPath $errorLog) -and (Get-Item -LiteralPath $errorLog).Length -gt 0) { Get-Content -LiteralPath $errorLog -Tail 30 -Encoding UTF8 | ForEach-Object { Write-Host $_ -ForegroundColor Red } }
      else { Write-Host '暂无错误日志。' }
    }
    'Q' { Write-Host '已退出日志查看，后台服务继续运行。'; return $true }
    'H' { Show-LogMenu }
  }
  return $false
}

function Show-ControlPanel($serviceIdentity) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [Windows.Forms.Application]::EnableVisualStyles()
  $form = New-Object Windows.Forms.Form
  $form.Name = 'NotesControlPanel'
  $form.Text = 'Markdown Notes - 笔记控制面板'
  $form.Size = New-Object Drawing.Size(940, 620)
  $form.MinimumSize = New-Object Drawing.Size(720, 440)
  $form.StartPosition = 'CenterScreen'
  $form.Font = New-Object Drawing.Font('Microsoft YaHei UI', 10)
  $form.BackColor = [Drawing.Color]::FromArgb(246, 248, 251)
  $layout = New-Object Windows.Forms.TableLayoutPanel
  $layout.Dock = 'Fill'
  $layout.Padding = New-Object Windows.Forms.Padding(16)
  $layout.ColumnCount = 1
  $layout.RowCount = 6
  foreach ($height in @(38, 50, 52)) { $layout.RowStyles.Add((New-Object Windows.Forms.RowStyle([Windows.Forms.SizeType]::Absolute, $height))) | Out-Null }
  $layout.RowStyles.Add((New-Object Windows.Forms.RowStyle([Windows.Forms.SizeType]::Percent, 100))) | Out-Null
  foreach ($height in @(32, 42)) { $layout.RowStyles.Add((New-Object Windows.Forms.RowStyle([Windows.Forms.SizeType]::Absolute, $height))) | Out-Null }
  $form.Controls.Add($layout)
  $status = New-Object Windows.Forms.Label
  $status.Name = 'ServiceStatus'
  $status.Dock = 'Fill'
  $status.TextAlign = 'MiddleLeft'
  $originText = if ($script:serviceOrigin -eq 'reused') { '复用已有服务' } else { '本次启动' }
  $status.Text = "运行中（$originText） | PID $($serviceIdentity.pid) | $appUrl"
  $status.ForeColor = [Drawing.Color]::FromArgb(28, 100, 65)
  $layout.Controls.Add($status, 0, 0)
  $browserStatus = New-Object Windows.Forms.Label
  $browserStatus.Name = 'BrowserStatus'
  $browserStatus.Dock = 'Fill'
  $browserStatus.TextAlign = 'MiddleLeft'
  $browserStatus.AutoEllipsis = $true
  $browserStatus.Font = New-Object Drawing.Font('Microsoft YaHei UI', 9)
  $browserStatus.ForeColor = [Drawing.Color]::FromArgb(75, 89, 110)
  $browserStatus.Text = Get-BrowserDescription
  $layout.Controls.Add($browserStatus, 0, 1)
  $browserTooltip = New-Object Windows.Forms.ToolTip
  $buttons = New-Object Windows.Forms.FlowLayoutPanel
  $buttons.Dock = 'Fill'
  $buttons.WrapContents = $false
  $buttons.AutoScroll = $true
  $layout.Controls.Add($buttons, 0, 2)
  $controls = @{}
  foreach ($entry in @(@('OpenApp', '打开应用'), @('StopService', '停止服务'), @('LogFolder', '日志目录'), @('RecentErrors', '查看错误'), @('ClearView', '清空显示'), @('ClosePanel', '关闭面板'))) {
    $button = New-Object Windows.Forms.Button
    $button.Name = $entry[0]
    $button.Text = $entry[1]
    $button.Size = New-Object Drawing.Size(100, 36)
    $button.FlatStyle = 'Flat'
    $button.FlatAppearance.BorderColor = [Drawing.Color]::FromArgb(212, 218, 228)
    $button.BackColor = [Drawing.Color]::White
    $button.Margin = New-Object Windows.Forms.Padding(0, 4, 8, 0)
    $buttons.Controls.Add($button)
    $controls[$entry[0]] = $button
  }
  $controls['OpenApp'].BackColor = [Drawing.Color]::FromArgb(40, 104, 215)
  $controls['OpenApp'].ForeColor = [Drawing.Color]::White
  $logBox = New-Object Windows.Forms.RichTextBox
  $logBox.Name = 'RuntimeLogs'
  $logBox.Dock = 'Fill'
  $logBox.ReadOnly = $true
  $logBox.WordWrap = $false
  $logBox.DetectUrls = $false
  $logBox.Font = New-Object Drawing.Font('Consolas', 10)
  $logBox.BackColor = [Drawing.Color]::FromArgb(24, 29, 39)
  $logBox.ForeColor = [Drawing.Color]::FromArgb(225, 232, 243)
  $layout.Controls.Add($logBox, 0, 3)
  $autoScroll = New-Object Windows.Forms.CheckBox
  $autoScroll.Text = '自动滚动日志'
  $autoScroll.Checked = $true
  $autoScroll.Dock = 'Fill'
  $layout.Controls.Add($autoScroll, 0, 4)
  $hint = New-Object Windows.Forms.Label
  $hint.Dock = 'Fill'
  $hint.Text = "关闭面板会保留服务；停止前确认笔记已保存，清空显示不会删除日志。`r`nChrome、Edge 及不同浏览器配置文件的数据独立，必要时通过备份迁移。"
  $hint.ForeColor = [Drawing.Color]::FromArgb(90, 102, 120)
  $layout.Controls.Add($hint, 0, 5)
  $context = @{ Readers = @(); Owned = $false; Process = $null; StopRequested = $false; ExitObservedAt = $null }
  $timer = New-Object Windows.Forms.Timer
  $timer.Interval = 500
  $appendLog = {
    param([string]$text, [bool]$isError = $false)
    if (!$text) { return }
    if ($logBox.TextLength -gt 500000) { $logBox.Clear(); $logBox.AppendText("[较早日志已从显示区清除，完整内容保留在日志文件中]`r`n") }
    $selectionStart = $logBox.SelectionStart
    $selectionLength = $logBox.SelectionLength
    $logBox.Select($logBox.TextLength, 0)
    $logBox.SelectionColor = if ($isError) { [Drawing.Color]::FromArgb(255, 150, 150) } else { $logBox.ForeColor }
    $logBox.AppendText($text)
    if ($autoScroll.Checked) { $logBox.Select($logBox.TextLength, 0); $logBox.ScrollToCaret() }
    else { $logBox.Select([Math]::Min($selectionStart, $logBox.TextLength), [Math]::Min($selectionLength, [Math]::Max(0, $logBox.TextLength - $selectionStart))) }
  }
  $showFailure = {
    param([string]$message)
    & $appendLog ("`r`n[操作提示] $message`r`n") $true
    [Windows.Forms.MessageBox]::Show($form, $message, '笔记控制面板', [Windows.Forms.MessageBoxButtons]::OK, [Windows.Forms.MessageBoxIcon]::Warning) | Out-Null
  }
  try {
    $context.Process = Get-Process -Id $serviceIdentity.pid -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $statePath) {
      $saved = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
      $context.Owned = $serviceIdentity.token -and $saved.token -eq $serviceIdentity.token -and $saved.pid -eq $serviceIdentity.pid -and $context.Process -and $context.Process.ProcessName -eq 'node' -and $context.Process.StartTime.ToUniversalTime().Ticks.ToString() -eq $saved.startTicks
    }
    $controls['StopService'].Enabled = [bool]$context.Owned
    if ($context.Owned) {
      foreach ($name in @('server.out.log', 'server.err.log')) {
        $stream = [IO.File]::Open((Join-Path $runtimePath $name), [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
        $context.Readers += [IO.StreamReader]::new($stream, [Text.Encoding]::UTF8, $true)
      }
    } else {
      $status.Text = '复用外部终端服务：日志与停止操作由原终端管理。'
      & $appendLog "此服务不是当前启动器管理的进程，不显示旧日志，也不提供停止按钮。`r`n"
      $controls['RecentErrors'].Enabled = $false
    }
    if ($script:browserWarning) { & $appendLog ("服务已运行，但浏览器打开失败：$script:browserWarning`r`n请点击「打开应用」重试。`r`n") $true }
    $controls['OpenApp'].Add_Click({
      try { Open-App -Force; & $appendLog ((Get-BrowserDescription) + "`r`n") }
      catch { & $showFailure $_.Exception.Message }
      finally { $browserStatus.Text = Get-BrowserDescription; $browserTooltip.SetToolTip($browserStatus, $browserStatus.Text) }
    })
    $controls['LogFolder'].Add_Click({ try { Start-Process -FilePath explorer.exe -ArgumentList ('"' + $runtimePath + '"') -WindowStyle Normal } catch { & $showFailure $_.Exception.Message } })
    $controls['RecentErrors'].Add_Click({
      try {
        $errorPath = Join-Path $runtimePath 'server.err.log'
        $text = if ((Test-Path -LiteralPath $errorPath) -and (Get-Item -LiteralPath $errorPath).Length -gt 0) { (Get-Content -LiteralPath $errorPath -Tail 30 -Encoding UTF8) -join "`r`n" } else { '暂无错误日志。' }
        & $appendLog ("`r`n--- 最近错误日志 ---`r`n$text`r`n") $true
      } catch { & $showFailure $_.Exception.Message }
    })
    $controls['ClearView'].Add_Click({ $logBox.Clear() })
    $controls['ClosePanel'].Add_Click({ $form.Close() })
    $controls['StopService'].Add_Click({
      $controls['StopService'].Enabled = $false
      $controls['OpenApp'].Enabled = $false
      $context.StopRequested = $true
      $status.Text = '停止中：正在核对服务身份并结束进程…'
      $status.Refresh()
      try {
        if (Invoke-LogMenuAction 'S' $serviceIdentity) {
          $status.Text = '服务已停止，可以关闭面板。'
          $status.ForeColor = [Drawing.Color]::FromArgb(110, 115, 125)
          $controls['OpenApp'].Enabled = $false
          & $appendLog "`r`n本地笔记服务已停止。`r`n"
        } else {
          $context.StopRequested = $false
          $status.Text = '停止未成功：原服务仍可能运行，请查看错误提示。'
          & $showFailure '未能停止此面板对应的服务，进程可能已变化；未结束其他程序。'
        }
      } catch { $context.StopRequested = $false; $status.Text = '停止未成功，请查看错误提示。'; & $showFailure $_.Exception.Message }
      finally {
        if ($context.Process) { $context.Process.Refresh() }
        if ($context.Process -and !$context.Process.HasExited) { $controls['StopService'].Enabled = [bool]$context.Owned; $controls['OpenApp'].Enabled = $true }
      }
    })
    $timer.Add_Tick({
      try {
        $browserStatus.Text = Get-BrowserDescription
        $browserTooltip.SetToolTip($browserStatus, $browserStatus.Text)
        for ($index = 0; $index -lt $context.Readers.Count; $index++) { & $appendLog ($context.Readers[$index].ReadToEnd()) ($index -eq 1) }
        if ($context.Process) { $context.Process.Refresh() }
        if (!$context.Process -or $context.Process.HasExited) {
          $controls['StopService'].Enabled = $false
          $controls['OpenApp'].Enabled = $false
          if (!$context.ExitObservedAt) { $context.ExitObservedAt = [DateTime]::UtcNow; $status.Text = '服务进程已退出，正在确认状态…'; return }
          if (([DateTime]::UtcNow - $context.ExitObservedAt).TotalSeconds -lt 1) { return }
          if ($context.StopRequested -or !(Test-Path -LiteralPath $statePath)) {
            $status.Text = '已停止：本地笔记服务已结束，可以关闭面板。'
            $status.ForeColor = [Drawing.Color]::FromArgb(110, 115, 125)
          } elseif ($context.Owned) {
            $status.Text = '异常退出：服务未通过停止操作结束，请查看错误日志后重新启动。'
            $status.ForeColor = [Drawing.Color]::FromArgb(190, 45, 45)
            & $appendLog "`r`n[异常退出] 后台进程已退出，日志已保留。请点击「查看错误」，修复后重新运行启动脚本。`r`n" $true
          } else { $status.Text = '外部服务已退出，请在原终端检查。' }
          $timer.Stop()
        }
      } catch {
        $timer.Stop()
        $status.Text = '日志读取暂停，请查看日志文件或重新打开面板。'
        & $appendLog ("`r`n" + $_.Exception.Message + "`r`n") $true
      }
    })
    $form.Add_Shown({ $timer.Start() })
    $form.Add_FormClosing({ $timer.Stop() })
    $form.ShowDialog() | Out-Null
  } finally {
    $timer.Dispose()
    $browserTooltip.Dispose()
    foreach ($reader in $context.Readers) { $reader.Dispose() }
    $form.Dispose()
  }
}

function Show-RunLogs($serviceIdentity) {
  if (!$ShowLogs -and !$ShowPanel) { return }
  if ($script:launchLock) {
    $script:launchLock.Dispose()
    $script:launchLock = $null
  }
  if ($ShowPanel) { Show-ControlPanel $serviceIdentity; return }
  if (!(Test-Path -LiteralPath $statePath)) {
    Write-Host '当前服务由其他终端启动，请在原终端查看运行日志。'
    return
  }
  $saved = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  if (!$serviceIdentity.token -or $saved.token -ne $serviceIdentity.token -or $saved.pid -ne $serviceIdentity.pid) {
    Write-Host '当前服务与日志记录不匹配，请在原启动终端查看日志。'
    return
  }
  $logProcess = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
  if (!$logProcess -or $logProcess.StartTime.ToUniversalTime().Ticks.ToString() -ne $saved.startTicks) {
    Write-Host '服务已经停止。'
    return
  }
  $readers = @()
  try {
    foreach ($logName in @('server.out.log', 'server.err.log')) {
      $stream = [IO.File]::Open((Join-Path $runtimePath $logName), [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
      $readers += New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8, $true)
    }
    Write-Host '正在显示运行日志。按 S 或双击“停止笔记服务.bat”可停止服务；关闭此窗口或按 Ctrl+C 仅结束日志查看。' -ForegroundColor Cyan
    Show-LogMenu
    $viewerQuit = $false
    do {
      for ($index = 0; $index -lt $readers.Count; $index++) {
        $chunk = $readers[$index].ReadToEnd()
        if ($chunk) {
          if ($index -eq 1) { Write-Host -NoNewline $chunk -ForegroundColor Red }
          else { Write-Host -NoNewline $chunk }
        }
      }
      $logProcess.Refresh()
      if ($logProcess.HasExited) { break }
      $key = Read-LogMenuKey
      if ($key) {
        $viewerQuit = Invoke-LogMenuAction ([string]$key) $serviceIdentity
        if ($viewerQuit) { break }
      }
      Start-Sleep -Milliseconds 400
    } while ($true)
    foreach ($reader in $readers) {
      $remaining = $reader.ReadToEnd()
      if ($remaining) { Write-Host -NoNewline $remaining }
    }
    if (!$viewerQuit) { Write-Host '本地服务已退出，日志查看结束。' }
  } finally {
    foreach ($reader in $readers) { $reader.Dispose() }
  }
}

try {
  if ($Action -eq 'Start') { Set-StartupStatus '检查启动条件' '正在检查运行目录和已有服务。' }
  New-Item -ItemType Directory -Force -Path $runtimePath | Out-Null
  try {
    $launchLock = [IO.File]::Open((Join-Path $runtimePath 'launcher.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
  } catch { throw '另一个启动或停止操作正在进行，请稍后再试。' }
  $identity = Read-Identity

  if ($Action -eq 'Stop') {
    $null = Stop-OwnedService $identity
    exit 0
  }

  if ($identity -and $identity.root -eq $projectRoot) {
    $script:serviceOrigin = 'reused'
    Write-Host '本项目服务已经运行，直接打开应用窗口。'
    Open-ReadyApp
    Show-RunLogs $identity
    exit 0
  }

  $occupied = $false
  Set-StartupStatus '检查端口' '正在检查 3000 端口，不会强制结束其他项目。'
  foreach ($probeHost in @('localhost', '127.0.0.1')) {
    $portProbe = New-Object Net.Sockets.TcpClient
    try {
      $connection = $portProbe.ConnectAsync($probeHost, 3000)
      if ($connection.Wait(1000) -and $portProbe.Connected) { $occupied = $true }
    } catch { $connection = $null } finally { $portProbe.Dispose() }
  }
  if ($occupied) { throw '端口 3000 已被其他服务占用，请先关闭原服务再启动；脚本不会强制结束其他程序。' }

  Set-StartupStatus '检查运行环境' '正在检查 Node.js 和项目依赖。'
  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
  if (!$nodeCommand) { throw '未找到 Node.js，请先安装项目需要的 Node.js 环境。' }
  $vitePath = Join-Path $projectRoot 'node_modules\vite\bin\vite.js'
  if (!(Test-Path -LiteralPath $vitePath)) { throw '缺少项目依赖，请先在项目目录运行 pnpm install --frozen-lockfile。' }
  $token = [Guid]::NewGuid().ToString('N')
  Set-StartupStatus '启动本地服务' '正在准备 Node.js 和 Vite，首次启动可能稍慢。'
  $previousToken = $env:MD_NOTES_DESKTOP_TOKEN
  try {
    $env:MD_NOTES_DESKTOP_TOKEN = $token
    $serverProcess = Start-Process -FilePath $nodeCommand.Source -ArgumentList @(('"' + $vitePath + '"'), '--host', '127.0.0.1', '--port', '3000', '--strictPort') -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $runtimePath 'server.out.log') -RedirectStandardError (Join-Path $runtimePath 'server.err.log') -PassThru
  } finally { $env:MD_NOTES_DESKTOP_TOKEN = $previousToken }

  $deadline = [DateTime]::UtcNow.AddSeconds(60)
  Set-StartupStatus '等待服务就绪' '最长等待 60 秒，正在确认服务身份和本地地址。'
  do {
    Start-Sleep -Milliseconds 400
    if ($script:startupForm -and !$script:startupForm.IsDisposed) { [Windows.Forms.Application]::DoEvents() }
    $serverProcess.Refresh()
    if ($serverProcess.HasExited) { throw "服务启动失败，请查看 $runtimePath 中的日志。" }
    $identity = Read-Identity
    if ($identity -and $identity.root -eq $projectRoot -and $identity.token -eq $token -and $identity.pid -eq $serverProcess.Id) { break }
  } while ([DateTime]::UtcNow -lt $deadline)

  if (!$identity -or $identity.token -ne $token -or $identity.pid -ne $serverProcess.Id) {
    if (!$serverProcess.HasExited) { $serverProcess.Kill() }
    throw "服务未能在 60 秒内就绪，请查看 $runtimePath 中的日志。"
  }
  @{ pid = $serverProcess.Id; token = $token; startTicks = $serverProcess.StartTime.ToUniversalTime().Ticks.ToString() } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8
  Write-Host "服务已启动：$appUrl"
  Open-ReadyApp
  Show-RunLogs $identity
} catch {
  Close-StartupStatus
  $failureDetail = Get-StartupFailureDetails $_.Exception.Message
  Write-Host $failureDetail -ForegroundColor Red
  if ($ShowPanel) {
    Show-StartupFailure $failureDetail
  }
  exit 1
} finally {
  Close-StartupStatus
  if ($launchLock) { $launchLock.Dispose() }
}
