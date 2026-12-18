# Publie une nouvelle version d'Island sur GitHub :
# envoie le code, construit l'installateur et le met en ligne.
# Les Island déjà installés se mettront à jour tout seuls.
#
# Utilisation (dans le dossier island) :  npm.cmd run publier

$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

function Etape($t)      { Write-Host "`n==> $t" -ForegroundColor Cyan }
function Stop-Erreur($t) { Write-Host "`n[ERREUR] $t" -ForegroundColor Red; exit 1 }

# 1. Outils nécessaires
foreach ($cmd in 'git', 'gh', 'npm.cmd', 'npx.cmd') {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Stop-Erreur "$cmd n'est pas installé." }
}

# 2. Connexion à GitHub
Etape 'Connexion à GitHub'
gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
  gh auth login --web --git-protocol https
  if ($LASTEXITCODE -ne 0) { Stop-Erreur 'Connexion à GitHub échouée.' }
}
gh auth setup-git *> $null
$login = "$(gh api user --jq .login)".Trim()
if (-not $login) { Stop-Erreur 'Impossible de lire ton nom de compte GitHub.' }
$repo = "$login/island"
Write-Host "Compte : $login  ->  https://github.com/$repo"

# 3. Le dépôt est noté dans package.json (sert aux mises à jour automatiques)
npm.cmd pkg set "repository=github:$repo" *> $null

# 4. Dépôt Git local (nouveau PC : on se raccroche à l'historique déjà sur GitHub)
if (-not (Test-Path .git)) {
  git init -b main *> $null
  gh repo view $repo *> $null
  if ($LASTEXITCODE -eq 0) {
    git remote add origin "https://github.com/$repo.git" *> $null
    git fetch origin *> $null
    $branche = "$(gh repo view $repo --json defaultBranchRef --jq .defaultBranchRef.name 2>$null)".Trim()
    if (-not $branche) { $branche = 'main' }
    git reset --soft "origin/$branche" *> $null
    git branch -M $branche *> $null
  }
}

# 4 bis. Sécurité : ne jamais publier une version plus ancienne que celle déjà en ligne
$enLigne = "$(gh release view --repo $repo --json tagName --jq .tagName 2>$null)".Trim().TrimStart('v')
$local = (Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($enLigne -and ([version]$local -lt [version]$enLigne)) {
  Stop-Erreur "Ce dossier contient la v$local, mais la v$enLigne est déjà en ligne. Utilise le dossier de la dernière version (zip le plus récent)."
}
if (-not "$(git config user.name)") {
  git config user.name $login
  git config user.email "$login@users.noreply.github.com"
}

# 5. Cette version est-elle déjà en ligne ?
#    - complète (installateur + latest.yml) : on passe à la suivante (0.8.0 -> 0.8.1)
#    - à moitié envoyée (connexion coupée) : on la reprend et on la complète
$version = (Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
$assets = @(gh release view "v$version" --repo $repo --json assets --jq '.assets[].name' 2>$null) -join ','
$exists = ($LASTEXITCODE -eq 0)
$draft = "$(gh release view "v$version" --repo $repo --json isDraft --jq '.isDraft' 2>$null)".Trim() -eq 'true'
$reprise = $false
if ($exists) {
  if (-not $draft -and $assets -match 'latest\.yml' -and $assets -match "Island-Setup-$([regex]::Escape($version))\.exe") {
    npm.cmd version patch --no-git-tag-version *> $null
    $old = $version
    $version = (Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
    Write-Host "La v$old est déjà en ligne : publication en v$version" -ForegroundColor Yellow
  } else {
    $reprise = $true
    Write-Host "La v$version est en ligne mais incomplète : on la reprend" -ForegroundColor Yellow
    # Repassée en brouillon tout de suite : les Island installés retombent sur la version d'avant
    gh release edit "v$version" --repo $repo --draft=true *> $null
  }
}

# 6. Envoi du code sur GitHub
Etape "Envoi du code (v$version)"
git add -A
git commit -m "Version $version" *> $null
gh repo view $repo *> $null
if ($LASTEXITCODE -ne 0) {
  gh repo create island --public --source . --remote origin --push --description 'Dynamic Island pour Windows'
  if ($LASTEXITCODE -ne 0) { Stop-Erreur 'Création du dépôt GitHub impossible.' }
} else {
  if (-not (git remote | Select-String -Quiet '^origin$')) { git remote add origin "https://github.com/$repo.git" }
  git push -u origin HEAD
  if ($LASTEXITCODE -ne 0) { Stop-Erreur "Envoi du code impossible." }
}

# 6 bis. Outils du projet présents ? (nouveau dossier, nouveau PC : on les installe)
if (-not (Test-Path 'node_modules\electron-builder') -or -not (Test-Path 'node_modules\electron-updater')) {
  Etape "Installation des outils (npm install)"
  for ($i = 1; $i -le 3; $i++) { npm.cmd install; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep -Seconds 15 }
  if ($LASTEXITCODE -ne 0) { Stop-Erreur "npm install a échoué (connexion ?). Relance la publication." }
}

# 7. Construction de l'installateur (sur ce PC, sans rien envoyer)
Etape "Construction de l'installateur (quelques minutes la première fois)"
# La construction télécharge parfois des fichiers depuis GitHub (Electron, outils d'installation) :
# si la connexion coupe, on réessaie (jusqu'à 3 fois, 20 s d'écart)
$construit = $false
for ($essai = 1; $essai -le 3 -and -not $construit; $essai++) {
  if ($essai -ge 2) { Write-Host "La construction a échoué : nouvel essai $essai/3 dans 20 s..." -ForegroundColor Yellow; Start-Sleep -Seconds 20 }
  & '.\node_modules\.bin\electron-builder.cmd' --win --publish never
  if ($LASTEXITCODE -eq 0) { $construit = $true }
}
if (-not $construit) { Stop-Erreur "La construction a échoué 3 fois. Si tu vois « Cannot create symbolic link » : active le Mode développeur de Windows (Paramètres > Système > Espace développeurs). Sinon, envoie une capture des messages ci-dessus." }
$exe = "dist\Island-Setup-$version.exe"
$files = @($exe, "$exe.blockmap", 'dist\latest.yml')
foreach ($f in $files) { if (-not (Test-Path $f)) { Stop-Erreur "Fichier manquant après la construction : $f" } }

# 8. Mise en ligne : en brouillon (invisible pour les Island installés), fichier par fichier,
#    avec de nouveaux essais si la connexion coupe. latest.yml en dernier.
Etape "Mise en ligne de v$version"
if (-not $exists) {
  $commit = "$(git rev-parse HEAD)".Trim()
  gh release create "v$version" --repo $repo --draft --title "Island $version" --notes "Island $version" --target $commit
  if ($LASTEXITCODE -ne 0) { Stop-Erreur 'Création de la version sur GitHub impossible.' }
}
foreach ($f in $files) {
  $taille = [math]::Round((Get-Item $f).Length / 1MB, 1)
  $ok = $false
  for ($essai = 1; $essai -le 5 -and -not $ok; $essai++) {
    Write-Host "Envoi de $(Split-Path $f -Leaf) ($taille Mo), essai $essai/5..."
    gh release upload "v$version" $f --repo $repo --clobber
    if ($LASTEXITCODE -eq 0) { $ok = $true } else { Write-Host 'Connexion coupée, nouvel essai dans 10 s...' -ForegroundColor Yellow; Start-Sleep -Seconds 10 }
  }
  if (-not $ok) {
    Stop-Erreur "Envoi impossible après 5 essais. La version reste en brouillon (aucun risque pour les Island installés). Relance « npm.cmd run publier » quand la connexion est meilleure : il reprendra là."
  }
}
# Tout est arrivé : on publie
gh release edit "v$version" --repo $repo --draft=false --latest
if ($LASTEXITCODE -ne 0) { Stop-Erreur "Fichiers envoyés, mais la publication a échoué. Relance « npm.cmd run publier »." }

Etape "Terminé : Island v$version est en ligne"
Write-Host "Installateur : $PSScriptRoot\dist\Island-Setup-$version.exe"
Write-Host "Page         : https://github.com/$repo/releases"
