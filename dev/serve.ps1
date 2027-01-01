# Local static server for previewing the page: serves this project folder on http://localhost:18473/
#   /dev/preview.html   the page as Claude shows it
#   /react/             the interface of the Firebase site (react/), compiled in the browser, with a stand-in for Google (dev/react-stub.js lists the ?fail= choices)
#   /app/               the interface the Firebase site had before 2.0.0, with a stand-in for Google (dev/google-backend.js lists the &fail= choices)
param([int]$Port = 18473)
$root = Split-Path $PSScriptRoot -Parent
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.svg' = 'image/svg+xml' }
$l = New-Object Net.HttpListener; $l.Prefixes.Add("http://localhost:$Port/"); $l.Start(); "listening on http://localhost:$Port/"
while ($l.IsListening) {
  $c = $l.GetContext(); $path = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
  if ($path -eq 'react/') { $path = 'dev/react.html' }
  if ($path -match '^app/([^/]*)$') {
    $f = $Matches[1]; $path = if (-not $f) { 'google/web/index.html' } elseif ($f -eq 'backend.js') { 'dev/google-backend.js' } elseif ($f -eq 'page.html') { 'site/index.html' } elseif (Test-Path (Join-Path $root "google/web/$f")) { "google/web/$f" } else { "site/$f" }
  }
  $p = [IO.Path]::GetFullPath((Join-Path $root $path))
  try {
    if ($p.StartsWith($root + '\') -and (Test-Path $p -PathType Leaf)) { $b = [IO.File]::ReadAllBytes($p); $c.Response.ContentType = $types[[IO.Path]::GetExtension($p)]; $c.Response.Headers['Cache-Control'] = 'no-store'; $c.Response.OutputStream.Write($b, 0, $b.Length) } else { $c.Response.StatusCode = 404 }
  } catch {} finally { $c.Response.Close() }
}
