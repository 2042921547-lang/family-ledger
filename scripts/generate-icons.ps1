Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$icons = Join-Path $root "icons"
New-Item -ItemType Directory -Path $icons -Force | Out-Null

function New-LedgerIcon {
  param(
    [int]$Size,
    [string]$Path,
    [bool]$Maskable = $false
  )

  $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#17483c"))

  $margin = if ($Maskable) { [int]($Size * 0.18) } else { [int]($Size * 0.08) }
  $innerSize = $Size - ($margin * 2)
  $brush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.ColorTranslator]::FromHtml("#f4f8f5")
  )
  $graphics.FillRectangle($brush, $margin, $margin, $innerSize, $innerSize)
  $brush.Dispose()

  $fontSize = if ($Maskable) { [int]($Size * 0.42) } else { [int]($Size * 0.52) }
  $font = New-Object System.Drawing.Font(
    "Microsoft YaHei",
    $fontSize,
    [System.Drawing.FontStyle]::Bold,
    [System.Drawing.GraphicsUnit]::Pixel
  )
  $textBrush = New-Object System.Drawing.SolidBrush(
    [System.Drawing.ColorTranslator]::FromHtml("#17483c")
  )
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $bounds = New-Object System.Drawing.RectangleF(0, 0, $Size, $Size)
  $graphics.DrawString("账", $font, $textBrush, $bounds, $format)

  $format.Dispose()
  $textBrush.Dispose()
  $font.Dispose()
  $graphics.Dispose()
  $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
}

New-LedgerIcon -Size 192 -Path (Join-Path $icons "icon-192.png")
New-LedgerIcon -Size 512 -Path (Join-Path $icons "icon-512.png")
New-LedgerIcon -Size 512 -Path (Join-Path $icons "icon-maskable-512.png") -Maskable $true
New-LedgerIcon -Size 180 -Path (Join-Path $icons "apple-touch-icon.png")
