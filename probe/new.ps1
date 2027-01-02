# A program that did not exist a second ago, unsigned, alone and in a zip: new.ps1 -To <folder>
param([string]$To)
$to = (Resolve-Path $To).Path
$code = 'public class Game { public static void Main() { System.Console.WriteLine("' + [guid]::NewGuid() + '"); System.Console.ReadLine(); } }'
Add-Type -TypeDefinition $code -OutputAssembly "$to\made-today.exe" -OutputType ConsoleApplication
Compress-Archive -Path "$to\made-today.exe" -DestinationPath "$to\made-today.zip"
"made $((Get-Item "$to\made-today.exe").Length) bytes"
