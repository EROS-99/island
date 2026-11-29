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

# 4. Dépôt Git local
if (-not (Test-Path .git)) { git init -b main *> $null }
if (-not "$(git config user.name)") {
  git config user.name $login
  git config user.email "$login@users.noreply.github.com"
}

# 5. Si cette version est déjà en ligne, on passe à la suivante (0.8.0 -> 0.8.1)
$version = (Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
gh release view "v$version" --repo $repo *> $null
if ($LASTEXITCODE -eq 0) {
  npm.cmd version patch --no-git-tag-version *> $null
  $old = $version
  $version = (Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
  Write-Host "La v$old existe déjà en ligne : publication en v$version" -ForegroundColor Yellow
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

# 7. Construction de l'installateur et publication
Etape "Construction de l'installateur (quelques minutes la première fois)"
$env:GH_TOKEN = "$(gh auth token)".Trim()
npx.cmd electron-builder --win --publish always
if ($LASTEXITCODE -ne 0) { Stop-Erreur 'La construction a échoué : envoie une capture des messages ci-dessus.' }

Etape "Terminé : Island v$version est en ligne"
Write-Host "Installateur : $PSScriptRoot\dist\Island-Setup-$version.exe"
Write-Host "Page         : https://github.com/$repo/releases"
