# Pont entre les contrôles média de Windows et l'appli Island.
# Écrit l'état de la musique en JSON (une ligne par mise à jour) et lit les commandes
# (toggle / next / prev / stop) sur l'entrée standard.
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

# Niveau sonore réel de toutes les sorties audio (sert à repérer une musique « fantôme » :
# Windows dit « en lecture » alors que l'onglet ou l'appli a été fermé et que plus rien ne sort)
try {
Add-Type -Language CSharp -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
namespace IslandMedia {
  [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioMeterInformation { [PreserveSig] int GetPeakValue(out float peak); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i(); int j(); int k();
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    int l(); int m(); int n(); int o(); int p();
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { [PreserveSig] int Activate(ref Guid id, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { [PreserveSig] int GetCount(out uint n); [PreserveSig] int Item(uint i, out IMMDevice d); }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection c); }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

  public static class Meter {
    // Plus fort niveau (0 à 1) parmi les sorties actives, -1 si illisible ou son coupé
    public static float Peak() {
      try {
        var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDeviceCollection col;
        if (en.EnumAudioEndpoints(0, 1, out col) != 0 || col == null) return -1;
        uint n; col.GetCount(out n);
        float max = 0; bool ok = false, muted = false;
        Guid iid = typeof(IAudioMeterInformation).GUID;
        Guid vid = typeof(IAudioEndpointVolume).GUID;
        for (uint i = 0; i < n; i++) {
          IMMDevice d;
          if (col.Item(i, out d) != 0 || d == null) continue;
          object o;
          if (d.Activate(ref iid, 23, IntPtr.Zero, out o) == 0 && o != null) {
            float p;
            if (((IAudioMeterInformation)o).GetPeakValue(out p) == 0) { ok = true; if (p > max) max = p; }
            Marshal.ReleaseComObject(o);
          }
          // Sortie coupée ou à 0 % : le silence ne veut rien dire
          object v;
          if (d.Activate(ref vid, 23, IntPtr.Zero, out v) == 0 && v != null) {
            var ev = (IAudioEndpointVolume)v; bool mu; float lv;
            if (ev.GetMute(out mu) == 0 && mu) muted = true;
            if (ev.GetMasterVolumeLevelScalar(out lv) == 0 && lv < 0.01f) muted = true;
            Marshal.ReleaseComObject(v);
          }
          Marshal.ReleaseComObject(d);
        }
        Marshal.ReleaseComObject(col); Marshal.ReleaseComObject(en);
        if (!ok || (muted && max < 0.0005f)) return -1;
        return max;
      } catch { return -1; }
    }
  }
}
"@
} catch { [Console]::Error.WriteLine("niveau sonore: " + $_.Exception.Message) }
function Get-Peak { try { return [IslandMedia.Meter]::Peak() } catch { return -1 } }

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

# --- Musique « arrêtée » depuis Island : on la cache jusqu'à ce qu'elle reprenne vraiment ---
$dismissId  = $null     # appli|titre|artiste de la musique arrêtée
$dismissOff = $false    # vrai dès qu'on l'a vue en pause / arrêtée après le Stop
$silent     = 0         # secondes passées « en lecture » sans aucun son
$peakTick   = $false
$silentKey  = ''

function Session-Id($s) {
  try { $p = Await ($s.TryGetMediaPropertiesAsync()) $PropsType; return "$($s.SourceAppUserModelId)|$($p.Title)|$($p.Artist)" } catch { return '' }
}
function Is-Playing($s) { try { return $s.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing' } catch { return $false } }

# Session à afficher : celle que Windows met en avant, sauf si elle a été arrêtée depuis Island
# et qu'une autre appli joue vraiment.
function Pick-Session {
  $cur = $mgr.GetCurrentSession()
  if ($null -eq $dismissId) { return $cur }
  if ($null -ne $cur -and (Session-Id $cur) -ne $dismissId) { return $cur }
  try {
    foreach ($s in $mgr.GetSessions()) {
      if ($null -ne $s -and (Is-Playing $s) -and (Session-Id $s) -ne $dismissId) { return $s }
    }
  } catch { }
  return $cur
}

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
      $s = Pick-Session
      if ($null -ne $s) {
        switch ($cmd.Trim()) {
          'toggle' { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
          'next'   { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
          'prev'   { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
          'stop'   {
            # Arrêter ; si l'appli ne sait pas « arrêter » (YouTube…), mettre en pause
            $id = Session-Id $s
            $ok = $false
            try { $ok = Await ($s.TryStopAsync()) ([bool]) } catch { }
            if (-not $ok) { try { $null = Await ($s.TryPauseAsync()) ([bool]) } catch { } }
            $dismissId = $id; $dismissOff = $false
            [Console]::Error.WriteLine("stop: $id (arrêt accepté : $ok)")
          }
        }
      }
    } catch { }
    $pending = $stdin.ReadLineAsync()
    $tick = 2   # rafraîchir l'état peu après la commande
  }

  # --- État de la musique (toutes les ~500 ms) ---
  if ($tick -le 0) {
    $tick = 4
    $fs = Get-ScreenState
    try {
      $s = Pick-Session
      if ($null -eq $s) {
        Write-Json @{ active = $false; fs = $fs }
      } else {
        $p  = Await ($s.TryGetMediaPropertiesAsync()) $PropsType
        $pb = $s.GetPlaybackInfo()
        $tl = $s.GetTimelineProperties()
        $key = "$($p.Title)|$($p.Artist)"
        $id  = "$($s.SourceAppUserModelId)|$key"
        $status = $pb.PlaybackStatus.ToString()

        # Musique arrêtée depuis Island : cachée tant qu'elle n'a pas vraiment repris
        if ($null -ne $dismissId) {
          if ($id -ne $dismissId) { $dismissId = $null }
          elseif ($status -ne 'Playing') { $dismissOff = $true }
          elseif ($dismissOff) { $dismissId = $null }      # relancée après la pause
        }

        # Musique fantôme : « en lecture » mais aucun son ne sort depuis longtemps
        if ($id -ne $silentKey) { $silentKey = $id; $silent = 0 }
        $stale = $false
        if ($status -eq 'Playing') {
          # Niveau sonore lu une fois par seconde (assez pour repérer un silence, sans charger le PC)
          $peakTick = -not $peakTick
          if ($peakTick) {
            $peak = Get-Peak
            if ($peak -ge 0 -and $peak -lt 0.0005) { $silent++ } elseif ($peak -ge 0.0005) { $silent = 0 }
          }
          if ($silent -ge 60) { $stale = $true }                    # 60 s de silence : on la cache
          elseif ($silent -ge 10) { $status = 'Paused' }           # 10 s : affichée en pause
        } else { $silent = 0 }
      }
      if ($null -eq $s) { }
      elseif ($null -ne $dismissId -or $stale) {
        Write-Json @{ active = $false; fs = $fs; hidden = $(if ($stale) { 'silence' } else { 'stop' }) }
      } else {

        $o = [ordered]@{
          active   = $true
          app      = $s.SourceAppUserModelId
          key      = $key
          title    = $p.Title
          artist   = $p.Artist
          album    = $p.AlbumTitle
          status   = $status
          silent   = [int]$silent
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
  Start-Sleep -Milliseconds 150
}
