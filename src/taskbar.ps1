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
        if (pid == ignorePid) return true;
        string exe = ExePath(pid);
        if (exe.EndsWith("ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) {
          int real = RealPid(h, pid);
          if (real != pid) { pid = real; exe = ExePath(real); }
        }
        list.Add(new Win { hwnd = h.ToInt64(), title = t.ToString(), exe = exe, pid = pid, minimized = IsIconic(h), active = h == fg });
        return true;
      }, IntPtr.Zero);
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

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
# Ce PC a-t-il une batterie ? (sinon : PC fixe, on n'affiche pas de batterie)
$hasBattery = $false
try { $hasBattery = @(Get-CimInstance -ClassName Win32_Battery -ErrorAction Stop).Count -gt 0 } catch { }
Write-Json @{ type = 'ready'; autohide = $origAutoHide; battery = $hasBattery }
$lastVol = ''
$volTick = 0
$iconQueue = New-Object System.Collections.Queue   # icônes d'applis à préparer, petit à petit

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
          'ccinfo'   { Write-Json @{ type = 'cc'; brightness = (Get-Brightness); bt = (Get-Bluetooth) } }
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
      $png = [IslandDock.ShellImage]::Png("shell:AppsFolder\$id", 64)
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
      $sig = ($wins | ForEach-Object { "$($_.hwnd)|$($_.title)|$($_.minimized)|$($_.active)" }) -join "`n"
      if ($sig -ne $lastSig) {
        $lastSig = $sig
        Write-Json @{ type = 'windows'; list = @($wins) }
        # Icône de chaque programme, envoyée une seule fois
        foreach ($w in $wins) {
          $k = if ($w.exe) { $w.exe.ToLower() } else { "hwnd:$($w.hwnd)" }
          if (-not $sentIcons.ContainsKey($k)) {
            $png = [IslandDock.Native]::IconPng($w.hwnd)
            if ($png) { $sentIcons[$k] = $true; Write-Json @{ type = 'icon'; exe = $w.exe; png = $png } }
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
    try { [void]$pending.Wait(300) } catch { Start-Sleep -Milliseconds 300 }
  }
} finally {
  Restore-Taskbar   # quoi qu'il arrive, la barre Windows est remise comme avant
}
