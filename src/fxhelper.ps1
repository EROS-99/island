# Pont Windows de « Fichiers Island » :
# - Windows + E ouvre Fichiers Island (crochet clavier, seulement cette combinaison)
# - fenêtres « Ouvrir / Enregistrer sous » des autres logiciels : position, et saut vers un dossier
# - téléphones branchés en USB (MTP) : parcourir, copier dans les deux sens
# - presse-papiers de fichiers partagé avec l'Explorateur (copier / couper / coller)
# - corbeille : restaurer (pour « Annuler »), propriétés Windows, disques, ordinateurs du réseau
param([int]$ParentPid = 0, [string]$Run = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace IslandFx {
  public static class Hook {
    delegate IntPtr HookProc(int code, IntPtr wp, IntPtr lp);
    [StructLayout(LayoutKind.Sequential)] struct KBD { public uint vk, scan, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint msg; public IntPtr w, l; public uint time; public int x, y; }
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint tid);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int c, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    static HookProc proc = Fn;
    static System.Threading.Thread thread;
    public static volatile bool WinE = false;

    public static void Start() {
      if (thread != null) return;
      thread = new System.Threading.Thread(() => {
        IntPtr h = SetWindowsHookEx(13, proc, GetModuleHandle(null), 0);
        MSG m;
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
      });
      thread.IsBackground = true;
      thread.Priority = System.Threading.ThreadPriority.Highest;
      thread.Start();
    }
    static IntPtr Fn(int code, IntPtr wp, IntPtr lp) {
      if (code >= 0 && WinE) {
        var k = (KBD)Marshal.PtrToStructure(lp, typeof(KBD));
        int msg = wp.ToInt32();
        bool injected = (k.flags & 0x10) != 0;
        if (!injected && k.vk == 0x45 && (msg == 0x100 || msg == 0x104)) {
          bool win = (GetAsyncKeyState(0x5B) & 0x8000) != 0 || (GetAsyncKeyState(0x5C) & 0x8000) != 0;
          bool other = (GetAsyncKeyState(0x10) & 0x8000) != 0 || (GetAsyncKeyState(0x11) & 0x8000) != 0 || (GetAsyncKeyState(0x12) & 0x8000) != 0;
          if (win && !other) {
            // Les autres crochets (menu Démarrer d'Island) voient quand même la touche
            CallNextHookEx(IntPtr.Zero, code, wp, lp);
            // Touche neutre : Windows n'ouvre pas son menu au relâchement de la touche Windows
            keybd_event(0xE8, 0, 0, UIntPtr.Zero);
            keybd_event(0xE8, 0, 2, UIntPtr.Zero);
            System.Threading.ThreadPool.QueueUserWorkItem(_ => {
              try { lock (Console.Out) { Console.Out.WriteLine("{\"type\":\"wine\"}"); Console.Out.Flush(); } } catch { }
            });
            return new IntPtr(1);
          }
        }
      }
      return CallNextHookEx(IntPtr.Zero, code, wp, lp);
    }
  }

  public static class Dlg {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EnumProc cb, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, StringBuilder l);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
    static string Cls(IntPtr h) { var s = new StringBuilder(64); GetClassName(h, s, 64); return s.ToString(); }

    // Fenêtre « Ouvrir / Enregistrer sous » moderne : #32770 avec une vue de dossier et la zone « Nom du fichier »
    public static IntPtr FileBox(IntPtr dlg) {
      IntPtr edit = IntPtr.Zero; bool view = false;
      EnumChildWindows(dlg, (h, l) => {
        string c = Cls(h);
        if (c == "DUIViewWndClassName" || c == "SHELLDLL_DefView") view = true;
        if (c == "Edit" && edit == IntPtr.Zero) {
          // la zone du nom est dans le contrôle n° 1148 (ComboBoxEx32 / ComboBox)
          IntPtr p = h; for (int i = 0; i < 3 && p != IntPtr.Zero; i++) { if (GetDlgCtrlID(p) == 1148) { edit = h; break; } p = GetParent(p); }
        }
        return true;
      }, IntPtr.Zero);
      return view ? edit : IntPtr.Zero;
    }
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);

    public static string Info(int ownPid) {
      IntPtr fg = GetForegroundWindow();
      if (fg == IntPtr.Zero || Cls(fg) != "#32770" || !IsWindowVisible(fg) || IsIconic(fg)) return null;
      int pid; GetWindowThreadProcessId(fg, out pid);
      if (pid == ownPid) return null;
      if (FileBox(fg) == IntPtr.Zero) return null;
      RECT r;
      if (DwmGetWindowAttribute(fg, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(fg, out r);
      var t = new StringBuilder(256); GetWindowText(fg, t, 256);
      return fg.ToInt64() + "|" + r.l + "|" + r.t + "|" + r.r + "|" + r.b + "|" + t.ToString().Replace("|", " ");
    }
    public static bool Rect(IntPtr h, out RECT r) {
      if (!IsWindow(h) || !IsWindowVisible(h) || IsIconic(h)) { r = new RECT(); return false; }
      if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
      return true;
    }
    public static int FgPid() { int pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }

    // Aller dans un dossier : on tape son chemin dans « Nom du fichier » + OK, puis on remet le nom d'avant
    public static bool Go(IntPtr dlg, string folder) {
      IntPtr edit = FileBox(dlg);
      if (edit == IntPtr.Zero) return false;
      var old = new StringBuilder(1024);
      SendMessage(edit, 0x000D, (IntPtr)1024, old);            // WM_GETTEXT
      SetForegroundWindow(dlg);
      SendMessage(edit, 0x000C, IntPtr.Zero, folder);           // WM_SETTEXT
      SendMessage(dlg, 0x0111, (IntPtr)1, IntPtr.Zero);         // WM_COMMAND IDOK
      System.Threading.Thread.Sleep(250);
      if (IsWindow(edit)) SendMessage(edit, 0x000C, IntPtr.Zero, old.ToString());
      return true;
    }
  }

  public static class Cab {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr p, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    // Fenêtres « CabinetWClass » = fenêtres de l'Explorateur de fichiers
    public static long[] List() {
      var l = new System.Collections.Generic.List<long>();
      IntPtr h = IntPtr.Zero;
      while ((h = FindWindowEx(IntPtr.Zero, h, "CabinetWClass", null)) != IntPtr.Zero) l.Add(h.ToInt64());
      return l.ToArray();
    }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    // Fenêtre de l'Explorateur au premier plan : « hwnd|titre », sinon vide
    public static string Fg() {
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) return "";
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() != "CabinetWClass") return "";
      var t = new StringBuilder(512); GetWindowText(h, t, 512);
      return h.ToInt64() + "|" + t.ToString();
    }
  }

  public static class Props {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern bool SHObjectProperties(IntPtr h, uint type, string name, string page);
    public static bool Show(string path) { return SHObjectProperties(IntPtr.Zero, 2, path, null); }
  }
}
'@

function Write-Json($obj) {
  $s = $obj | ConvertTo-Json -Compress -Depth 6
  [System.Threading.Monitor]::Enter([Console]::Out)
  try { [Console]::Out.WriteLine($s); [Console]::Out.Flush() } finally { [System.Threading.Monitor]::Exit([Console]::Out) }
}

$shell = New-Object -ComObject Shell.Application

# ---------- Téléphones (MTP) ----------
function Get-Phones {
  $out = @()
  foreach ($it in $shell.Namespace(17).Items()) {
    try { if ($it.IsFolder -and -not $it.IsFileSystem -and $it.Path -match 'usb|wpdbusenum|\\\\\?\\') { $out += @{ name = $it.Name } } } catch { }
  }
  return $out
}
function Get-MtpItem([string[]]$segs) {
  $cur = $null
  foreach ($it in $shell.Namespace(17).Items()) { if ($it.Name -eq $segs[0] -and -not $it.IsFileSystem) { $cur = $it; break } }
  if (-not $cur) { throw "Appareil introuvable : $($segs[0])" }
  for ($i = 1; $i -lt $segs.Count; $i++) {
    $next = $null
    foreach ($it in $cur.GetFolder.Items()) { if ($it.Name -eq $segs[$i]) { $next = $it; break } }
    if (-not $next) { throw "Introuvable : $($segs[$i])" }
    $cur = $next
  }
  return $cur
}
function List-Mtp([string[]]$segs) {
  $f = (Get-MtpItem $segs).GetFolder
  $out = @()
  foreach ($it in $f.Items()) {
    $size = 0; try { $size = [int64]$it.ExtendedProperty('System.Size') } catch { }
    $mt = 0; try { $mt = [int64](([DateTime]$it.ModifyDate).ToUniversalTime() - [DateTime]'1970-01-01').TotalMilliseconds } catch { }
    $out += @{ name = $it.Name; dir = [bool]$it.IsFolder; size = $size; mtime = $mt }
  }
  return $out
}
# Copie vers / depuis le téléphone (CopyHere est asynchrone : on attend que les fichiers apparaissent)
function Mtp-Get([string[]]$segs, [string[]]$names, [string]$dest) {
  $src = (Get-MtpItem $segs).GetFolder
  $d = $shell.Namespace($dest)
  foreach ($n in $names) {
    $it = $null; foreach ($x in $src.Items()) { if ($x.Name -eq $n) { $it = $x; break } }
    if (-not $it) { continue }
    $d.CopyHere($it, 4 + 16 + 1024)
    $target = Join-Path $dest $n
    $deadline = (Get-Date).AddMinutes(30); $last = -1; $same = 0
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 500
      $p = Get-Item -LiteralPath $target -ErrorAction SilentlyContinue
      if (-not $p) { $p = Get-ChildItem -LiteralPath $dest -Filter "$n.*" -ErrorAction SilentlyContinue | Select-Object -First 1 }
      if ($p) {
        $sz = if ($p.PSIsContainer) { (Get-ChildItem -LiteralPath $p.FullName -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum } else { $p.Length }
        if ($sz -eq $last) { $same++ } else { $same = 0; $last = $sz }
        if ($same -ge 3) { break }
      }
    }
  }
}
function Mtp-Put([string[]]$segs, [string[]]$paths) {
  $dst = (Get-MtpItem $segs).GetFolder
  foreach ($p in $paths) {
    $dst.CopyHere($p, 4 + 16 + 1024)
    $n = Split-Path $p -Leaf
    $deadline = (Get-Date).AddMinutes(30)
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 700
      $ok = $false; foreach ($x in $dst.Items()) { if ($x.Name -eq $n -or $x.Name -eq [IO.Path]::GetFileNameWithoutExtension($n)) { $ok = $true; break } }
      if ($ok) { Start-Sleep -Milliseconds 800; break }
    }
  }
}

# ---------- Corbeille : remettre des fichiers supprimés (Annuler) ----------
function Restore-Items([string[]]$paths) {
  $rb = $shell.Namespace(10)
  $done = 0
  foreach ($p in $paths) {
    $dir = Split-Path $p -Parent; $leaf = Split-Path $p -Leaf
    $best = $null; $bestDate = [DateTime]::MinValue
    foreach ($it in $rb.Items()) {
      $from = ''; try { $from = [string]$it.ExtendedProperty('System.Recycle.DeletedFrom') } catch { }
      if ($from.TrimEnd('\') -ne $dir.TrimEnd('\')) { continue }
      if ($it.Name -ne $leaf -and $it.Name -ne [IO.Path]::GetFileNameWithoutExtension($leaf)) { continue }
      $dt = [DateTime]::MinValue; try { $dt = [DateTime]$it.ExtendedProperty('System.Recycle.DateDeleted') } catch { }
      if ($dt -ge $bestDate) { $best = $it; $bestDate = $dt }
    }
    if ($best) {
      try { $best.InvokeVerb('undelete') } catch { }
      Start-Sleep -Milliseconds 300
      if (-not (Test-Path -LiteralPath $p)) { try { $shell.Namespace($dir).MoveHere($best, 4 + 16) } catch { } }
      if (Test-Path -LiteralPath $p) { $done++ }
    }
  }
  return $done
}

# ---------- Presse-papiers de fichiers (compatible Explorateur) ----------
function Set-FileClip([string[]]$paths, [bool]$cut) {
  $list = New-Object System.Collections.Specialized.StringCollection
  foreach ($p in $paths) { [void]$list.Add($p) }
  $data = New-Object System.Windows.Forms.DataObject
  $data.SetFileDropList($list)
  $ms = New-Object System.IO.MemoryStream
  $b = [BitConverter]::GetBytes([int]$(if ($cut) { 2 } else { 5 }))
  $ms.Write($b, 0, 4)
  $data.SetData('Preferred DropEffect', $ms)
  [System.Windows.Forms.Clipboard]::SetDataObject($data, $true)
}
function Get-FileClip {
  $d = [System.Windows.Forms.Clipboard]::GetDataObject()
  if (-not $d -or -not $d.GetDataPresent([System.Windows.Forms.DataFormats]::FileDrop)) { return @{ paths = @(); cut = $false } }
  $paths = @($d.GetData([System.Windows.Forms.DataFormats]::FileDrop))
  $cut = $false
  try {
    $ms = $d.GetData('Preferred DropEffect')
    if ($ms) { $buf = New-Object byte[] 4; [void]$ms.Read($buf, 0, 4); $cut = ([BitConverter]::ToInt32($buf, 0) -band 2) -ne 0 }
  } catch { }
  return @{ paths = $paths; cut = $cut }
}

# ---------- Disques ----------
function Get-Drives {
  $out = @()
  foreach ($d in Get-CimInstance Win32_LogicalDisk) {
    $out += @{ path = "$($d.DeviceID)\"; label = [string]$d.VolumeName; type = [int]$d.DriveType; size = [int64]$d.Size; free = [int64]$d.FreeSpace; remote = [string]$d.ProviderName; fs = [string]$d.FileSystem }
  }
  return $out
}

# ---------- Réseau : ordinateurs et dossiers partagés ----------
function Net-View([string]$server) {
  $out = @()
  $lines = if ($server) { cmd /c "net view `"$server`" 2>nul" } else { cmd /c 'net view 2>nul' }
  foreach ($l in $lines) {
    if (-not $server) { if ($l -match '^\\\\(\S+)') { $out += @{ name = $matches[1] } } }
    elseif ($l -match '^(.+?)\s{2,}(Disque|Disk)\b') { $out += @{ name = $matches[1].Trim() } }
  }
  return $out
}

function Do-Cmd($c) {
  $res = @{ type = 'res'; id = $c.id; ok = $true }
  try {
    switch ($c.cmd) {
      'wine'     { if ($c.on) { [IslandFx.Hook]::Start() }; [IslandFx.Hook]::WinE = [bool]$c.on }
      'dlg'      { $script:dlgOn = [bool]$c.on; if (-not $script:dlgOn -and $script:dlg -ne [IntPtr]::Zero) { $script:dlg = [IntPtr]::Zero; $script:dlgKey = ''; Write-Json @{ type = 'dlg'; hwnd = 0 } } }
      'dlggo'    { $res.done = [IslandFx.Dlg]::Go([IntPtr][int64]$c.hwnd, [string]$c.path) }
      'drives'   { $res.list = @(Get-Drives) }
      'phones'   { $res.list = @(Get-Phones) }
      'mtplist'  { $res.list = @(List-Mtp @($c.segs)) }
      'mtpget'   { Mtp-Get @($c.segs) @($c.names) ([string]$c.dest) }
      'mtpput'   { Mtp-Put @($c.segs) @($c.paths) }
      'restore'  { $res.count = Restore-Items @($c.paths) }
      'clipset'  { Set-FileClip @($c.paths) ([bool]$c.cut) }
      'clipget'  { $r = Get-FileClip; $res.paths = @($r.paths); $res.cut = $r.cut }
      'props'    { $res.done = [IslandFx.Props]::Show([string]$c.path) }
      'takeover' { $script:takeOn = [bool]$c.on; $script:cabKey = [IslandFx.Cab]::Fg(); $script:cabWait = @{} }
      'netview'  { $res.list = @(Net-View ([string]$c.server)) }
    }
  } catch { $res.ok = $false; $res.error = $_.Exception.Message }

  return $res
}

# Commande unique (copies avec le téléphone : longues, dans un processus à part)
if ($Run) {
  $c = $Run | ConvertFrom-Json
  Write-Json (Do-Cmd $c)
  exit 0
}

# ---------- Boucle : commandes (une ligne JSON) + surveillance des fenêtres « Enregistrer sous » ----------
Write-Json @{ type = 'ready' }
$stdin = [Console]::In
$pending = $stdin.ReadLineAsync()
$dlgOn = $false
$takeOn = $false
$cabSeen = @{}
$cabWait = @{}
$cabKey = ''
$cabErr = ''
# Chemin d'une fenêtre de l'Explorateur (elle met un instant à connaître son dossier)
function Cab-Path([long]$h) {
  for ($i = 0; $i -lt 12; $i++) {
    foreach ($w in $shell.Windows()) {
      try { if ([long]$w.HWND -eq $h) { $p = [string]$w.Document.Folder.Self.Path; if ($p) { return @{ path = $p; win = $w } } } } catch { }
    }
    Start-Sleep -Milliseconds 120
  }
  return $null
}
$dlg = [IntPtr]::Zero
$dlgKey = ''
$tick = 0
while ($true) {
  if ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { break }
    $pending = $stdin.ReadLineAsync()
    $c = $null; try { $c = $line | ConvertFrom-Json } catch { }
    if ($c) {
      Write-Json (Do-Cmd $c)
    }
    continue
  }

  # Fenêtre « Ouvrir / Enregistrer sous » au premier plan ?
  if ($dlgOn) {
    try {
      if ($dlg -ne [IntPtr]::Zero) {
        $r = New-Object IslandFx.Dlg+RECT
        $fgPid = [IslandFx.Dlg]::FgPid()
        $alive = [IslandFx.Dlg]::Rect($dlg, [ref]$r)
        $info = [IslandFx.Dlg]::Info($ParentPid)
        if ($info -and -not $info.StartsWith("$($dlg.ToInt64())|")) { $alive = $false }
        if (-not $alive -or (-not $info -and $fgPid -ne $ParentPid)) {
          $dlg = [IntPtr]::Zero; $dlgKey = ''
          Write-Json @{ type = 'dlg'; hwnd = 0 }
        } else {
          $k = "$($r.l),$($r.t),$($r.r),$($r.b)"
          if ($k -ne $dlgKey) { $dlgKey = $k; Write-Json @{ type = 'dlg'; hwnd = $dlg.ToInt64(); l = $r.l; t = $r.t; r = $r.r; b = $r.b } }
        }
      }
      if ($dlg -eq [IntPtr]::Zero) {
        $info = [IslandFx.Dlg]::Info($ParentPid)
        if ($info) {
          $p = $info.Split('|')
          $dlg = [IntPtr][int64]$p[0]; $dlgKey = "$($p[1]),$($p[2]),$($p[3]),$($p[4])"
          Write-Json @{ type = 'dlg'; hwnd = [int64]$p[0]; l = [int]$p[1]; t = [int]$p[2]; r = [int]$p[3]; b = [int]$p[4]; title = $p[5] }
        }
      }
    } catch { }
  }

  # Une fenêtre de l'Explorateur passe au premier plan (« Ouvrir l'emplacement » d'un navigateur, Ce PC…) :
  # on lit son dossier et le fichier sélectionné, on ferme cet onglet, et Fichiers Island s'ouvre à la place
  if ($takeOn) {
    try {
      $fgInfo = [IslandFx.Cab]::Fg()
      if (-not $fgInfo) { $cabKey = '' }
      elseif ($fgInfo -ne $cabKey) {
        $parts = $fgInfo.Split('|', 2); $h = [long]$parts[0]; $title = $parts[1]
        if (-not $cabWait.ContainsKey($fgInfo)) { $cabWait[$fgInfo] = Get-Date; Write-Json @{ type = 'log'; msg = "Explorateur au premier plan : $title" } }
        # l'onglet affiché : celui dont le nom ouvre le titre de la fenêtre
        $tabs = @(); foreach ($w in $shell.Windows()) { try { if ([long]$w.HWND -eq $h) { $tabs += $w } } catch { } }
        $w = $null
        if ($tabs.Count -eq 1) { $w = $tabs[0] }
        else { foreach ($x in $tabs) { try { $n = [string]$x.LocationName; if ($n -and $title.StartsWith($n)) { $w = $x; break } } catch { } } }
        if (-not $w -and $tabs.Count -gt 0) { $w = $tabs[$tabs.Count - 1] }
        $p = ''
        if ($w) { try { $p = [string]$w.Document.Folder.Self.Path } catch { } }
        if (-not $p) {
          # pas encore prêt : on réessaie au tour suivant (au plus 5 s)
          if (((Get-Date) - $cabWait[$fgInfo]).TotalSeconds -ge 5) { $cabKey = $fgInfo; $cabWait.Remove($fgInfo); Write-Json @{ type = 'log'; msg = "Explorateur : dossier illisible ($($tabs.Count) onglet(s)), laissé tel quel" } }
        } else {
          $cabKey = $fgInfo; $cabWait.Remove($fgInfo)
          $sel = ''
          for ($i = 0; $i -lt 6 -and -not $sel; $i++) {
            try { $it = $w.Document.SelectedItems(); if ($it.Count -gt 0) { $sel = [string]$it.Item(0).Path } } catch { }
            if (-not $sel) { Start-Sleep -Milliseconds 100 }
          }
          $target = $null
          if ($p -match '^[A-Za-z]:\\' -or $p -match '^\\\\') { $target = $p }
          elseif ($p -match '20D04FE0-3AEA-1069-A2D8-08002B30309D') { $target = 'island:pc' }
          elseif ($p -match 'F874310E-B6B7-47DC-BC84-B9E6B38F5903|679F85CB-0220-4080-B29B-5540CC05AAB6') { $target = 'island:home' }
          elseif ($p -match 'F02C1A0D-BE21-4350-88B0-7367FC96EF3C') { $target = 'island:network' }
          if (-not $target) { Write-Json @{ type = 'log'; msg = "Explorateur laissé à Windows : $p" } }
          else {
            try { $w.Quit() } catch { Write-Json @{ type = 'log'; msg = "fermeture impossible : $($_.Exception.Message)" } }
            $cabKey = ''
            $ev = @{ type = 'explorer'; path = $target }
            if ($sel -and ($sel -match '^[A-Za-z]:\\' -or $sel -match '^\\\\')) { $ev.select = $sel }
            Write-Json $ev
          }
        }
      }
    } catch {
      $em = $_.Exception.Message
      if ($em -ne $cabErr) { $cabErr = $em; Write-Json @{ type = 'log'; msg = "remplacement de l'Explorateur : $em" } }
    }
  }

  $tick++
  if ($tick -ge 20) {
    $tick = 0
    if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  }
  try { [void]$pending.Wait(250) } catch { Start-Sleep -Milliseconds 250 }
}
