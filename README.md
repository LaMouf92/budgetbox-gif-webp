# GIF vers WebP

Application Budgetbox pour Mac et PC : convertit des GIF animés en WebP animés, par lots. Tout se passe sur l'ordinateur, sans compte ni connexion.

## Télécharger

Dans la page **Releases** du dépôt, prends la dernière version :

- **Mac** : `GIF-vers-WebP-…-mac.dmg` (Apple Silicon et Intel)
- **PC** : `GIF-vers-WebP-…-windows.exe` (Windows 10 ou 11, 64 bits)

## Installer

L'application n'est pas signée par un certificat payant : un avertissement s'affiche au premier lancement.

**Mac**
1. Ouvre le `.dmg` et glisse l'app dans Applications.
2. Lance-la une première fois : macOS la bloque.
3. Va dans Réglages Système > Confidentialité et sécurité, puis clique sur « Ouvrir quand même ».

**PC**
1. Lance le `.exe`.
2. Sur l'écran bleu SmartScreen, clique sur « Informations complémentaires », puis « Exécuter quand même ».

Sur un poste géré par l'entreprise, l'informatique peut devoir autoriser l'application.

## Utiliser

1. Dépose des GIF ou un dossier. Survole une vignette pour voir le GIF en grand.
2. Choisis la compression : Sans perte (0 %, par défaut), Léger (20 %), Équilibré (50 %), Fort (80 %), ou le curseur.
3. Choisis le dossier de destination, puis « Convertir ».

L'apparence suit le thème clair ou sombre de l'ordinateur. Pour l'imposer : « Clair » ou « Sombre », en haut à droite.

`promo.gif` devient `promo.webp`. Les GIF d'origine ne sont jamais modifiés, et l'app demande avant de remplacer un WebP existant.

## Développer

Node.js 24 ou plus récent.

```bash
npm ci
npm run engine      # télécharge gif2webp et vérifie son empreinte
npm start
npm test            # conversion
npm run test:e2e    # interface
```

Publier une version : changer `version` dans `package.json`, puis pousser un tag `v…` identique. GitHub Actions construit et publie les deux installateurs.
