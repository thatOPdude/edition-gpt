$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
New-Item -ItemType Directory -Force Temp | Out-Null
$env:TEMP=$env:TMP=(Resolve-Path Temp).Path
Add-Type -AssemblyName System.Drawing
$svg=[xml](Get-Content Source\Edition-GPT.svg -Raw)
$ico=[IO.BinaryWriter]::new([IO.File]::Create("$PWD\Source\Edition.ico"))
$sizes=16,24,32,48,64,128,256
$ico.Write([uint16]0);$ico.Write([uint16]1);$ico.Write([uint16]$sizes.Count)
$offset=6+16*$sizes.Count
$images=@()
foreach($n in $sizes){
 $b=[Drawing.Bitmap]::new($n,$n)
 $g=[Drawing.Graphics]::FromImage($b)
 $g.SmoothingMode='AntiAlias'
 $brush=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($svg.svg.g.fill))
 foreach($p in $svg.svg.g.path){
  $points=foreach($m in [regex]::Matches($p.d,'([MHV])(\d+)(?: (\d+))?')){
   if($m.Groups[1].Value -eq 'V'){$y=[int]$m.Groups[2].Value}
   else{$x=[int]$m.Groups[2].Value;if($m.Groups[1].Value -eq 'M'){$y=[int]$m.Groups[3].Value}}
   [Drawing.PointF]::new(($x-1054)*$n/432,($y-539)*$n/432)
  }
  $g.FillPolygon($brush,[Drawing.PointF[]]$points)
 }
 $stream=[IO.MemoryStream]::new()
 $b.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
 $images+=,($stream.ToArray())
 $ico.Write([byte]($n%256));$ico.Write([byte]($n%256));$ico.Write([uint16]0);$ico.Write([uint16]1);$ico.Write([uint16]32);$ico.Write([int]$stream.Length);$ico.Write([int]$offset)
 $offset+=$stream.Length
 $stream.Dispose();$brush.Dispose();$g.Dispose();$b.Dispose()
}
foreach($img in $images){$ico.Write([byte[]]$img)}
$ico.Dispose()
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe '/out:Edition GPT.exe' /win32icon:Source\Edition.ico /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /platform:x64 Source\App.cs Source\Studio.cs
if($LASTEXITCODE){throw "Compilation failed"}
