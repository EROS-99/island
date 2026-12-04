# Connexions pour le centre de contrôle d'Island :
# - Wi-Fi : liste des réseaux, connexion (mot de passe si besoin), déconnexion, activer / désactiver
# - Bluetooth : appareils associés (connectés ou non), connexion des écouteurs / enceintes, activer / désactiver
# - Point d'accès mobile : activer / désactiver, nom, mot de passe, appareils connectés
# Une commande JSON par ligne en entrée, une ligne JSON par événement en sortie.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

# ---------- Écouteurs et enceintes Bluetooth : connexion / déconnexion ----------
# Même méthode que Windows : on demande au pilote audio Bluetooth de se (re)connecter.
Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
namespace IslandNet {
  [StructLayout(LayoutKind.Sequential)] public struct PKEY { public Guid fmtid; public int pid; }
  [StructLayout(LayoutKind.Sequential)] public struct PV { public ushort vt, r1, r2, r3; public IntPtr p, p2; }
  [StructLayout(LayoutKind.Sequential)] public struct KSPROP { public Guid Set; public uint Id; public uint Flags; }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection c);
    [PreserveSig] int GetDefaultAudioEndpoint(int f, int r, out IMMDevice d);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice d);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { [PreserveSig] int GetCount(out uint n); [PreserveSig] int Item(uint i, out IMMDevice d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore s);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetState(out int st);
  }
  [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    [PreserveSig] int GetCount(out uint c);
    [PreserveSig] int GetAt(uint i, out PKEY k);
    [PreserveSig] int GetValue(ref PKEY k, out PV v);
  }
  [ComImport, Guid("2A07407E-6497-4A18-9787-32F79BD0D98F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceTopology {
    [PreserveSig] int GetConnectorCount(out uint n);
    [PreserveSig] int GetConnector(uint i, out IConnector c);
  }
  [ComImport, Guid("9c2c4058-23f5-41de-877a-df3af236a09e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IConnector {
    [PreserveSig] int GetType(out int t);
    [PreserveSig] int GetDataFlow(out int f);
    [PreserveSig] int ConnectTo(IConnector c);
    [PreserveSig] int Disconnect();
    [PreserveSig] int IsConnected([MarshalAs(UnmanagedType.Bool)] out bool b);
    [PreserveSig] int GetConnectedTo(out IConnector c);
    [PreserveSig] int GetConnectorIdConnectedTo([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetDeviceIdConnectedTo([MarshalAs(UnmanagedType.LPWStr)] out string s);
  }
  [ComImport, Guid("28F54685-06FD-11D2-B27A-00A0C9223196"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IKsControl {
    [PreserveSig] int KsProperty(ref KSPROP p, int plen, IntPtr data, int dlen, out int ret);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }

  public static class BtAudio {
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PV v);
    static readonly Guid BTAUDIO = new Guid("7FA06C40-B8F6-4C7E-8556-E8C33A12E54D");
    static readonly Guid TOPO = typeof(IDeviceTopology).GUID;
    static readonly Guid KS = typeof(IKsControl).GUID;

    class Ep { public string name; public bool active; public string filter; }
    static List<Ep> Endpoints(IMMDeviceEnumerator en) {
      var list = new List<Ep>();
      IMMDeviceCollection col;
      if (en.EnumAudioEndpoints(2, 0xF, out col) != 0) return list;     // toutes les sorties et entrées, tous états
      uint n; col.GetCount(out n);
      var key = new PKEY(); key.fmtid = new Guid("026e516e-b814-414b-83cd-856d6fef4822"); key.pid = 2;   // nom de l'appareil
      for (uint i = 0; i < n; i++) {
        IMMDevice d;
        if (col.Item(i, out d) != 0) continue;
        try {
          object o; Guid iid = TOPO;
          if (d.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue;
          var topo = (IDeviceTopology)o;
          IConnector c; string fid = null;
          if (topo.GetConnector(0, out c) == 0) c.GetDeviceIdConnectedTo(out fid);
          if (fid == null) continue;
          string low = fid.ToLowerInvariant();
          if (!low.Contains("bthenum") && !low.Contains("bthhfenum")) continue;   // pas du Bluetooth
          IPropertyStore ps; string name = "";
          if (d.OpenPropertyStore(0, out ps) == 0) {
            PV v;
            if (ps.GetValue(ref key, out v) == 0) { if (v.vt == 31 && v.p != IntPtr.Zero) name = Marshal.PtrToStringUni(v.p); PropVariantClear(ref v); }
          }
          int st; d.GetState(out st);
          list.Add(new Ep { name = name, active = st == 1, filter = fid });
        } catch { }
      }
      return list;
    }
    // [nom, "1" si connecté]
    public static string[][] List() {
      var res = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
      try {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        foreach (var e in Endpoints(en)) { if (e.name.Length == 0) continue; bool a; res.TryGetValue(e.name, out a); res[e.name] = a || e.active; }
      } catch { }
      var outp = new List<string[]>();
      foreach (var kv in res) outp.Add(new[] { kv.Key, kv.Value ? "1" : "0" });
      return outp.ToArray();
    }
    // Connecte (on) ou déconnecte un appareil audio Bluetooth ; renvoie le nombre de pilotes prévenus
    public static int Connect(string name, bool on) {
      int done = 0;
      try {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        var seen = new HashSet<string>();
        foreach (var e in Endpoints(en)) {
          if (!string.Equals(e.name, name, StringComparison.OrdinalIgnoreCase) || !seen.Add(e.filter)) continue;
          IMMDevice f;
          if (en.GetDevice(e.filter, out f) != 0) continue;
          object o; Guid iid = KS;
          if (f.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue;
          var ks = (IKsControl)o;
          var p = new KSPROP(); p.Set = BTAUDIO; p.Id = on ? 0u : 1u; p.Flags = 1;   // ONESHOT_RECONNECT / DISCONNECT, GET
          int ret;
          if (ks.KsProperty(ref p, Marshal.SizeOf(typeof(KSPROP)), IntPtr.Zero, 0, out ret) >= 0) done++;
        }
      } catch { }
      return done;
    }
  }
}
'@

function Write-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 5))
  [Console]::Out.Flush()
}
function Say($type, $msg) { Write-Json @{ type = $type; message = $msg } }

# ---------- Outils WinRT ----------
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskOp = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$asTaskAct = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
} | Select-Object -First 1
function Await($op, [Type]$type, [int]$ms = 8000) {
  $t = $asTaskOp.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $t.Wait($ms)) { return $null }
  return $t.Result
}
function AwaitAction($op, [int]$ms = 10000) {
  $t = $asTaskAct.Invoke($null, @($op))
  return $t.Wait($ms)
}
# Opérations longues SANS bloquer : on les lance, et la boucle principale regarde quand elles finissent.
# Comme ça, activer le point d'accès n'attend pas la fin d'une recherche Wi-Fi (et inversement).
$script:jobs = New-Object System.Collections.ArrayList
function TaskOf($op, [Type]$type) { return $asTaskOp.MakeGenericMethod($type).Invoke($null, @($op)) }
function TaskOfAction($op) { return $asTaskAct.Invoke($null, @($op)) }
function Later($task, [scriptblock]$done, [int]$timeoutSec = 30) {
  [void]$script:jobs.Add(@{ t = $task; done = $done; until = [DateTime]::Now.AddSeconds($timeoutSec) })
}
function After([int]$ms, [scriptblock]$done) { Later ([System.Threading.Tasks.Task]::Delay($ms)) $done }
function Run-Jobs {
  if ($script:jobs.Count -eq 0) { return }
  foreach ($j in @($script:jobs)) {
    if ($j.t.IsCompleted -or [DateTime]::Now -gt $j.until) {
      $script:jobs.Remove($j)
      try { & $j.done $j.t } catch { Say 'error' $_.Exception.Message }
    }
  }
}

$null = [Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime]
$null = [Windows.Devices.WiFi.WiFiAdapter, Windows.System.Devices, ContentType = WindowsRuntime]
$null = [Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$null = [Windows.Security.Credentials.PasswordCredential, Windows.Security.Credentials, ContentType = WindowsRuntime]
$null = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]

# ---------- Radios (Wi-Fi, Bluetooth) ----------
$script:radios = $null
function Get-Radio([string]$kind) {
  try {
    if (-not $script:radios) {   # lu une seule fois : l'état de chaque radio reste à jour tout seul
      $null = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
      $script:radios = @(Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]))
    }
    return $script:radios | Where-Object { "$($_.Kind)" -eq $kind } | Select-Object -First 1
  } catch { return $null }
}
function RadioState([string]$kind) {
  $r = Get-Radio $kind
  if (-not $r) { return 'none' }
  if ("$($r.State)" -eq 'On') { return 'on' } else { return 'off' }
}
function Set-Radio([string]$kind, [bool]$on, [scriptblock]$done) {
  $r = Get-Radio $kind
  if (-not $r) { & $done $null; return }
  $st = if ($on) { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
  Later (TaskOf ($r.SetStateAsync($st)) ([Windows.Devices.Radios.RadioAccessStatus])) $done 15
}

# ---------- Wi-Fi ----------
$script:adapter = $null
$script:wifiAccess = 'unknown'
function Get-Adapter {
  if ($script:adapter) { return $script:adapter }
  try {
    $acc = Await ([Windows.Devices.WiFi.WiFiAdapter]::RequestAccessAsync()) ([Windows.Devices.WiFi.WiFiAccessStatus])
    $script:wifiAccess = "$acc"
    $list = Await ([Windows.Devices.WiFi.WiFiAdapter]::FindAllAdaptersAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.WiFi.WiFiAdapter]])
    $script:adapter = $list | Select-Object -First 1
  } catch { $script:adapter = $null }
  return $script:adapter
}
function Connected-Ssid {
  $a = Get-Adapter
  if (-not $a) { return '' }
  try {
    $p = Await ($a.NetworkAdapter.GetConnectedProfileAsync()) ([Windows.Networking.Connectivity.ConnectionProfile])
    if ($p -and $p.IsWlanConnectionProfile) { return "$($p.WlanConnectionProfileDetails.GetConnectedSsid())" }
    if ($p) { return "$($p.ProfileName)" }
  } catch { }
  return ''
}
# Réseaux déjà enregistrés sur ce PC (pas besoin de mot de passe)
function Known-Profiles {
  $names = @()
  try {
    foreach ($l in (netsh.exe wlan show profiles 2>$null)) { if ($l -match '^\s{4}.+?\s:\s(.+)$') { $names += $Matches[1].Trim() } }
  } catch { }
  return $names
}
$script:scanning = $false
function Scan-Wifi {
  $a = Get-Adapter
  if (-not $a) { Write-Json @{ type = 'wifi'; radio = (RadioState 'WiFi'); adapter = $false; access = $script:wifiAccess; list = @() }; return }
  if ((RadioState 'WiFi') -ne 'on') { Report-Wifi; return }
  if ($script:scanning) { return }
  $script:scanning = $true
  # D'abord ce que Windows connaît déjà (instantané), puis la liste à jour quand la recherche finit
  Report-Wifi
  try { Later (TaskOfAction ($a.ScanAsync())) { $script:scanning = $false; Report-Wifi } 10 }
  catch { $script:scanning = $false }
}
function Report-Wifi {
  $a = Get-Adapter
  if (-not $a) { return }
  $radio = RadioState 'WiFi'
  $known = Known-Profiles
  $cur = Connected-Ssid
  $seen = @{}
  $list = New-Object System.Collections.ArrayList
  try {
    foreach ($n in $a.NetworkReport.AvailableNetworks) {
      $ssid = "$($n.Ssid)"
      if (-not $ssid -or $seen.ContainsKey($ssid)) { continue }
      $seen[$ssid] = $true
      $auth = "$($n.SecuritySettings.NetworkAuthenticationType)"
      [void]$list.Add(@{ ssid = $ssid; bars = [int]$n.SignalBars; secure = -not ($auth -in 'None', 'Open80211');
        known = ($known -contains $ssid); connected = ($ssid -eq $cur); rssi = [double]$n.NetworkRssiInDecibelMilliwatts })
    }
  } catch { }
  $sorted = @($list | Sort-Object @{ e = { -not $_.connected } }, @{ e = { -$_.rssi } })
  Write-Json @{ type = 'wifi'; radio = $radio; adapter = $true; access = $script:wifiAccess; connected = $cur; list = $sorted }
}
function Connect-Wifi([string]$ssid, [string]$password) {
  $a = Get-Adapter
  if (-not $a) { Write-Json @{ type = 'wifiResult'; ssid = $ssid; ok = $false; status = 'NoAdapter' }; return }
  $net = $null
  foreach ($n in $a.NetworkReport.AvailableNetworks) { if ("$($n.Ssid)" -eq $ssid) { $net = $n; break } }
  if (-not $net) { Write-Json @{ type = 'wifiResult'; ssid = $ssid; ok = $false; status = 'NetworkNotAvailable' }; return }
  $kind = [Windows.Devices.WiFi.WiFiReconnectionKind]::Automatic
  $T = [Windows.Devices.WiFi.WiFiConnectionResult]
  try {
    if ($password) {
      $cred = New-Object Windows.Security.Credentials.PasswordCredential
      $cred.Password = $password
      $task = TaskOf ($a.ConnectAsync($net, $kind, $cred)) $T
    } else {
      $task = TaskOf ($a.ConnectAsync($net, $kind)) $T
    }
    $script:connSsid = $ssid
    Later $task {
      param($t)
      $st = if ($t.IsCompleted -and -not $t.IsFaulted -and $t.Result) { "$($t.Result.ConnectionStatus)" } else { 'Timeout' }
      Write-Json @{ type = 'wifiResult'; ssid = $script:connSsid; ok = ($st -eq 'Success'); status = $st }
      Report-Wifi
    } 30
  } catch { Write-Json @{ type = 'wifiResult'; ssid = $ssid; ok = $false; status = $_.Exception.Message } }
}

# ---------- Bluetooth ----------
function List-Bt {
  $radio = RadioState 'Bluetooth'
  $audio = @{}
  foreach ($e in [IslandNet.BtAudio]::List()) { $audio[$e[0]] = ($e[1] -eq '1') }
  $list = New-Object System.Collections.ArrayList
  $seen = @{}
  $props = [string[]]@('System.Devices.Aep.IsConnected')
  foreach ($proto in '{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}', '{bb7bb05e-5972-42b5-94fc-76eaa7084d49}') {
    try {
      $aqs = "System.Devices.Aep.ProtocolId:=`"$proto`" AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#True"
      $found = Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($aqs, $props, [Windows.Devices.Enumeration.DeviceInformationKind]::AssociationEndpoint)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
      foreach ($d in $found) {
        $name = "$($d.Name)"
        if (-not $name -or $seen.ContainsKey($name)) { continue }
        $seen[$name] = $true
        $conn = $false
        try { $conn = [bool]$d.Properties['System.Devices.Aep.IsConnected'] } catch { }
        $isAudio = $audio.ContainsKey($name)
        if ($isAudio) { $conn = $conn -or $audio[$name] }
        [void]$list.Add(@{ name = $name; connected = $conn; audio = $isAudio; le = ($proto -like '{bb7b*') })
      }
    } catch { }
  }
  # Écouteurs connus seulement par le son (nom différent) : ajoutés aussi
  foreach ($k in $audio.Keys) { if (-not $seen.ContainsKey($k)) { [void]$list.Add(@{ name = $k; connected = $audio[$k]; audio = $true; le = $false }) } }
  $sorted = @($list | Sort-Object @{ e = { -not $_.connected } }, @{ e = { $_.name } })
  Write-Json @{ type = 'bt'; radio = $radio; list = $sorted }
}

# ---------- Point d'accès mobile ----------
function Get-Tether {
  try {
    $p = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
    if (-not $p) { return $null }
    return [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($p)
  } catch { return $null }
}
function Hotspot-State {
  $m = Get-Tether
  if (-not $m) { Write-Json @{ type = 'hotspot'; state = 'none' }; return }
  $ssid = ''; $pass = ''
  try { $cfg = $m.GetCurrentAccessPointConfiguration(); $ssid = "$($cfg.Ssid)"; $pass = "$($cfg.Passphrase)" } catch { }
  $st = "$($m.TetheringOperationalState)"
  Write-Json @{ type = 'hotspot'; state = $(if ($st -eq 'On') { 'on' } elseif ($st -eq 'InTransition') { 'busy' } else { 'off' });
    ssid = $ssid; pass = $pass; clients = [int]$m.ClientCount; max = [int]$m.MaxClientCount }
}
function Set-Hotspot([bool]$on) {
  $m = Get-Tether
  if (-not $m) { Write-Json @{ type = 'hotspot'; state = 'none' }; return }
  try {
    $op = if ($on) { $m.StartTetheringAsync() } else { $m.StopTetheringAsync() }
    Later (TaskOf $op ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])) {
      param($t)
      if ($t.IsCompleted -and -not $t.IsFaulted -and $t.Result -and "$($t.Result.Status)" -ne 'Success') {
        Say 'hotspotError' "$($t.Result.Status) $($t.Result.AdditionalErrorMessage)"
      } elseif (-not $t.IsCompleted) { Say 'hotspotError' 'Windows ne répond pas' }
      Hotspot-State
    } 25
  } catch { Say 'hotspotError' $_.Exception.Message; Hotspot-State }
}

function All-State {
  Write-Json @{ type = 'state'; wifi = (RadioState 'WiFi'); bt = (RadioState 'Bluetooth'); ssid = (Connected-Ssid) }
}

Write-Json @{ type = 'ready' }
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
$tick = 0
while ($true) {
  Run-Jobs
  if ($pending.Wait(120)) {
    $line = $pending.Result
    if ($null -eq $line) { break }
    $pending = $stdin.ReadLineAsync()
    try {
      $c = $line | ConvertFrom-Json
      switch ($c.cmd) {
        'state'          { All-State; Hotspot-State }
        'wifiScan'       { Scan-Wifi }
        'wifiConnect'    { Connect-Wifi ([string]$c.ssid) ([string]$c.password) }
        'wifiDisconnect' { $a = Get-Adapter; if ($a) { $a.Disconnect() }; After 600 { Report-Wifi } }
        'wifiRadio'      { Set-Radio 'WiFi' ([bool]$c.on) { All-State; After 1200 { Scan-Wifi } } }
        'btList'         { List-Bt }
        'btRadio'        { Set-Radio 'Bluetooth' ([bool]$c.on) { All-State; List-Bt } }
        'btConnect'      {
          $n = [IslandNet.BtAudio]::Connect([string]$c.name, [bool]$c.on)
          Write-Json @{ type = 'btResult'; name = [string]$c.name; on = [bool]$c.on; ok = ($n -gt 0) }
          After 1500 { List-Bt }; After 4000 { List-Bt }
        }
        'hotspot'        { Set-Hotspot ([bool]$c.on) }
        'hotspotState'   { Hotspot-State }
      }
    } catch { Say 'error' $_.Exception.Message }
  }
  # L'appli principale est-elle toujours là ?
  $tick++
  if ($tick -ge 40) {
    $tick = 0
    if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  }
}
