# A picture of the whole screen.
param([string]$To)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
New-Item -ItemType Directory -Force (Split-Path $To) | Out-Null
$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$picture = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
[System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $picture.Size)
$picture.Save((Join-Path (Get-Location) $To), [System.Drawing.Imaging.ImageFormat]::Png)
