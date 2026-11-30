# Petits signaux du clavier et du presse-papiers, sans rien enregistrer de ce qui est tapé :
# - touche Verr. Maj (Caps Lock) : appui détecté + état activé / désactivé
# - presse-papiers : numéro de copie de Windows (change à chaque copie, sans lire le contenu)
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -Namespace Island -Name Keys -MemberDefinition @'
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
[DllImport("user32.dll")] public static extern short GetKeyState(int vKey);
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
'@

function Write-Json($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

$VK_CAPITAL = 0x14
$capsOn = ([Island.Keys]::GetKeyState($VK_CAPITAL) -band 1) -eq 1
$wasDown = $false
$clipSeq = [Island.Keys]::GetClipboardSequenceNumber()
Write-Json @{ type = 'ready'; caps = $capsOn }

$tick = 0
while ($true) {
  Start-Sleep -Milliseconds 60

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
