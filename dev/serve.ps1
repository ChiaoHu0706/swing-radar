# Local static server for previewing the page: serves this project folder on http://localhost:18473/
$root = Split-Path $PSScriptRoot -Parent
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.json' = 'application/json; charset=utf-8' }
$l = New-Object Net.HttpListener; $l.Prefixes.Add('http://localhost:18473/'); $l.Start(); 'listening on http://localhost:18473/'
while ($l.IsListening) {
  $c = $l.GetContext(); $p = [IO.Path]::GetFullPath((Join-Path $root ([Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/'))))
  try {
    if ($p.StartsWith($root) -and (Test-Path $p -PathType Leaf)) { $b = [IO.File]::ReadAllBytes($p); $c.Response.ContentType = $types[[IO.Path]::GetExtension($p)]; $c.Response.Headers['Cache-Control'] = 'no-store'; $c.Response.OutputStream.Write($b, 0, $b.Length) } else { $c.Response.StatusCode = 404 }
  } catch {} finally { $c.Response.Close() }
}
