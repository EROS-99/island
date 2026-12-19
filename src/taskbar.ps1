# Pont entre le dock Island et Windows :
# - liste des fenêtres ouvertes (titre, programme, active, réduite)
# - commandes : activer / réduire / fermer une fenêtre, ouvrir le menu Démarrer,
#   masquer automatiquement la barre des tâches de Windows (et la remettre comme avant)
# Une ligne JSON par événement sur la sortie, une commande JSON par ligne en entrée.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -Language CSharp -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace IslandDock {
  // ---------- Volume du son (Core Audio de Windows) ----------
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevelScalar(float level, Guid ctx);
    int j();
    int GetMasterVolumeLevelScalar(out float level);
    int k(); int l(); int m(); int n();
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid ctx);
    int GetMute(out bool mute);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { int Activate(ref Guid id, int clsCtx, int p, out IAudioEndpointVolume v); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

  public static class Audio {
    static IAudioEndpointVolume vol;
    // Relit la sortie audio par défaut (écouteurs branchés, AirPods…)
    public static void Refresh() {
      try {
        var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
        IMMDevice dev;
        if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) { vol = null; return; }
        var id = typeof(IAudioEndpointVolume).GUID;
        IAudioEndpointVolume v;
        vol = dev.Activate(ref id, 23, 0, out v) == 0 ? v : null;
      } catch { vol = null; }
    }
    public static int Level() {
      if (vol == null) Refresh();
      float l; if (vol == null || vol.GetMasterVolumeLevelScalar(out l) != 0) return -1;
      return (int)Math.Round(l * 100);
    }
    public static bool Muted() { bool m = false; if (vol != null) vol.GetMute(out m); return m; }
    public static void SetLevel(int pct) {
      if (vol == null) Refresh();
      if (vol == null) return;
      vol.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, Guid.Empty);
      if (pct > 0) vol.SetMute(false, Guid.Empty);
    }
    public static void ToggleMute() { if (vol == null) Refresh(); if (vol != null) vol.SetMute(!Muted(), Guid.Empty); }
  }

  public class Win {
    public long hwnd; public string title; public string exe; public int pid;
    public bool minimized; public bool active;
    public string aumid;     // identifiant d'appli de Windows (sépare une appli web installée de son navigateur)
  }

  // ---------- Icônes en bonne qualité (comme le menu Démarrer), y compris applis du Store ----------
  [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx, cy; }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm); }

  public static class ShellImage {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

    // parsingName : un fichier, ou "shell:AppsFolder\<AppID>" pour une appli du menu Démarrer
    public static string Png(string parsingName, int size) {
      IntPtr hbm = IntPtr.Zero;
      try {
        var iid = typeof(IShellItemImageFactory).GUID;
        IShellItemImageFactory f;
        SHCreateItemFromParsingName(parsingName, IntPtr.Zero, ref iid, out f);
        var sz = new SIZE { cx = size, cy = size };
        if (f.GetImage(sz, 0x1 | 0x4, out hbm) != 0 || hbm == IntPtr.Zero) return "";   // BIGGERSIZEOK | ICONONLY
        using (var raw = Image.FromHbitmap(hbm)) {
          // Garde la transparence : on relit les pixels en ARGB
          var rect = new Rectangle(0, 0, raw.Width, raw.Height);
          var data = raw.LockBits(rect, ImageLockMode.ReadOnly, raw.PixelFormat);
          try {
            using (var argb = new Bitmap(data.Width, data.Height, data.Stride, PixelFormat.Format32bppArgb, data.Scan0))
            using (var copy = new Bitmap(argb))
            using (var ms = new MemoryStream()) { copy.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
          } finally { raw.UnlockBits(data); }
        }
      } catch { return ""; }
      finally { if (hbm != IntPtr.Zero) DeleteObject(hbm); }
    }
  }

  public static class Native {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int size);

    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)] public struct APPBARDATA {
      public int cbSize; public IntPtr hWnd; public uint uCallbackMessage; public uint uEdge; public RECT rc; public IntPtr lParam;
    }
    [DllImport("shell32.dll")] static extern IntPtr SHAppBarMessage(uint msg, ref APPBARDATA data);
    [DllImport("user32.dll")] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", EntryPoint = "GetClassLongPtr")] static extern IntPtr GetClassLongPtr(IntPtr h, int idx);

    // Icône d'une fenêtre (celle qu'affiche la barre Windows), en PNG base64
    public static string IconPng(long hwnd) {
      IntPtr h = new IntPtr(hwnd), ic;
      SendMessageTimeout(h, 0x7F, new IntPtr(1), IntPtr.Zero, 2, 150, out ic);          // WM_GETICON, ICON_BIG
      if (ic == IntPtr.Zero) SendMessageTimeout(h, 0x7F, new IntPtr(2), IntPtr.Zero, 2, 150, out ic);   // ICON_SMALL2
      if (ic == IntPtr.Zero) ic = GetClassLongPtr(h, -14);                                 // GCLP_HICON
      if (ic == IntPtr.Zero) return "";
      try {
        using (var bmp = Icon.FromHandle(ic).ToBitmap())
        using (var ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
      } catch { return ""; }
    }

    // Icône d'un fichier telle que l'affiche l'Explorateur (raccourcis, applis du Store, .exe…)
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEINFO {
      public IntPtr hIcon; public int iIcon; public uint attrs;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string name;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string type;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SHGetFileInfo(string path, uint attr, ref SHFILEINFO info, uint size, uint flags);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern uint ExtractIconEx(string file, int index, IntPtr[] large, IntPtr[] small, uint n);

    static string ToPng(IntPtr hIcon) {
      using (var bmp = Icon.FromHandle(hIcon).ToBitmap())
      using (var ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
    }

    // Icône n° index d'un .exe / .dll / .ico (sans flèche de raccourci)
    public static string ResourceIconPng(string path, int index) {
      var large = new IntPtr[1]; var small = new IntPtr[1];
      if (ExtractIconEx(path, index, large, small, 1) == 0 || large[0] == IntPtr.Zero) {
        if (small[0] != IntPtr.Zero) DestroyIcon(small[0]);
        return "";
      }
      try { return ToPng(large[0]); } catch { return ""; }
      finally { DestroyIcon(large[0]); if (small[0] != IntPtr.Zero) DestroyIcon(small[0]); }
    }

    public static string FileIconPng(string path) {
      var info = new SHFILEINFO();
      SHGetFileInfo(path, 0, ref info, (uint)Marshal.SizeOf(info), 0x100);   // SHGFI_ICON | SHGFI_LARGEICON
      if (info.hIcon == IntPtr.Zero) return "";
      try {
        using (var bmp = Icon.FromHandle(info.hIcon).ToBitmap())
        using (var ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); return Convert.ToBase64String(ms.ToArray()); }
      } catch { return ""; }
      finally { DestroyIcon(info.hIcon); }
    }

    // Barres des tâches de Windows (écran principal + autres écrans)
    static List<IntPtr> Trays() {
      var l = new List<IntPtr>();
      IntPtr t = FindWindow("Shell_TrayWnd", null);
      if (t != IntPtr.Zero) l.Add(t);
      IntPtr s = IntPtr.Zero;
      while ((s = FindWindowEx(IntPtr.Zero, s, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero) l.Add(s);
      return l;
    }
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int idx, int val);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);

    // Rend la barre Windows invisible (mais toujours là) : sert à ouvrir le panneau
    // des icônes cachées sans voir la barre apparaître
    public static void TrayTransparent(bool on) {
      foreach (var t in Trays()) {
        int ex = GetWindowLong(t, -20);
        if (on) {
          SetWindowLong(t, -20, ex | 0x80000);                  // WS_EX_LAYERED
          SetLayeredWindowAttributes(t, 0, 0, 2);               // opacité 0
        } else if ((ex & 0x80000) != 0) {
          SetLayeredWindowAttributes(t, 0, 255, 2);
          SetWindowLong(t, -20, ex & ~0x80000);
        }
      }
    }

    // Le panneau des icônes cachées est-il ouvert ? (Windows 11, puis Windows 10)
    public static bool OverflowOpen() {
      foreach (var cls in new[] { "TopLevelWindowForOverflowXamlIsland", "NotifyIconOverflowWindow" }) {
        IntPtr h = FindWindow(cls, null);
        if (h != IntPtr.Zero && IsWindowVisible(h)) return true;
      }
      return false;
    }

    public static bool TrayVisible() { foreach (var t in Trays()) if (IsWindowVisible(t)) return true; return false; }
    public static void ShowTray(bool show) { foreach (var t in Trays()) ShowWindow(t, show ? 5 : 0); }

    [DllImport("powrprof.dll")] static extern bool SetSuspendState(bool hibernate, bool force, bool wakeupEventsDisabled);
    public static void Sleep() { SetSuspendState(false, false, false); }

    // Raccourci clavier (ex. Windows + A)
    public static void Keys(byte[] vks) {
      foreach (var k in vks) keybd_event(k, 0, 0, UIntPtr.Zero);
      for (int i = vks.Length - 1; i >= 0; i--) keybd_event(vks[i], 0, 2, UIntPtr.Zero);
    }

    static string ExePath(int pid) {
      IntPtr p = OpenProcess(0x1000, false, pid);   // PROCESS_QUERY_LIMITED_INFORMATION
      if (p == IntPtr.Zero) return "";
      try { var sb = new StringBuilder(1024); int n = sb.Capacity; return QueryFullProcessImageName(p, 0, sb, ref n) ? sb.ToString() : ""; }
      finally { CloseHandle(p); }
    }

    // Applis du Microsoft Store : la vraie appli est une fenêtre enfant d'ApplicationFrameHost
    static int RealPid(IntPtr h, int framePid) {
      int found = framePid;
      EnumChildWindows(h, (c, l) => {
        int p; GetWindowThreadProcessId(c, out p);
        if (p != framePid) { found = p; return false; }
        return true;
      }, IntPtr.Zero);
      return found;
    }

    // Empreinte de la liste (pour n'envoyer que les changements) : calculée ici, bien plus vite qu'en PowerShell
    public static string Sig(List<Win> l) {
      var sb = new StringBuilder();
      foreach (var w in l) sb.Append(w.hwnd).Append('|').Append(w.aumid).Append('|').Append(w.title).Append('|').Append(w.minimized).Append('|').Append(w.active).Append('\n');
      return sb.ToString();
    }
    // Identifiant d'appli de la fenêtre (AppUserModelID) : c'est lui que Windows utilise pour grouper
    // les fenêtres dans la barre des tâches (ex. YouTube installé depuis Brave ≠ Brave)
    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropStoreW { [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, out PKEYW k); [PreserveSig] int GetValue(ref PKEYW k, out PVW v); }
    [StructLayout(LayoutKind.Sequential)] struct PKEYW { public Guid fmt; public int pid; }
    [StructLayout(LayoutKind.Sequential)] struct PVW { public ushort vt, r1, r2, r3; public IntPtr p, p2; }
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropStoreW st);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PVW v);
    static Dictionary<long, string> aumidCache = new Dictionary<long, string>();
    static string Aumid(IntPtr h) {
      string r;
      if (aumidCache.TryGetValue(h.ToInt64(), out r)) return r;
      r = "";
      try {
        Guid iid = typeof(IPropStoreW).GUID;
        IPropStoreW st;
        if (SHGetPropertyStoreForWindow(h, ref iid, out st) == 0 && st != null) {
          var k = new PKEYW(); k.fmt = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); k.pid = 5;
          PVW v;
          if (st.GetValue(ref k, out v) == 0) { if (v.vt == 31 && v.p != IntPtr.Zero) r = Marshal.PtrToStringUni(v.p) ?? ""; PropVariantClear(ref v); }
          Marshal.ReleaseComObject(st);
        }
      } catch { }
      if (r.Length > 0) aumidCache[h.ToInt64()] = r;   // Brave / Chrome le posent un peu après l'ouverture
      return r;
    }
    public static List<Win> List(int ignorePid) {
      var list = new List<Win>();
      IntPtr fg = GetForegroundWindow();
      EnumWindows((h, l) => {
        if (!IsWindowVisible(h)) return true;
        if (GetWindow(h, 4) != IntPtr.Zero) return true;                  // a un propriétaire (boîte de dialogue)
        int ex = GetWindowLong(h, -20);
        if ((ex & 0x80) != 0) return true;                                  // WS_EX_TOOLWINDOW
        int cloaked; DwmGetWindowAttribute(h, 14, out cloaked, 4);
        if (cloaked != 0) return true;                                      // fenêtre cachée par Windows
        var t = new StringBuilder(512); GetWindowText(h, t, 512);
        if (t.Length == 0) return true;
        var c = new StringBuilder(256); GetClassName(h, c, 256);
        string cls = c.ToString();
        if (cls == "Shell_TrayWnd" || cls == "Progman" || cls == "WorkerW" || cls == "Shell_SecondaryTrayWnd") return true;
        int pid; GetWindowThreadProcessId(h, out pid);
        string exe;
        if (pid == ignorePid) {
          // Fenêtres d'Island : seulement « Fichiers Island », rangées avec l'Explorateur dans le dock
          string tt = t.ToString();
          if (tt.EndsWith("Lecteur Island")) exe = ExePath(pid);   // lecteur de musique : sous l'icône d'Island
          else if (!tt.StartsWith("Fichiers Island")) return true;
          else exe = System.IO.Path.Combine(Environment.GetEnvironmentVariable("WINDIR") ?? @"C:\Windows", "explorer.exe");
        } else exe = ExePath(pid);
        if (exe.EndsWith("ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) {
          int real = RealPid(h, pid);
          if (real != pid) { pid = real; exe = ExePath(real); }
        }
        list.Add(new Win { hwnd = h.ToInt64(), title = t.ToString(), exe = exe, pid = pid, minimized = IsIconic(h), active = h == fg, aumid = Aumid(h) });
        return true;
      }, IntPtr.Zero);
      // Oublie les fenêtres fermées
      if (aumidCache.Count > list.Count + 40) {
        var keep = new Dictionary<long, string>();
        foreach (var w in list) { string a; if (aumidCache.TryGetValue(w.hwnd, out a)) keep[w.hwnd] = a; }
        aumidCache = keep;
      }
      return list;
    }

    public static void Activate(long hwnd) {
      IntPtr h = new IntPtr(hwnd);
      if (IsIconic(h)) ShowWindow(h, 9);                                   // SW_RESTORE
      // Astuce classique : un appui sur Alt autorise le changement de fenêtre active
      keybd_event(0x12, 0, 0, UIntPtr.Zero);
      SetForegroundWindow(h);
      keybd_event(0x12, 0, 2, UIntPtr.Zero);
    }
    public static void Minimize(long hwnd) { ShowWindow(new IntPtr(hwnd), 6); }
    public static void Close(long hwnd) { PostMessage(new IntPtr(hwnd), 0x0010, IntPtr.Zero, IntPtr.Zero); }

    public static void StartMenu() {
      keybd_event(0x5B, 0, 0, UIntPtr.Zero);   // touche Windows
      keybd_event(0x5B, 0, 2, UIntPtr.Zero);
    }

    // Le dock déclaré comme "barre" auprès de Windows : sa place est réservée en bas de l'écran,
    // les fenêtres agrandies s'arrêtent au-dessus (même technique que la barre des tâches)
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
    public static void AppBarSet(long hwnd, int height) {
      var d = new APPBARDATA(); d.cbSize = Marshal.SizeOf(d);
      d.hWnd = new IntPtr(hwnd); d.uCallbackMessage = 0x8001;
      SHAppBarMessage(0, ref d);                              // ABM_NEW (sans effet si déjà déclaré)
      int sw = GetSystemMetrics(0), sh = GetSystemMetrics(1);
      d.uEdge = 3;                                            // ABE_BOTTOM
      d.rc.l = 0; d.rc.r = sw; d.rc.t = sh - height; d.rc.b = sh;
      SHAppBarMessage(2, ref d);                              // ABM_QUERYPOS
      d.rc.t = d.rc.b - height;
      SHAppBarMessage(3, ref d);                              // ABM_SETPOS
    }
    // Zone de travail (là où les fenêtres agrandies s'arrêtent) réglée directement, en pixels réels.
    // Contrairement à une « AppBar », rien ne reste réservé ni ne s'empile si Island est fermé de force.
    [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")] static extern bool SPI(uint a, uint b, ref RECT r, uint f);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    static IntPtr DpiAware() { try { return SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { return IntPtr.Zero; } }   // PER_MONITOR_AWARE_V2
    static void DpiBack(IntPtr old) { try { if (old != IntPtr.Zero) SetThreadDpiAwarenessContext(old); } catch { } }
    public static string WorkArea() {
      IntPtr old = DpiAware();
      var r = new RECT(); SPI(0x30, 0, ref r, 0);                     // SPI_GETWORKAREA
      DpiBack(old);
      return r.l + "," + r.t + "," + r.r + "," + r.b;
    }
    public static string SetWorkArea(int l, int t, int rr, int b) {
      IntPtr old = DpiAware();
      var r = new RECT(); r.l = l; r.t = t; r.r = rr; r.b = b;
      SPI(0x2F, 0, ref r, 2);                                          // SPI_SETWORKAREA + prévenir les fenêtres
      var cur = new RECT(); SPI(0x30, 0, ref cur, 0);
      DpiBack(old);
      return cur.l + "," + cur.t + "," + cur.r + "," + cur.b;
    }
    // Remet la zone de travail normale : tout l'écran, moins la barre Windows si elle est visible en bas
    public static string ResetWorkArea(int l, int t, int rr, int b) {
      IntPtr old = DpiAware();
      IntPtr tray = FindWindow("Shell_TrayWnd", null);
      RECT tr;
      int bottom = b;
      if (tray != IntPtr.Zero && IsWindowVisible(tray) && GetAutoHide() == 0 && GetWindowRect(tray, out tr) && tr.t > t + (b - t) / 2) bottom = tr.t;
      DpiBack(old);
      return SetWorkArea(l, t, rr, bottom);
    }
    // AppBar v2 : réserve exactement `heightPx` pixels réels en bas de l'écran où se trouve le dock.
    // Les mesures viennent de Windows (moniteur du dock, en pixels réels, mise à l'échelle comprise).
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
    public static string Monitor(long hwnd) {
      IntPtr old = DpiAware();
      var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(mi);
      GetMonitorInfo(MonitorFromWindow(new IntPtr(hwnd), 1), ref mi);
      DpiBack(old);
      return mi.rcMonitor.l + "," + mi.rcMonitor.t + "," + mi.rcMonitor.r + "," + mi.rcMonitor.b + "|" + mi.rcWork.l + "," + mi.rcWork.t + "," + mi.rcWork.r + "," + mi.rcWork.b;
    }
    public static string AppBarSet2(long hwnd, int heightPx) {
      IntPtr old = DpiAware();
      var d = new APPBARDATA(); d.cbSize = Marshal.SizeOf(d);
      d.hWnd = new IntPtr(hwnd); d.uCallbackMessage = 0x8001;
      SHAppBarMessage(1, ref d);                              // ABM_REMOVE (repart de zéro, jamais de doublon)
      SHAppBarMessage(0, ref d);                              // ABM_NEW
      var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(mi);
      GetMonitorInfo(MonitorFromWindow(d.hWnd, 1), ref mi);
      d.uEdge = 3;                                            // ABE_BOTTOM
      d.rc = mi.rcMonitor; d.rc.t = mi.rcMonitor.b - heightPx;
      SHAppBarMessage(2, ref d);                              // ABM_QUERYPOS
      d.rc.t = d.rc.b - heightPx;
      SHAppBarMessage(3, ref d);                              // ABM_SETPOS
      var after = new MONITORINFO(); after.cbSize = Marshal.SizeOf(after);
      GetMonitorInfo(MonitorFromWindow(d.hWnd, 1), ref after);
      DpiBack(old);
      return "écran " + mi.rcMonitor.l + "," + mi.rcMonitor.t + "," + mi.rcMonitor.r + "," + mi.rcMonitor.b +
             " · réservé " + heightPx + " px · zone de travail " + after.rcWork.l + "," + after.rcWork.t + "," + after.rcWork.r + "," + after.rcWork.b;
    }
    public static void AppBarRemoveAware(long hwnd) {
      IntPtr old = DpiAware();
      AppBarRemove(hwnd);
      DpiBack(old);
    }
    // Économie d'énergie (économiseur de batterie) activée ?
    [StructLayout(LayoutKind.Sequential)] struct SPS { public byte ac, flag, percent, saver; public int life, full; }
    [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out SPS s);
    public static int Saver() { SPS s; if (!GetSystemPowerStatus(out s)) return -1; return s.saver == 1 ? 1 : 0; }
    // Prévenir Windows et les applis que le thème clair / sombre a changé
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
    public static void ThemeChanged() { IntPtr r; SendMessageTimeout(new IntPtr(0xFFFF), 0x1A, IntPtr.Zero, "ImmersiveColorSet", 2, 1500, out r); }
    public static void AppBarRemove(long hwnd) {
      var d = new APPBARDATA(); d.cbSize = Marshal.SizeOf(d);
      d.hWnd = new IntPtr(hwnd);
      SHAppBarMessage(1, ref d);                              // ABM_REMOVE
    }

    // Masquage automatique de la barre des tâches de Windows
    public static int GetAutoHide() {
      var d = new APPBARDATA(); d.cbSize = Marshal.SizeOf(d);
      return (int)SHAppBarMessage(4, ref d);   // ABM_GETSTATE : 1 = masquage auto
    }
    public static void SetAutoHide(bool on) {
      var d = new APPBARDATA(); d.cbSize = Marshal.SizeOf(d);
      d.hWnd = FindWindow("Shell_TrayWnd", null);
      d.lParam = new IntPtr(on ? 1 : 2);       // ABS_AUTOHIDE / ABS_ALWAYSONTOP
      SHAppBarMessage(10, ref d);              // ABM_SETSTATE
    }
  }

  // =====================================================================
  //  Fil d'affichage d'Island côté Windows : effet Génie + aperçus des fenêtres.
  //  Les deux utilisent les vignettes en direct de Windows (DWM), celles de la barre
  //  des tâches : elles marchent aussi pour les fenêtres réduites.
  // =====================================================================
  public static class Ui {
    [StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint msg; public IntPtr w, l; public uint time; public PT pt; }
    [StructLayout(LayoutKind.Sequential)] struct WPL { public int length, flags, showCmd; public PT min, max; public R normal; }
    [StructLayout(LayoutKind.Sequential)] struct MI { public int cbSize; public R mon, work; public uint flags; }
    [StructLayout(LayoutKind.Sequential)] struct TP { public uint flags; public R dst, src; public byte opacity; public int visible, clientOnly; }
    [StructLayout(LayoutKind.Sequential)] struct MARGINS { public int l, r, t, b; }
    [StructLayout(LayoutKind.Sequential)] struct SZ { public int cx, cy; }
    [StructLayout(LayoutKind.Sequential)] struct ANIM { public int cbSize, minAnimate; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct WC {
      public int cbSize; public uint style; public IntPtr proc; public int clsExtra, wndExtra;
      public IntPtr inst, icon, cursor, bg; public string menu, cls; public IntPtr iconSm;
    }
    delegate IntPtr WndProcD(IntPtr h, uint m, IntPtr w, IntPtr l);
    delegate void EvProcD(IntPtr hook, uint ev, IntPtr h, int obj, int child, uint thread, uint time);

    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint a, uint b, IntPtr mod, EvProcD fn, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
    [DllImport("user32.dll")] static extern bool PeekMessage(out MSG m, IntPtr h, uint a, uint b, uint remove);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint tid, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassEx(ref WC wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(uint ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref WPL p);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref R r, uint f);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MI mi);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr inst, int id);
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref ANIM p, uint f);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("gdi32.dll")] static extern IntPtr GetStockObject(int i);
    [DllImport("dwmapi.dll")] static extern int DwmRegisterThumbnail(IntPtr dest, IntPtr src, out IntPtr thumb);
    [DllImport("dwmapi.dll")] static extern int DwmUnregisterThumbnail(IntPtr thumb);
    [DllImport("dwmapi.dll")] static extern int DwmUpdateThumbnailProperties(IntPtr thumb, ref TP p);
    [DllImport("dwmapi.dll")] static extern int DwmQueryThumbnailSourceSize(IntPtr thumb, out SZ s);
    [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref MARGINS m);
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint p);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint p);

    const string CLS = "IslandDockUi";
    const uint EX = 0x08000000 | 0x80 | 0x8;     // pas d'activation · pas dans la barre · toujours au-dessus
    const uint POPUP = 0x80000000;
    static readonly IntPtr TOPMOST = new IntPtr(-1);

    static System.Threading.Thread th;
    static uint tid;
    static IntPtr hInst, hook;
    static int parentPid, ownPid;
    static WndProcD wndProc = WndProc;           // gardés en mémoire
    static EvProcD evProc = OnEvent;
    static readonly System.Collections.Concurrent.ConcurrentQueue<Action> queue = new System.Collections.Concurrent.ConcurrentQueue<Action>();

    static void Emit(string json) {
      System.Threading.ThreadPool.QueueUserWorkItem(_ => { try { lock (Console.Out) { Console.Out.WriteLine(json); Console.Out.Flush(); } } catch { } });
    }
    static void Err(Exception e) { Emit("{\"type\":\"error\",\"message\":\"affichage : " + e.Message.Replace("\\", "/").Replace("\"", "'") + "\"}"); }

    public static void Start(int ignorePid) {
      if (th != null) return;
      parentPid = ignorePid;
      ownPid = System.Diagnostics.Process.GetCurrentProcess().Id;
      var ready = new System.Threading.ManualResetEvent(false);
      th = new System.Threading.Thread(() => {
        try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }   // pixels réels, sur chaque écran
        tid = GetCurrentThreadId();
        hInst = GetModuleHandle(null);
        MSG m;
        PeekMessage(out m, IntPtr.Zero, 0, 0, 0);                         // crée la file de messages
        var wc = new WC();
        wc.cbSize = Marshal.SizeOf(typeof(WC));
        wc.proc = Marshal.GetFunctionPointerForDelegate(wndProc);
        wc.inst = hInst; wc.bg = GetStockObject(4); wc.cursor = LoadCursor(IntPtr.Zero, 32512); wc.cls = CLS;
        RegisterClassEx(ref wc);
        hook = SetWinEventHook(0x16, 0x17, IntPtr.Zero, evProc, 0, 0, 0);   // réduction : début / fin
        ready.Set();
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {
          if (m.h == IntPtr.Zero && m.msg == 0x8001) {
            Action a;
            while (queue.TryDequeue(out a)) { try { a(); } catch (Exception e) { Err(e); } }
            continue;
          }
          TranslateMessage(ref m); DispatchMessage(ref m);
        }
      });
      th.IsBackground = true;
      th.SetApartmentState(System.Threading.ApartmentState.STA);
      th.Start();
      ready.WaitOne(3000);
    }
    static void Post(Action a) { queue.Enqueue(a); PostThreadMessage(tid, 0x8001, IntPtr.Zero, IntPtr.Zero); }

    static IntPtr NewOverlay(int x, int y, int w, int h) {
      IntPtr ov = CreateWindowEx(EX, CLS, "", POPUP, x, y, Math.Max(1, w), Math.Max(1, h), IntPtr.Zero, IntPtr.Zero, hInst, IntPtr.Zero);
      if (ov == IntPtr.Zero) return ov;
      var mg = new MARGINS(); mg.l = mg.r = mg.t = mg.b = -1;
      DwmExtendFrameIntoClientArea(ov, ref mg);                          // fond transparent
      return ov;
    }
    static void Front(IntPtr ov) { ShowWindow(ov, 4); SetWindowPos(ov, TOPMOST, 0, 0, 0, 0, 0x13); }

    static Dictionary<IntPtr, long> pvMap = new Dictionary<IntPtr, long>();
    static IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l) {
      if (m == 0x21) return new IntPtr(3);                                 // WM_MOUSEACTIVATE : ne pas prendre le focus
      long src;
      if (m == 0x202 && pvMap.TryGetValue(h, out src)) Emit("{\"type\":\"thumbclick\",\"hwnd\":" + src + "}");
      if (m == 0x208 && pvMap.TryGetValue(h, out src)) Emit("{\"type\":\"thumbclose\",\"hwnd\":" + src + "}");
      return DefWindowProc(h, m, w, l);
    }

    // ------------------------- Aperçus au survol -------------------------
    static List<IntPtr> pvWins = new List<IntPtr>();
    static List<IntPtr> pvThumbs = new List<IntPtr>();
    // d = [fenêtre, gauche, haut, droite, bas] × n, en pixels réels
    public static void Preview(long[] d) { long[] copy = d == null ? new long[0] : (long[])d.Clone(); Post(() => ShowPreview(copy)); }
    static void ClearPreview() {
      foreach (var t in pvThumbs) DwmUnregisterThumbnail(t);
      foreach (var w in pvWins) DestroyWindow(w);
      pvThumbs.Clear(); pvWins.Clear(); pvMap.Clear();
    }
    static void ShowPreview(long[] d) {
      ClearPreview();
      for (int i = 0; i + 4 < d.Length; i += 5) {
        IntPtr src = new IntPtr(d[i]);
        if (!IsWindow(src)) continue;
        int x = (int)d[i + 1], y = (int)d[i + 2], w = (int)(d[i + 3] - d[i + 1]), h = (int)(d[i + 4] - d[i + 2]);
        if (w < 8 || h < 8) continue;
        IntPtr ov = NewOverlay(x, y, w, h);
        if (ov == IntPtr.Zero) continue;
        IntPtr tb;
        if (DwmRegisterThumbnail(ov, src, out tb) != 0) { DestroyWindow(ov); continue; }
        SZ sz; DwmQueryThumbnailSourceSize(tb, out sz);
        if (sz.cx <= 0 || sz.cy <= 0) { DwmUnregisterThumbnail(tb); DestroyWindow(ov); continue; }
        double k = Math.Min(w / (double)sz.cx, h / (double)sz.cy);
        int dw = (int)(sz.cx * k), dh = (int)(sz.cy * k);
        var p = new TP();
        p.flags = 1 | 4 | 8 | 0x10;
        p.dst.l = (w - dw) / 2; p.dst.t = (h - dh) / 2; p.dst.r = p.dst.l + dw; p.dst.b = p.dst.t + dh;
        p.opacity = 255; p.visible = 1; p.clientOnly = 0;
        DwmUpdateThumbnailProperties(tb, ref p);
        Front(ov);
        pvWins.Add(ov); pvThumbs.Add(tb); pvMap[ov] = d[i];
      }
    }

    // ------------------------------ Génie --------------------------------
    public static volatile bool GenieOn = false;
    static int origAnim = -1;
    static readonly object lk = new object();
    static Dictionary<long, R> targets = new Dictionary<long, R>();
    static R fallback;
    // Les réductions de Windows sont coupées (sinon deux animations) et remises en quittant
    public static void SetGenie(bool on) {
      var a = new ANIM(); a.cbSize = 8;
      if (on) {
        if (origAnim < 0) { SystemParametersInfo(0x48, 8, ref a, 0); origAnim = a.minAnimate; }
        a.minAnimate = 0; SystemParametersInfo(0x49, 8, ref a, 2);
      } else if (origAnim >= 0) {
        a.minAnimate = origAnim; SystemParametersInfo(0x49, 8, ref a, 2); origAnim = -1;
      }
      GenieOn = on;
    }
    // d = [fenêtre, gauche, haut, droite, bas] × n : l'icône du dock de chaque fenêtre
    public static void SetTargets(long[] d, long[] fb) {
      lock (lk) {
        targets.Clear();
        if (d != null) for (int i = 0; i + 4 < d.Length; i += 5) { var r = new R(); r.l = (int)d[i + 1]; r.t = (int)d[i + 2]; r.r = (int)d[i + 3]; r.b = (int)d[i + 4]; targets[d[i]] = r; }
        if (fb != null && fb.Length == 4) { fallback.l = (int)fb[0]; fallback.t = (int)fb[1]; fallback.r = (int)fb[2]; fallback.b = (int)fb[3]; }
      }
    }
    static bool TargetFor(IntPtr h, out R r) {
      lock (lk) {
        if (targets.TryGetValue(h.ToInt64(), out r)) return true;
        r = fallback; return fallback.r > fallback.l;
      }
    }
    static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }

    static uint lastEv; static int burst;
    static void OnEvent(IntPtr hk, uint ev, IntPtr h, int obj, int child, uint thread, uint time) {
      if (!GenieOn || obj != 0 || h == IntPtr.Zero) return;
      if (time - lastEv < 220) burst++; else burst = 0;               // « tout réduire » : pas d'animation
      lastEv = time;
      if (burst >= 2) return;
      if (GetAncestor(h, 2) != h) return;
      int pid; GetWindowThreadProcessId(h, out pid);
      if (pid == parentPid || pid == ownPid) return;
      string cls = Cls(h);
      if (cls == "Shell_TrayWnd" || cls == "Progman" || cls == "WorkerW") return;
      R icon;
      if (!TargetFor(h, out icon)) return;
      try {
        // Effet « Glisser » : léger, une seule image ; la réouverture reste instantanée
        if (ev == 0x16) { R w = NormalRect(h); if (w.r - w.l >= 80 && w.b - w.t >= 60) Glide(h, w, icon); }
      } catch (Exception e) { Err(e); }
    }
    // Position de la fenêtre juste avant sa réduction (agrandie : toute la zone de travail)
    static R NormalRect(IntPtr h) {
      var wp = new WPL(); wp.length = Marshal.SizeOf(typeof(WPL));
      GetWindowPlacement(h, ref wp);
      R r = wp.normal;
      var mi = new MI(); mi.cbSize = Marshal.SizeOf(typeof(MI));
      GetMonitorInfo(MonitorFromRect(ref r, 2), ref mi);
      int ox = mi.work.l - mi.mon.l, oy = mi.work.t - mi.mon.t;
      r.l += ox; r.r += ox; r.t += oy; r.b += oy;
      if ((wp.flags & 2) != 0) r = mi.work;                               // était agrandie
      return r;
    }
    // Rouvrir : la fenêtre (déjà rouverte par Windows) est mise hors de vue le temps de l'animation
    static void RestoreAnim(IntPtr h, R icon, string cls) {
      if (cls == "ApplicationFrameWindow" || cls.StartsWith("Windows.UI.Core")) return;
      R w;
      if (!GetWindowRect(h, out w) || w.r - w.l < 80 || w.b - w.t < 60) return;
      var mi = new MI(); mi.cbSize = Marshal.SizeOf(typeof(MI));
      GetMonitorInfo(MonitorFromWindow(h, 2), ref mi);
      const uint F = 0x0001 | 0x0004 | 0x0010 | 0x0200 | 0x4000;        // garder taille, ordre, focus · sans attendre l'appli
      bool moved = SetWindowPos(h, IntPtr.Zero, w.l, mi.mon.b + 200, 0, 0, F);
      try { Animate(h, w, icon, true, () => { if (moved) { SetWindowPos(h, IntPtr.Zero, w.l, w.t, 0, 0, F); moved = false; } }); }
      finally { if (moved) SetWindowPos(h, IntPtr.Zero, w.l, w.t, 0, 0, F); }
    }

    static double Cl(double x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
    static double Sm(double x) { x = Cl(x); return x * x * (3 - 2 * x); }
    static double Lerp(double a, double b, double t) { return a + (b - a) * t; }

    // L'animation : la fenêtre découpée en bandes horizontales, chacune déformée vers l'icône
    static void Animate(IntPtr src, R w, R icon, bool reverse, Action beforeEnd) {
      var cur = System.Threading.Thread.CurrentThread;
      var prio = cur.Priority;
      IntPtr ov = IntPtr.Zero;
      IntPtr[] th = null;
      timeBeginPeriod(1);
      try {
        cur.Priority = System.Threading.ThreadPriority.Highest;      // pas d'image sautée
        // Taille réelle de la vignette (bordures invisibles de Windows comprises) : on part
        // exactement de la fenêtre telle qu'elle était, sans petit saut au début
        IntPtr probeWin = NewOverlay(-32000, -32000, 1, 1);
        if (probeWin == IntPtr.Zero) return;
        IntPtr probe;
        SZ sz = new SZ();
        if (DwmRegisterThumbnail(probeWin, src, out probe) == 0) { DwmQueryThumbnailSourceSize(probe, out sz); DwmUnregisterThumbnail(probe); }
        DestroyWindow(probeWin);
        if (sz.cx <= 0 || sz.cy <= 0) return;
        int dx = sz.cx - (w.r - w.l), dy = sz.cy - (w.b - w.t);
        if (Math.Abs(dx) <= 40 && Math.Abs(dy) <= 40) { w.l -= dx / 2; w.r = w.l + sz.cx; w.t -= dy / 2; w.b = w.t + sz.cy; }

        R u;
        u.l = Math.Min(w.l, icon.l) - 4; u.t = Math.Min(w.t, icon.t) - 4;
        u.r = Math.Max(w.r, icon.r) + 4; u.b = Math.Max(w.b, icon.b) + 4;
        ov = NewOverlay(u.l, u.t, u.r - u.l, u.b - u.t);
        if (ov == IntPtr.Zero) return;
        // Plus la fenêtre est haute, plus il y a de bandes : la courbe reste lisse
        int N = Math.Max(28, Math.Min(72, (w.b - w.t) / 14));
        th = new IntPtr[N];
        for (int i = 0; i < N; i++) if (DwmRegisterThumbnail(ov, src, out th[i]) != 0) return;
        var last = new R[N];
        var vis = new int[N];
        for (int i = 0; i < N; i++) vis[i] = -1;
        Frame(th, sz, w, icon, u, reverse ? 1 : 0, last, vis);
        Front(ov);
        var sw = System.Diagnostics.Stopwatch.StartNew();
        double dur = reverse ? 380 : 460;
        while (true) {
          double p = Math.Min(1, sw.Elapsed.TotalMilliseconds / dur);
          Frame(th, sz, w, icon, u, reverse ? 1 - p : p, last, vis);
          DwmFlush();                                                   // une image par rafraîchissement de l'écran
          if (p >= 1) break;
        }
        if (beforeEnd != null) { beforeEnd(); beforeEnd = null; DwmFlush(); }
      } finally {
        if (beforeEnd != null) beforeEnd();
        if (th != null) foreach (var t in th) if (t != IntPtr.Zero) DwmUnregisterThumbnail(t);
        if (ov != IntPtr.Zero) DestroyWindow(ov);
        cur.Priority = prio;
        timeEndPeriod(1);
      }
    }
    // La fenêtre rétrécit en glissant vers son icône et s'efface (~0,25 s, une seule vignette)
    static void Glide(IntPtr src, R w, R icon) {
      R u;
      u.l = Math.Min(w.l, icon.l) - 2; u.t = Math.Min(w.t, icon.t) - 2;
      u.r = Math.Max(w.r, icon.r) + 2; u.b = Math.Max(w.b, icon.b) + 2;
      IntPtr ov = NewOverlay(u.l, u.t, u.r - u.l, u.b - u.t);
      if (ov == IntPtr.Zero) return;
      IntPtr tb = IntPtr.Zero;
      timeBeginPeriod(1);
      try {
        if (DwmRegisterThumbnail(ov, src, out tb) != 0) return;
        SZ sz; DwmQueryThumbnailSourceSize(tb, out sz);
        if (sz.cx > 0 && sz.cy > 0) {
          int dx = sz.cx - (w.r - w.l), dy = sz.cy - (w.b - w.t);
          if (Math.Abs(dx) <= 40 && Math.Abs(dy) <= 40) { w.l -= dx / 2; w.r = w.l + sz.cx; w.t -= dy / 2; w.b = w.t + sz.cy; }
        }
        // Arrivée : petite vignette posée sur l'icône (mêmes proportions que la fenêtre)
        double ww = w.r - w.l, wh = w.b - w.t;
        double ih = Math.Max(14, (icon.b - icon.t) * 0.9), iw = ih * ww / Math.Max(1, wh);
        double cx = (icon.l + icon.r) / 2.0, cy = (icon.t + icon.b) / 2.0;
        var sw = System.Diagnostics.Stopwatch.StartNew();
        const double dur = 240;
        bool shown = false;
        while (true) {
          double p = Math.Min(1, sw.Elapsed.TotalMilliseconds / dur);
          double e = p * p * (3 - 2 * p);                       // départ et arrivée en douceur
          double l = Lerp(w.l, cx - iw / 2, e), t = Lerp(w.t, cy - ih / 2, e);
          double r = Lerp(w.r, cx + iw / 2, e), b = Lerp(w.b, cy + ih / 2, e);
          var tp = new TP();
          tp.flags = 1 | 4 | 8 | 0x10;
          tp.dst.l = (int)Math.Round(l - u.l); tp.dst.t = (int)Math.Round(t - u.t);
          tp.dst.r = Math.Max(tp.dst.l + 1, (int)Math.Round(r - u.l)); tp.dst.b = Math.Max(tp.dst.t + 1, (int)Math.Round(b - u.t));
          tp.opacity = (byte)Math.Round(255 * (1 - Sm((p - 0.35) / 0.65)));
          tp.visible = 1; tp.clientOnly = 0;
          DwmUpdateThumbnailProperties(tb, ref tp);
          if (!shown) { Front(ov); shown = true; }
          DwmFlush();
          if (p >= 1) break;
        }
      } finally {
        if (tb != IntPtr.Zero) DwmUnregisterThumbnail(tb);
        DestroyWindow(ov);
        timeEndPeriod(1);
      }
    }
    // Courbe douce au départ et à l'arrivée
    static double Smoother(double x) { x = Cl(x); return x * x * x * (x * (x * 6 - 15) + 10); }
    // t = 0 : la fenêtre ; t = 1 : aspirée dans l'icône
    static void Frame(IntPtr[] th, SZ sz, R w, R ic, R u, double t, R[] last, int[] vis) {
      int N = th.Length;
      double H = w.b - w.t;
      double icx = (ic.l + ic.r) / 2.0, icw = Math.Max(6, (ic.r - ic.l) * 0.6), ict = ic.t + (ic.b - ic.t) * 0.4;
      double bend = Smoother(t / 0.5);            // 1er temps : le bas se resserre vers l'icône
      double slide = Cl((t - 0.15) / 0.85);       // 2e temps : la fenêtre glisse dedans
      double span = ict - w.t;
      byte op = (byte)Math.Round(255 * (1 - 0.75 * Smoother((t - 0.8) / 0.2)));
      for (int i = 0; i < N; i++) {
        double v0 = (double)i / N, v1 = (double)(i + 1) / N;
        // le bas de la fenêtre part en premier, le haut suit
        double y0 = Lerp(w.t + v0 * H, ict, Smoother(slide * 1.5 - (1 - v0) * 0.5));
        double y1 = Lerp(w.t + v1 * H, ict, Smoother(slide * 1.5 - (1 - v1) * 0.5));
        double ym = (y0 + y1) / 2;
        double k = Math.Abs(span) > 1 ? Sm((ym - w.t) / span) : 1;
        double f = Cl(bend * k + slide * slide * (1 - k));
        double l = Lerp(w.l, icx - icw / 2, f), r = Lerp(w.r, icx + icw / 2, f);
        int show = (r - l >= 1 && y1 - y0 > 0.15) ? 1 : 0;
        var d = new R();
        d.l = (int)Math.Round(l - u.l); d.r = (int)Math.Round(r - u.l);
        d.t = (int)Math.Floor(y0 - u.t); d.b = Math.Max(d.t + 1, (int)Math.Ceiling(y1 - u.t));
        // Rien n'a bougé pour cette bande : on ne dérange pas Windows
        if (vis[i] == show && last[i].l == d.l && last[i].r == d.r && last[i].t == d.t && last[i].b == d.b && op == 255) continue;
        vis[i] = show; last[i] = d;
        var p = new TP();
        p.flags = 1 | 2 | 4 | 8 | 0x10;
        p.src.l = 0; p.src.r = sz.cx;
        p.src.t = (int)Math.Round(v0 * sz.cy); p.src.b = Math.Max(p.src.t + 1, (int)Math.Round(v1 * sz.cy));
        p.dst = d;
        p.opacity = op;
        p.visible = show;
        p.clientOnly = 0;
        DwmUpdateThumbnailProperties(th[i], ref p);
      }
    }
  }

  // ---------- Touche Windows : ouvre le menu Démarrer d'Island ----------
  // Un « crochet » clavier repère la touche Windows pressée SEULE. Les raccourcis (Windows + E,
  // Windows + D…) passent normalement. Pour que Windows n'ouvre pas son propre menu, on glisse
  // une touche neutre (0xE8, sans effet) juste avant le relâchement, comme le font les outils connus.
  public static class WinKey {
    delegate IntPtr HookProc(int code, IntPtr wp, IntPtr lp);
    [StructLayout(LayoutKind.Sequential)] struct KBD { public uint vk, scan, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint msg; public IntPtr w, l; public uint time; public int x, y; }
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint tid);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int c, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    static HookProc proc = Hook;          // gardé en mémoire (sinon le crochet disparaît)
    static System.Threading.Thread thread;
    public static volatile bool Enabled = false;
    static bool winDown, other;

    public static void Start() {
      if (thread != null) return;
      thread = new System.Threading.Thread(() => {
        IntPtr h = SetWindowsHookEx(13, proc, GetModuleHandle(null), 0);   // WH_KEYBOARD_LL
        if (h == IntPtr.Zero) { Console.Error.WriteLine("touche Windows : crochet refusé"); return; }
        MSG m;
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
        UnhookWindowsHookEx(h);
      });
      thread.IsBackground = true;
      thread.Priority = System.Threading.ThreadPriority.Highest;   // la touche Windows passe avant tout
      thread.Start();
    }

    static IntPtr Hook(int code, IntPtr wp, IntPtr lp) {
      if (code >= 0 && Enabled) {
        var k = (KBD)Marshal.PtrToStructure(lp, typeof(KBD));
        bool injected = (k.flags & 0x10) != 0;
        int msg = wp.ToInt32();
        bool down = msg == 0x100 || msg == 0x104, up = msg == 0x101 || msg == 0x105;
        if (!injected) {
          if (k.vk == 0x5B || k.vk == 0x5C) {
            if (down) { if (!winDown) { winDown = true; other = false; } }
            else if (up && winDown) {
              winDown = false;
              if (!other) {
                keybd_event(0xE8, 0, 0, UIntPtr.Zero);              // touche neutre
                keybd_event(0xE8, 0, 2, UIntPtr.Zero);
                keybd_event((byte)k.vk, 0, 3, UIntPtr.Zero);         // relâchement de Windows
                System.Threading.ThreadPool.QueueUserWorkItem(_ => {
                  try { lock (Console.Out) { Console.Out.WriteLine("{\"type\":\"winkey\"}"); Console.Out.Flush(); } } catch { }
                });
                return new IntPtr(1);
              }
            }
          } else if (down && winDown) other = true;
        }
      }
      return CallNextHookEx(IntPtr.Zero, code, wp, lp);
    }
  }
}
'@

# ---------- Centre de contrôle : luminosité et Bluetooth ----------
function Get-Dark {
  try { return ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction Stop).AppsUseLightTheme -eq 0) } catch { return $false }
}
function Get-Brightness {
  try { return [int](Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness }
  catch { return -1 }   # écran externe / PC fixe : pas de réglage possible
}
function Set-Brightness([int]$level) {
  try {
    $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
    Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte][Math]::Max(0, [Math]::Min(100, $level)) } | Out-Null
  } catch { }
}

# Bluetooth : API "Radios" de Windows (même méthode que les réglages rapides)
$script:btRadio = $null
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  function Await($op, [Type]$type) {
    $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $t.Wait(5000)) { return $null }
    return $t.Result
  }
  $RadioType = [Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime]
  $null = [Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime]
  $null = Await ($RadioType::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
  $radios = Await ($RadioType::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
  $script:btRadio = $radios | Where-Object { "$($_.Kind)" -eq 'Bluetooth' } | Select-Object -First 1
} catch { $script:btRadio = $null }

function Get-Bluetooth {
  if (-not $script:btRadio) { return 'none' }
  if ("$($script:btRadio.State)" -eq 'On') { return 'on' } else { return 'off' }
}
function Set-Bluetooth([bool]$on) {
  if (-not $script:btRadio) { return }
  $state = if ($on) { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
  try { $null = Await ($script:btRadio.SetStateAsync($state)) ([Windows.Devices.Radios.RadioAccessStatus]) } catch { }
}

function Write-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}

# ---------- Recherche de fichiers (index de recherche de Windows) ----------
function Search-Files([string]$q) {
  $out = New-Object System.Collections.ArrayList
  if (-not $q -or $q.Length -lt 2) { return ,$out }
  $con = $null
  try {
    $safe = $q.Replace("'", "''").Replace('[', '[[]').Replace('%', '[%]').Replace('_', '[_]')
    $scope = ('file:' + $env:USERPROFILE).Replace('\', '/')
    $sql = "SELECT TOP 12 System.FileName, System.ItemPathDisplay, System.ItemType FROM SystemIndex " +
           "WHERE SCOPE='$scope' AND System.FileName LIKE '%$safe%' AND NOT System.ItemPathDisplay LIKE '%\AppData\%' " +
           "ORDER BY System.DateModified DESC"
    $con = New-Object System.Data.OleDb.OleDbConnection "Provider=Search.CollatorDSO;Extended Properties='Application=Windows';"
    $con.Open()
    $cmd = $con.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 4
    $r = $cmd.ExecuteReader()
    while ($r.Read()) {
      [void]$out.Add(@{ name = [string]$r[0]; path = [string]$r[1]; folder = ([string]$r[2] -eq 'Directory') })
    }
    $r.Close()
  } catch { Write-Json @{ type = 'error'; message = "recherche : $($_.Exception.Message)" } }
  finally { if ($con) { try { $con.Close() } catch { } } }
  return ,$out
}

# État d'origine de la barre Windows, pour la remettre comme avant en quittant
$origAutoHide = ([IslandDock.Native]::GetAutoHide() -band 1) -eq 1
$weChanged = $false
$replace = $false          # barre Windows cachée, remplacée par le dock
$peekUntil = [DateTime]::MinValue
$peeking = $false          # panneau des icônes cachées en cours d'ouverture / ouvert
$peekStart = [DateTime]::MinValue
$sentIcons = @{}
$appBar = 0                # fenêtre du dock déclarée comme barre (0 = aucune)
function Remove-AppBar {
  if ($script:appBar) { [IslandDock.Native]::AppBarRemoveAware($script:appBar); $script:appBar = 0 }
}
function End-Peek {
  if (-not $script:peeking) { return }
  $script:peeking = $false
  Write-Json @{ type = 'peek'; on = $false }
  if ($script:replace) { [IslandDock.Native]::ShowTray($false) }
  [IslandDock.Native]::TrayTransparent($false)
}
function Restore-Taskbar {
  Remove-AppBar
  try { [IslandDock.Ui]::SetGenie($false); [IslandDock.Ui]::Preview(@()) } catch { }
  if ($script:peeking) { $script:peeking = $false }
  [IslandDock.Native]::TrayTransparent($false)
  $script:replace = $false
  [IslandDock.Native]::ShowTray($true)
  if ($script:weChanged) { [IslandDock.Native]::SetAutoHide($script:origAutoHide); $script:weChanged = $false }
  # Zone de travail remise à la normale (tout l'écran moins la barre Windows)
  if ($script:waRect) {
    $r = $script:waRect; $script:waRect = $null
    Start-Sleep -Milliseconds 300
    [void][IslandDock.Native]::ResetWorkArea([int]$r.l, [int]$r.t, [int]$r.r, [int]$r.b)
  }
}

# Priorité un peu plus haute : la touche Windows et le dock répondent vite, même après une longue pause
try { (Get-Process -Id $PID).PriorityClass = 'AboveNormal' } catch { }
# Fil d'affichage (effet Génie, aperçus des fenêtres)
try { [IslandDock.Ui]::Start($ParentPid) } catch { Write-Json @{ type = 'error'; message = "affichage : $($_.Exception.Message)" } }
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
# Ce PC a-t-il une batterie ? (sinon : PC fixe, on n'affiche pas de batterie)
$hasBattery = $false
try { $hasBattery = @(Get-CimInstance -ClassName Win32_Battery -ErrorAction Stop).Count -gt 0 } catch { }
Write-Json @{ type = 'ready'; autohide = $origAutoHide; battery = $hasBattery }
$lastVol = ''
$volTick = 0
$iconQueue = New-Object System.Collections.Queue   # icônes d'applis à préparer, petit à petit

# Icône d'une appli du Store (ou appli « empaquetée ») : lue dans son dossier d'installation,
# version « sans fond » (unplated) comme dans le menu Démarrer de Windows
$script:pkgDirs = $null
function Get-PkgDir([string]$pfn) {
  if (-not $script:pkgDirs) {
    $script:pkgDirs = @{}
    try { foreach ($p in Get-AppxPackage -ErrorAction Stop) { if ($p.InstallLocation) { $script:pkgDirs[$p.PackageFamilyName.ToLower()] = $p.InstallLocation } } } catch { }
  }
  return $script:pkgDirs[$pfn.ToLower()]
}
function Get-PackagedIcon([string]$aumid) {
  try {
    if ($aumid -notmatch '^([^!]+)!(.+)$') { return '' }
    $pfn = $matches[1]; $appId = $matches[2]
    $dir = Get-PkgDir $pfn
    if (-not $dir) { $script:pkgDirs = $null; $dir = Get-PkgDir $pfn }   # appli installée depuis
    if (-not $dir) { return '' }
    $mf = Join-Path $dir 'AppxManifest.xml'
    if (-not (Test-Path -LiteralPath $mf)) { return '' }
    [xml]$m = Get-Content -LiteralPath $mf -Raw -Encoding UTF8
    $apps = @($m.Package.Applications.Application)
    $app = $apps | Where-Object { $_.Id -eq $appId } | Select-Object -First 1
    if (-not $app) { $app = $apps | Select-Object -First 1 }
    $logo = $null
    if ($app -and $app.VisualElements) { $logo = $app.VisualElements.Square44x44Logo; if (-not $logo) { $logo = $app.VisualElements.Square150x150Logo } }
    if (-not $logo) { $logo = $m.Package.Properties.Logo }
    if (-not $logo) { return '' }
    $base = Join-Path $dir ($logo -replace '/', '\')
    $folder = Split-Path $base -Parent
    $stem = [IO.Path]::GetFileNameWithoutExtension($base)
    $ext = [IO.Path]::GetExtension($base)
    $files = @(Get-ChildItem -LiteralPath $folder -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "$stem*$ext" -and $_.Name -notmatch 'contrast' })
    $best = $null; $score = -1
    foreach ($f in $files) {
      $n = $f.Name.ToLower(); $s = 0
      if ($n -match 'targetsize-(\d+)') {
        $t = [int]$matches[1]
        $s = if ($n -match 'altform-unplated') { 3000 } elseif ($n -match 'altform-lightunplated') { 2000 } else { 1000 }
        $s += if ($t -ge 48 -and $t -le 256) { $t } else { [Math]::Min($t, 40) }
      } elseif ($n -match 'scale-(\d+)') { $s = 500 + [int]$matches[1] / 10 }
      else { $s = 100 }
      if ($s -gt $score) { $score = $s; $best = $f.FullName }
    }
    if (-not $best -and (Test-Path -LiteralPath $base)) { $best = $base }
    if (-not $best) { return '' }
    return [Convert]::ToBase64String([IO.File]::ReadAllBytes($best))
  } catch { return '' }
}

$lastSig = ''
$tick = 0
try {
  while ($true) {
    # --- Commandes du dock : on prend TOUTES celles qui attendent ---
    $lines = New-Object System.Collections.Generic.List[string]
    $closed = $false
    while ($pending.IsCompleted) {
      $l = $null
      try { $l = $pending.Result } catch { }
      if ($null -eq $l) { $closed = $true; break }           # Island s'est fermé
      $lines.Add($l)
      $pending = $stdin.ReadLineAsync()
    }
    if ($closed) { break }
    # Curseurs (volume, luminosité) : seule la dernière valeur compte, les autres sont sautées
    $lastLevel = @{}
    for ($i = 0; $i -lt $lines.Count; $i++) {
      try {
        $o = $lines[$i] | ConvertFrom-Json
        if (($o.cmd -eq 'volume' -and $null -ne $o.level) -or $o.cmd -eq 'brightness') { $lastLevel[[string]$o.cmd] = $i }
      } catch { }
    }
    for ($i = 0; $i -lt $lines.Count; $i++) {
      $line = $lines[$i]
      try {
        $c = $line | ConvertFrom-Json
        if ($lastLevel.ContainsKey([string]$c.cmd) -and ($c.cmd -eq 'brightness' -or $null -ne $c.level) -and $lastLevel[[string]$c.cmd] -ne $i) { continue }
        switch ($c.cmd) {
          'activate' { [IslandDock.Native]::Activate([long]$c.hwnd) }
          'minimize' { [IslandDock.Native]::Minimize([long]$c.hwnd) }
          'close'    { [IslandDock.Native]::Close([long]$c.hwnd) }
          'start'    { [IslandDock.Native]::StartMenu() }
          'autohide' {
            if ($c.on) { [IslandDock.Native]::SetAutoHide($true); $weChanged = $true }
            else { Restore-Taskbar }
          }
          'restore'  { Restore-Taskbar }
          'replace'  {
            if ($c.on) {
              [IslandDock.Native]::SetAutoHide($true); $weChanged = $true   # libère la place en bas de l'écran
              [IslandDock.Native]::ShowTray($false); $replace = $true
            } else { Restore-Taskbar }
          }
          'peek'     {
            # Ouvre le panneau des icônes cachées : le dock s'efface, la barre Windows s'affiche
            # le temps du panneau, Windows + B (zone de notification), Entrée
            $peeking = $true
            $peekStart = Get-Date
            Write-Json @{ type = 'peek'; on = $true }      # le dock s'efface pendant ce temps
            $peekUntil = (Get-Date).AddSeconds(30)
            [IslandDock.Native]::ShowTray($true)
            Start-Sleep -Milliseconds 200
            [IslandDock.Native]::Keys([byte[]]@(0x5B, 0x42))
            Start-Sleep -Milliseconds 350
            [IslandDock.Native]::Keys([byte[]]@(0x0D))
          }
          'icons'    {
            # Pour chaque appli : on essaie les sources dans l'ordre (icône désignée, programme, raccourci)
            foreach ($it in @($c.items)) {
              $png = ''
              foreach ($src in @($it.sources)) {
                $f = [Environment]::ExpandEnvironmentVariables([string]$src.path)
                if (-not $f -or -not (Test-Path -LiteralPath $f)) { continue }
                if ($f -match '\.(exe|dll|ico|icl)$') { $png = [IslandDock.Native]::ResourceIconPng($f, [int]$src.index) }
                if (-not $png) { $png = [IslandDock.Native]::FileIconPng($f) }
                if ($png) { break }
              }
              Write-Json @{ type = 'fileicon'; path = [string]$it.key; png = $png }
            }
          }
          'keys'     { [IslandDock.Native]::Keys([byte[]]@($c.vks)) }
          'apps'     {
            # Toutes les applis du menu Démarrer (bureau + Microsoft Store)
            $skip = 'désinstall|uninstall|readme|lisez-moi|aide |help|documentation|website|site web|release notes|license|licence'
            $list = @()
            try {
              $list = @(Get-StartApps | Where-Object { $_.Name -and $_.AppID -and $_.Name -notmatch $skip -and $_.AppID -notmatch '^https?:' } |
                Sort-Object Name -Unique | ForEach-Object { @{ name = $_.Name; id = $_.AppID } })
            } catch { Write-Json @{ type = 'error'; message = "applis : $($_.Exception.Message)" } }
            Write-Json @{ type = 'apps'; list = $list }
          }
          'winkey'   {
            # Touche Windows seule -> menu Island (ou menu de Windows si désactivé)
            if ($c.on) { [IslandDock.WinKey]::Start() }
            [IslandDock.WinKey]::Enabled = [bool]$c.on
          }
          'search'   { Write-Json @{ type = 'search'; q = [string]$c.q; list = @(Search-Files ([string]$c.q)) } }
          'appicons' { foreach ($id in @($c.ids)) { if ($id) { $iconQueue.Enqueue([string]$id) } } }
          'volume'   {
            if ($c.mute) { [IslandDock.Audio]::ToggleMute() }
            elseif ($null -ne $c.level) { [IslandDock.Audio]::SetLevel([int]$c.level) }
            else { [IslandDock.Audio]::SetLevel([IslandDock.Audio]::Level() + [int]$c.delta) }
          }
          'ccinfo'   { Write-Json @{ type = 'cc'; brightness = (Get-Brightness); bt = (Get-Bluetooth); saver = $(if ($hasBattery) { [IslandDock.Native]::Saver() } else { -1 }); dark = (Get-Dark) } }
          'saver'    {
            # Économie d'énergie : seuil à 100 % = activée tout de suite, sur batterie ET sur secteur
            # (Windows 11 24H2 et plus) ; arrêt = réglage habituel (20 % sur batterie, jamais sur secteur).
            # cmd /c : un message d'erreur de powercfg ne doit pas faire planter le script.
            $dc = if ($c.on) { 100 } else { 20 }
            $ac = if ($c.on) { 100 } else { 0 }
            foreach ($a in @("/setdcvalueindex SCHEME_CURRENT SUB_ENERGYSAVER ESBATTTHRESHOLD $dc", "/setacvalueindex SCHEME_CURRENT SUB_ENERGYSAVER ESBATTTHRESHOLD $ac", '/setactive SCHEME_CURRENT')) {
              try { cmd.exe /c "powercfg.exe $a >nul 2>&1" | Out-Null } catch { }
            }
            $now = -1
            for ($i = 0; $i -lt 8; $i++) { Start-Sleep -Milliseconds 250; $now = [IslandDock.Native]::Saver(); if ($now -eq [int][bool]$c.on) { break } }
            Write-Json @{ type = 'cc'; brightness = (Get-Brightness); bt = (Get-Bluetooth); saver = $now; saverWanted = [bool]$c.on; dark = (Get-Dark) }
          }
          'dark'     {
            # Mode sombre / clair pour Windows et les applis
            $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
            $v = if ($c.on) { 0 } else { 1 }
            Set-ItemProperty -Path $k -Name AppsUseLightTheme -Value $v -Type DWord
            Set-ItemProperty -Path $k -Name SystemUsesLightTheme -Value $v -Type DWord
            [IslandDock.Native]::ThemeChanged()
          }
          'brightness' { Set-Brightness ([int]$c.level) }
          'bluetooth'  { Set-Bluetooth ([bool]$c.on); Write-Json @{ type = 'cc'; brightness = (Get-Brightness); bt = (Get-Bluetooth) } }
          'power'    {
            switch ($c.action) {
              'lock'     { Start-Process rundll32.exe -ArgumentList 'user32.dll,LockWorkStation' }
              'sleep'    { [IslandDock.Native]::Sleep() }
              'restart'  { Start-Process shutdown.exe -ArgumentList '/r', '/t', '0' }
              'shutdown' { Start-Process shutdown.exe -ArgumentList '/s', '/t', '0' }
              'signout'  { Start-Process shutdown.exe -ArgumentList '/l' }
            }
          }
          'appbar2'  {
            if ($c.on) {
              if ($appBar -and $appBar -ne [long]$c.hwnd) { Remove-AppBar }
              $appBar = [long]$c.hwnd
              $res = [IslandDock.Native]::AppBarSet2($appBar, [int]$c.height)
              Write-Json @{ type = 'appbar'; on = $true; result = $res }
            } else { Remove-AppBar; Write-Json @{ type = 'appbar'; on = $false } }
          }
          'appbarclean' {
            # Réservations laissées par une session précédente d'Island (fermeture forcée…)
            foreach ($h in @($c.hwnds)) { if ($h) { [IslandDock.Native]::AppBarRemoveAware([long]$h) } }
          }
          'genie'    { [IslandDock.Ui]::SetGenie([bool]$c.on) }
          'genieTargets' {
            $fb = $null; if ($c.fallback) { $fb = [long[]]@($c.fallback) }
            [IslandDock.Ui]::SetTargets([long[]]@($c.data), $fb)
          }
          'preview'  { [IslandDock.Ui]::Preview([long[]]@($c.slots)) }
          'workarea' {
            $r = $c.rect
            $script:waRect = $r
            if ($c.on) { $res = [IslandDock.Native]::SetWorkArea([int]$r.l, [int]$r.t, [int]$r.r, [int]$r.b) }
            else { $res = [IslandDock.Native]::ResetWorkArea([int]$r.l, [int]$r.t, [int]$r.r, [int]$r.b) }
            Write-Json @{ type = 'workarea'; on = [bool]$c.on; result = $res }
          }
          'appbar'   {
            if ($c.on) {
              if ($appBar -and $appBar -ne [long]$c.hwnd) { Remove-AppBar }
              $appBar = [long]$c.hwnd
              [IslandDock.Native]::AppBarSet($appBar, [int]$c.height)
            } else { Remove-AppBar }
          }
        }
        if ($c.cmd -in 'activate', 'minimize', 'close', 'replace', 'restore') { $lastSig = '' }   # renvoyer la liste des fenêtres
      } catch { Write-Json @{ type = 'error'; message = $_.Exception.Message } }
    }

    # --- Icônes d'applis : une douzaine par tour, pour ne pas bloquer le reste ---
    $n = 0
    while ($iconQueue.Count -gt 0 -and $n -lt 12) {
      $id = $iconQueue.Dequeue(); $n++
      $png = ''
      if ($id -match '!') { $png = Get-PackagedIcon $id }
      if (-not $png) { $png = [IslandDock.ShellImage]::Png("shell:AppsFolder\$id", 64) }
      Write-Json @{ type = 'appicon'; id = $id; png = $png }
    }

    # --- Volume : envoyé seulement s'il change (sortie audio relue toutes les ~5 s) ---
    try {
      $volTick++
      if ($volTick -ge 10) { $volTick = 0; [IslandDock.Audio]::Refresh() }
      $lv = [IslandDock.Audio]::Level(); $mu = [IslandDock.Audio]::Muted()
      if ("$lv|$mu" -ne $lastVol) { $lastVol = "$lv|$mu"; Write-Json @{ type = 'volume'; level = $lv; mute = $mu } }
    } catch { }

    # --- Panneau des icônes cachées : dès qu'il se ferme, la barre Windows repart ---
    if ($peeking) {
      $age = ((Get-Date) - $peekStart).TotalSeconds
      $open = [IslandDock.Native]::OverflowOpen()
      if ((-not $open -and $age -gt 1.5) -or $age -gt 30) { End-Peek; $peekUntil = [DateTime]::MinValue }
    }

    # --- Barre Windows : on la garde cachée (Windows la réaffiche parfois tout seul) ---
    if ($replace -and -not $peeking -and (Get-Date) -gt $peekUntil -and [IslandDock.Native]::TrayVisible()) {
      [IslandDock.Native]::ShowTray($false)
    }

    # --- Fenêtres ouvertes (toutes les ~0,5 s, envoyées seulement si ça change) ---
    try {
      $wins = [IslandDock.Native]::List($ParentPid)
      $sig = [IslandDock.Native]::Sig($wins)
      if ($sig -ne $lastSig) {
        $lastSig = $sig
        Write-Json @{ type = 'windows'; list = @($wins) }
        # Icône de chaque programme, envoyée une seule fois
        foreach ($w in $wins) {
          # Appli web installée (YouTube depuis Brave…) : sa propre icône, pas celle du navigateur
          $web = $w.aumid -and $w.aumid -match '_crx_'
          $k = if ($web) { "aumid:$($w.aumid.ToLower())" } elseif ($w.exe) { $w.exe.ToLower() } else { "hwnd:$($w.hwnd)" }
          if (-not $sentIcons.ContainsKey($k)) {
            $png = [IslandDock.Native]::IconPng($w.hwnd)
            if ($png) { $sentIcons[$k] = $true; Write-Json @{ type = 'icon'; exe = $w.exe; aumid = $(if ($web) { $w.aumid } else { '' }); png = $png } }
          }
        }
      }
    } catch { Write-Json @{ type = 'error'; message = $_.Exception.Message } }

    $tick++
    if ($tick -ge 6) {
      $tick = 0
      if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
    }
    # Attend la prochaine commande (réveil immédiat) ou 300 ms au plus
    try { [void]$pending.Wait(350) } catch { Start-Sleep -Milliseconds 350 }
  }
} finally {
  Restore-Taskbar   # quoi qu'il arrive, la barre Windows est remise comme avant
}
