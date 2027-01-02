# Presses what a person presses who lets a page change a folder, in the windows of the browser with this process number, and says what stood there.
param([int]$Of, [string]$Button = '^(Edit files|Save changes|Allow|Allow this time)$')
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$ui = [System.Windows.Automation.AutomationElement]
$all = [System.Windows.Automation.Condition]::TrueCondition
foreach ($try in 1..12) {
  foreach ($window in $ui::RootElement.FindAll('Children', $all)) {
    $process = Get-Process -Id $window.Current.ProcessId -ErrorAction SilentlyContinue
    if ($process.ProcessName -notmatch '^(chrome|msedge)$') { continue }
    $parts = $window.FindAll('Descendants', $all)
    foreach ($part in $parts) {
      try {
        if ($part.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and $part.Current.Name -match $Button) {
          $words = @($parts | ForEach-Object { try { if ($_.Current.ControlType.ProgrammaticName -eq 'ControlType.Text') { $_.Current.Name } } catch {} } | Where-Object { $_ } | Select-Object -Unique | Select-Object -Last 8) -join ' | '
          $name = $part.Current.Name
          $part.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
          "pressed '$name'. It said: $words"
          exit 0
        }
      } catch {}
    }
  }
  Start-Sleep -Milliseconds 500
}
'nothing to press'
exit 1
