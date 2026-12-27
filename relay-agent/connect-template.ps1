# HAKAFAST connector: reads the Orbits feed (never writes to it) and sends it to HAKAFAST.
# Windows 10/11 work as is. Windows 7 needs TLS 1.2: .NET 4.5+ and WMF 5.1.
try { [Net.ServicePointManager]::SecurityProtocol = 3072 } catch { Write-Host "This Windows is too old for a secure connection. Install .NET 4.8 and WMF 5.1, or use another computer." }
$ports = 50000, 60000
$log = Join-Path ([Environment]::GetFolderPath('Desktop')) ('hakafast-' + (Get-Date -Format 'yyyyMMdd-HHmm') + '.log')

function Find-Orbits {
  $targets = @('127.0.0.1')
  foreach ($a in [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName())) {
    if ($a.AddressFamily -eq 'InterNetwork' -and "$a" -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)') {
      $base = "$a" -replace '\.\d+$', ''
      $targets += 1..254 | ForEach-Object { "$base.$_" }
    }
  }
  $tries = foreach ($h in $targets) { foreach ($p in $ports) {
    $c = New-Object Net.Sockets.TcpClient
    New-Object PSObject -Property @{ Client = $c; Async = $c.BeginConnect($h, $p, $null, $null); Ip = $h; Port = $p }
  } }
  Start-Sleep -Milliseconds 1500
  $open = @($tries | Where-Object { $_.Async.IsCompleted -and $_.Client.Connected })
  $tries | ForEach-Object { $_.Client.Close() }
  if ($open.Count) { return $open[0] }
  return $null
}

# Orbits may send Hebrew as UTF-8 or as Windows-1255: read raw bytes and decide line by line
$raw = [Text.Encoding]::GetEncoding(28591)
$utf8 = New-Object Text.UTF8Encoding($false, $true)
function Read-Text($s) {
  $bytes = $raw.GetBytes($s)
  try { $utf8.GetString($bytes) } catch { [Text.Encoding]::GetEncoding(1255).GetString($bytes) }
}

function Send-Queue {
  while ($queue.Count) {
    $n = [Math]::Min($queue.Count, 500)
    try { Send-Lines ($queue.GetRange(0, $n)) }
    catch { Write-Host "`nNo internet, will retry: $($_.Exception.Message)"; break }
    $queue.RemoveRange(0, $n)
    $script:sent += $n
    Write-Host -NoNewline "`rSent $sent lines   "
  }
  if ($queue.Count -gt 20000) { $queue.RemoveRange(0, $queue.Count - 20000) }
}

function Send-Lines($lines) {
  $quoted = foreach ($l in $lines) { '"' + (($l -replace '\\', '\\') -replace '"', '\"' -replace '[\x00-\x1F]', ' ') + '"' }
  $body = '{"eventId":"' + $eventId + '","lines":[' + ($quoted -join ',') + ']}'
  $web = New-Object Net.WebClient
  $web.Headers.Add('Authorization', "Bearer $token")
  $web.Headers.Add('Content-Type', 'application/json; charset=utf-8')
  [void]$web.UploadData("$api/api/ingest/rmonitor", [Text.Encoding]::UTF8.GetBytes($body))
}

Write-Host "HAKAFAST -> $api"
Write-Host "Looking for Orbits..."
$found = Find-Orbits
if ($found) { $ip = $found.Ip; $port = $found.Port }
else {
  Write-Host "Orbits was not found automatically."
  Write-Host "1. In Orbits: Distribution > Scoreboard Settings > tick Enable Scoreboard Feed. Note the port."
  Write-Host "2. On the Orbits computer: open cmd, type ipconfig, note the IPv4 Address."
  Write-Host "3. Type both below. Still failing? Both computers must be on the same network."
  $ip = Read-Host "IP of the Orbits computer"
  $port = Read-Host "Port (Enter = 50000)"; if (-not $port) { $port = 50000 }
}

$queue = New-Object Collections.ArrayList
$sent = 0
while ($true) {
  try {
    $client = New-Object Net.Sockets.TcpClient($ip, [int]$port)
    $client.ReceiveTimeout = 30000
    $reader = New-Object IO.StreamReader($client.GetStream(), $raw)
    Write-Host "Connected to ${ip}:$port. Keep this window open."
    $last = Get-Date
    while ($null -ne ($line = $reader.ReadLine())) {
      if ($line.Trim()) {
        $line = Read-Text $line
        [void]$queue.Add($line)
        Add-Content -LiteralPath $log -Value ((Get-Date).ToUniversalTime().ToString('o') + "`t" + $line) -Encoding UTF8
      }
      if ($queue.Count -and ((Get-Date) - $last).TotalMilliseconds -ge 800) {
        $last = Get-Date
        Send-Queue
      }
    }
    $client.Close()
  } catch { Write-Host "`n$($_.Exception.Message)" }
  Send-Queue # the last lines before Orbits closed
  Write-Host "Disconnected, retrying..."
  Start-Sleep -Seconds 3
}
