# Local static server for previewing the page: serves this project folder on http://localhost:18473/
#   /dev/preview.html   the page as Claude shows it
#   /app/               the Firebase version with a stand-in for Google (dev/google-backend.js lists the &fail= choices)
param([int]$Port = 18473)
$root = Split-Path $PSScriptRoot -Parent
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.svg' = 'image/svg+xml' }
$rules = ([IO.File]::ReadAllText((Join-Path $root 'firebase.json')) | ConvertFrom-Json).hosting.headers
$l = New-Object Net.HttpListener; $l.Prefixes.Add("http://localhost:$Port/"); $l.Start(); "listening on http://localhost:$Port/"
while ($l.IsListening) {
  $c = $l.GetContext(); $path = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
  # /app/ is what google/assemble.sh would put into dist/, with the headers of firebase.json
  $app = $path -match '^app/([^/]*)$'
  if ($app) {
    $f = $Matches[1]; $path = if (-not $f) { 'google/web/index.html' } elseif ($f -eq 'backend.js') { 'dev/google-backend.js' } elseif ($f -eq 'page.html') { 'site/index.html' } elseif (Test-Path (Join-Path $root "google/web/$f")) { "google/web/$f" } else { "site/$f" }
  }
  $p = [IO.Path]::GetFullPath((Join-Path $root $path))
  try {
    if ($p.StartsWith($root + '\') -and (Test-Path $p -PathType Leaf)) { $b = [IO.File]::ReadAllBytes($p); $c.Response.ContentType = $types[[IO.Path]::GetExtension($p)]; if ($app) { foreach ($h in $rules[0].headers) { $c.Response.Headers[$h.key] = $h.value } }; $c.Response.Headers['Cache-Control'] = 'no-store'; $c.Response.OutputStream.Write($b, 0, $b.Length) } else { $c.Response.StatusCode = 404 }
  } catch {} finally { $c.Response.Close() }
}
