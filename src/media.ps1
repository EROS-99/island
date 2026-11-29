# Pont entre les contrôles média de Windows et l'appli Island.
# Écrit l'état de la musique en JSON (une ligne par mise à jour) et lit les commandes
# (toggle / next / prev) sur l'entrée standard.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime

# Permet d'attendre les opérations asynchrones WinRT depuis PowerShell
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Await($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(5000)) { return $null }
  return $task.Result
}

$MgrType    = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$PropsType  = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]
$StreamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]

# Pochette de l'album -> image en base64
# (appel par réflexion : PowerShell ne voit pas les méthodes des flux Windows directement)
$InputStreamType = [Windows.Storage.Streams.IInputStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$AsStreamForRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [Type[]]@($InputStreamType))
$thumbErrShown = @{}

function Get-Thumb($props) {
  try {
    if ($null -eq $props.Thumbnail) { return $null }
    $stream = Await ($props.Thumbnail.OpenReadAsync()) $StreamType
    if ($null -eq $stream) { return $null }
    $type = $null
    try { $type = $stream.ContentType } catch { }
    if ([string]::IsNullOrEmpty($type)) { $type = 'image/jpeg' }

    $callArgs = New-Object object[] 1
    $callArgs[0] = $stream
    $net = $AsStreamForRead.Invoke($null, $callArgs)
    $mem = New-Object System.IO.MemoryStream
    $net.CopyTo($mem)
    $net.Dispose()
    if ($mem.Length -eq 0) { return $null }
    return "data:$type;base64," + [Convert]::ToBase64String($mem.ToArray())
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.InnerException) { $msg += ' / ' + $_.Exception.InnerException.Message }
    if (-not $thumbErrShown[$msg]) { $thumbErrShown[$msg] = $true; [Console]::Error.WriteLine("pochette: $msg") }
    return $null
  }
}

# État "plein écran" de Windows (jeu, vidéo F11, diaporama…)
try {
  Add-Type -Namespace Island -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);'
} catch { }
function Get-ScreenState {
  try { $st = 0; [void][Island.Shell]::SHQueryUserNotificationState([ref]$st); return $st } catch { return 0 }
}

function Write-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

$mgr = Await ($MgrType::RequestAsync()) $MgrType
if ($null -eq $mgr) { Write-Json @{ error = 'Gestionnaire média indisponible' }; exit 1 }

$stdin   = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()

$lastKey    = ''
$lastThumb  = $null
$trackStart = Get-Date
$polls      = 0
$tick     = 0

while ($true) {
  # --- Commandes venant de l'appli ---
  if ($pending.IsCompleted) {
    $cmd = $null
    try { $cmd = $pending.Result } catch { }
    if ($null -eq $cmd) { break }   # entrée fermée : l'appli s'est arrêtée
    try {
      $s = $mgr.GetCurrentSession()
      if ($null -ne $s) {
        switch ($cmd.Trim()) {
          'toggle' { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
          'next'   { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
          'prev'   { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
        }
      }
    } catch { }
    $pending = $stdin.ReadLineAsync()
    $tick = 2   # rafraîchir l'état peu après la commande
  }

  # --- État de la musique (toutes les ~500 ms) ---
  if ($tick -le 0) {
    $tick = 5
    $fs = Get-ScreenState
    try {
      $s = $mgr.GetCurrentSession()
      if ($null -eq $s) {
        Write-Json @{ active = $false; fs = $fs }
      } else {
        $p  = Await ($s.TryGetMediaPropertiesAsync()) $PropsType
        $pb = $s.GetPlaybackInfo()
        $tl = $s.GetTimelineProperties()
        $key = "$($p.Title)|$($p.Artist)"

        $o = [ordered]@{
          active   = $true
          app      = $s.SourceAppUserModelId
          key      = $key
          title    = $p.Title
          artist   = $p.Artist
          album    = $p.AlbumTitle
          status   = $pb.PlaybackStatus.ToString()
          position = $tl.Position.TotalSeconds
          duration = $tl.EndTime.TotalSeconds
          updated  = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
          fs       = $fs
        }

        # Nouveau morceau : on surveille la pochette. Les navigateurs envoient d'abord
        # leur propre logo, puis la vraie pochette un peu plus tard.
        if ($key -ne $lastKey) { $lastKey = $key; $lastThumb = $null; $trackStart = Get-Date; $polls = 0 }
        $polls++
        $age = ((Get-Date) - $trackStart).TotalSeconds
        $check = ($polls -eq 1) -or ($age -lt 15 -and $polls % 2 -eq 0) -or ($polls % 20 -eq 0)
        if ($check) {
          $thumb = Get-Thumb $p
          if ($thumb -and $thumb -ne $lastThumb) { $o.thumb = $thumb; $lastThumb = $thumb }
        }
        Write-Json $o
      }
    } catch {
      Write-Json @{ active = $false; fs = $fs; error = $_.Exception.Message }
    }
  }
  $tick--
  Start-Sleep -Milliseconds 100
}
