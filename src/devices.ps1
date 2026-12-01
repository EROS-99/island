# Surveille les appareils (USB, écouteurs, Bluetooth…) et le réseau (Wi-Fi, Ethernet).
# Écrit une ligne JSON par événement.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Write-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 5))
  [Console]::Out.Flush()
}

# Classes d'appareils intéressantes, de la plus parlante à la moins parlante
$Priority = @{
  'AudioEndpoint' = @(1, 'audio');  'DiskDrive' = @(2, 'disk');   'WPD'       = @(3, 'phone');
  'Mouse'         = @(4, 'mouse');  'Keyboard'  = @(5, 'keyboard'); 'Camera'  = @(6, 'camera');
  'Image'         = @(6, 'camera'); 'MEDIA'     = @(7, 'audio');    'Bluetooth' = @(8, 'bluetooth');
  'Monitor'       = @(9, 'monitor'); 'USB'      = @(10, 'usb');     'HIDClass'  = @(11, 'usb')
}
$Filter = ($Priority.Keys | ForEach-Object { "PNPClass='$_'" }) -join ' OR '
# Noms génériques sans intérêt
$Generic = 'concentrateur|hub|composite|root|racine|contrôleur|controller|enumerator|énumérateur|compatible hid|hid-compliant|périphérique d.entrée usb|usb input device|périphérique système|generic|générique'

function Get-Devices {
  $h = @{}
  try {
    foreach ($d in Get-CimInstance -ClassName Win32_PnPEntity -Filter $Filter -Property DeviceID, Name, PNPClass) {
      if ($d.DeviceID -and $d.Name) { $h[$d.DeviceID] = @{ name = $d.Name; cls = $d.PNPClass } }
    }
  } catch { }
  return $h
}

# Choisit le nom le plus parlant dans un lot d'appareils ajoutés/retirés
function Pick-Best($list) {
  $best = $null; $bestScore = 99
  foreach ($d in $list) {
    $p = $Priority[$d.cls]
    if (-not $p) { continue }
    $score = $p[0]
    if ($d.name -match $Generic) { $score += 20 }
    if ($score -lt $bestScore) { $best = $d; $bestScore = $score }
  }
  if (-not $best) { return $null }
  $kind = $Priority[$best.cls][1]
  $name = $best.name
  if ($name -match $Generic) { $name = '' }
  return @{ name = $name; kind = $kind }
}

# Réseaux connectés : "Wi-Fi:MaBox" ou "Ethernet:Réseau 2"
function Get-Networks {
  $out = @{}
  try {
    foreach ($p in Get-NetConnectionProfile) {
      $type = 'ethernet'
      try {
        $a = Get-NetAdapter -InterfaceIndex $p.InterfaceIndex
        if ("$($a.PhysicalMediaType) $($a.InterfaceDescription) $($a.Name)" -match '802\.11|wi-?fi|wireless|sans fil|wlan') { $type = 'wifi' }
      } catch { }
      # Internet = accès à Internet ; LocalNetwork / NoTraffic = connecté mais sans Internet
      $conn = "$($p.IPv4Connectivity)"
      if ($conn -ne 'Internet' -and "$($p.IPv6Connectivity)" -eq 'Internet') { $conn = 'Internet' }
      $out["$type|$($p.Name)"] = @{ type = $type; name = $p.Name; internet = ($conn -eq 'Internet') }
    }
  } catch { }
  return $out
}

# Écoute des changements d'appareils (sinon : vérification toutes les 4 s)
$useEvents = $true
try { Register-CimIndicationEvent -ClassName Win32_DeviceChangeEvent -SourceIdentifier devchg | Out-Null }
catch { $useEvents = $false }

$prev = Get-Devices
$prevNet = Get-Networks
function Net-State($nets) {
  return @($nets.Values | ForEach-Object { @{ type = $_.type; name = $_.name; internet = $_.internet } })
}
$lastNetSig = ''
Write-Json @{ type = 'ready'; events = $useEvents; devices = $prev.Count; networks = @($prevNet.Values | ForEach-Object { $_.name }) }
Write-Json @{ type = 'netstate'; list = @(Net-State $prevNet) }

$netTick = 0
while ($true) {
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }

  $changed = $false
  if ($useEvents) {
    $ev = Wait-Event -SourceIdentifier devchg -Timeout 3
    if ($ev) {
      $changed = $true
      Start-Sleep -Milliseconds 1500          # laisse Windows finir d'installer l'appareil
      Get-Event -SourceIdentifier devchg -ErrorAction SilentlyContinue | Remove-Event
    }
  } else {
    Start-Sleep -Seconds 3
    $changed = $true
  }

  if ($changed) {
    try {
      $cur = Get-Devices
      $added = @(); $removed = @()
      foreach ($k in $cur.Keys) { if (-not $prev.ContainsKey($k)) { $added += $cur[$k] } }
      foreach ($k in $prev.Keys) { if (-not $cur.ContainsKey($k)) { $removed += $prev[$k] } }
      $prev = $cur
      if ($added.Count) { $b = Pick-Best $added; if ($b) { Write-Json @{ type = 'device'; action = 'added'; name = $b.name; kind = $b.kind } } }
      if ($removed.Count) { $b = Pick-Best $removed; if ($b) { Write-Json @{ type = 'device'; action = 'removed'; name = $b.name; kind = $b.kind } } }
    } catch { Write-Json @{ type = 'error'; message = $_.Exception.Message } }
  }

  # Réseau : toutes les ~6 s
  $netTick++
  if ($netTick -ge 1) {
    $netTick = 0
    $curNet = Get-Networks
    foreach ($k in $curNet.Keys) { if (-not $prevNet.ContainsKey($k)) { Write-Json @{ type = 'network'; action = 'connected'; net = $curNet[$k].type; name = $curNet[$k].name } } }
    foreach ($k in $prevNet.Keys) { if (-not $curNet.ContainsKey($k)) { Write-Json @{ type = 'network'; action = 'disconnected'; net = $prevNet[$k].type; name = $prevNet[$k].name } } }
    $prevNet = $curNet
    # État complet pour le dock (icône Wi-Fi), seulement s'il change
    $sig = ($curNet.Values | ForEach-Object { "$($_.type)|$($_.name)|$($_.internet)" } | Sort-Object) -join ';'
    if ($sig -ne $lastNetSig) { $lastNetSig = $sig; Write-Json @{ type = 'netstate'; list = @(Net-State $curNet) } }
  }
}
