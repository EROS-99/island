# Petits signaux du clavier et du presse-papiers, sans rien enregistrer de ce qui est tapé :
# - touche Verr. Maj (Caps Lock) : appui détecté + état activé / désactivé
# - presse-papiers : numéro de copie de Windows (change à chaque copie, sans lire le contenu)
# - touche Alt : enfoncée ou non (pour cliquer à travers la pilule)
# - appli au premier plan : seulement son nom de programme (navigateur ou non)
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -Namespace Island -Name Keys -MemberDefinition @'
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
[DllImport("user32.dll")] public static extern short GetKeyState(int vKey);
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
'@

function Write-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

$VK_CAPITAL = 0x14
$capsOn = ([Island.Keys]::GetKeyState($VK_CAPITAL) -band 1) -eq 1
$wasDown = $false
$VK_MENU = 0x12
$altDown = $false
$fgWin = [IntPtr]::Zero
$fgName = ''
$clipSeq = [Island.Keys]::GetClipboardSequenceNumber()
Write-Json @{ type = 'ready'; caps = $capsOn }

$tick = 0
while ($true) {
  Start-Sleep -Milliseconds 80

  # Verr. Maj : on regarde seulement si la touche est enfoncée (pas les autres touches)
  $down = ([Island.Keys]::GetAsyncKeyState($VK_CAPITAL) -band 0x8000) -ne 0
  if ($wasDown -and -not $down) {
    Start-Sleep -Milliseconds 40
    $state = ([Island.Keys]::GetKeyState($VK_CAPITAL) -band 1) -eq 1
    # Si Windows ne nous donne pas l'état à jour, on bascule nous-mêmes
    if ($state -eq $capsOn) { $state = -not $capsOn }
    $capsOn = $state
    Write-Json @{ type = 'caps'; on = $capsOn }
  }
  $wasDown = $down

  # Alt : on signale seulement quand l'état change
  $alt = ([Island.Keys]::GetAsyncKeyState($VK_MENU) -band 0x8000) -ne 0
  if ($alt -ne $altDown) { $altDown = $alt; Write-Json @{ type = 'alt'; down = $alt } }

  # Appli au premier plan : on ne relit le nom que si la fenêtre change
  $h = [Island.Keys]::GetForegroundWindow()
  if ($h -ne $fgWin) {
    $fgWin = $h
    $name = ''
    try {
      $procId = [uint32]0
      [void][Island.Keys]::GetWindowThreadProcessId($h, [ref]$procId)
      if ($procId) { $name = [System.Diagnostics.Process]::GetProcessById([int]$procId).ProcessName.ToLower() }
    } catch { }
    if ($name -ne $fgName) { $fgName = $name; Write-Json @{ type = 'fg'; app = $name } }
  }

  # Presse-papiers : une nouvelle copie a eu lieu
  $seq = [Island.Keys]::GetClipboardSequenceNumber()
  if ($seq -ne $clipSeq) {
    $clipSeq = $seq
    Write-Json @{ type = 'clip' }
  }

  # Toutes les ~3 s : l'appli principale est-elle toujours là ?
  $tick++
  if ($tick -ge 50) {
    $tick = 0
    if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  }
}
