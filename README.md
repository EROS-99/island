# Island — Dynamic Island pour Windows

## Prérequis
- Node.js LTS : https://nodejs.org
- Git et GitHub CLI (`gh`) pour publier : https://git-scm.com · https://cli.github.com

## Tester pendant le développement
```
npm.cmd install
npm.cmd start
```

## Publier une version (installateur + mise à jour automatique)
```
npm.cmd install
npm.cmd run publier
```
Le script :
1. te connecte à GitHub si besoin ;
2. crée le dépôt public `island` sur ton compte (la 1re fois) et y envoie le code ;
3. construit `dist\Island-Setup-x.y.z.exe` et le met en ligne dans « Releases ».

Si la version de `package.json` existe déjà en ligne, il passe tout seul à la suivante (0.8.0 → 0.8.1).

## Installer
Lance `dist\Island-Setup-x.y.z.exe`. Avertissement SmartScreen : « Informations complémentaires » → « Exécuter quand même » (appli non signée).
Island démarre alors avec Windows (option dans le menu de l'icône).

## Mises à jour
Les Island installés vérifient GitHub au démarrage puis toutes les 6 h, téléchargent la nouvelle version
et l'installent quand tu quittes l'appli (ou tout de suite via l'icône → « Installer la version… »).

## En cas de problème
- Menu de l'icône → « Ouvrir le journal ».
- Erreur « symbolic link » / « privilège » pendant la construction : active le **Mode développeur**
  (Paramètres → Système → Espace développeurs) ou lance le terminal en administrateur, puis relance.

## Étapes
- [x] 1. Pilule, animation, onglets, horloge
- [x] 2. Musique + paroles synchronisées
- [x] 3. Étagère à fichiers
- [x] 4. Minuteur focus + rappels d'eau
- [x] 5. Tâches du jour
- [x] 6. Batterie / CPU / RAM + météo / calendrier
- [x] 7. Notifications Windows
- [x] 8. Installateur .exe + mises à jour automatiques
