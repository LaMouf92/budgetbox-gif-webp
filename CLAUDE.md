# GIF vers WebP

App Electron de Budgetbox (Mac `.dmg` universel, Windows `.exe` x64) : convertit des GIF animés en WebP animés, par lots, hors ligne. Dépôt privé : `LaMouf92/budgetbox-gif-webp`. Mode d'emploi utilisateur : `README.md`.

## Commandes

```bash
npm ci
npm run engine     # obligatoire avant test, start et dist : télécharge gif2webp dans engine/
npm start
npm test           # logique + vrai moteur, quelques secondes
npm run test:e2e   # interface (Playwright + Electron), ouvre des fenêtres
npm run dist:mac   # dist/*.dmg ; dist:win se lance sous Windows
```

- Un seul fichier : `node --test test/logic.test.js`. Un seul test : ajouter `--test-name-pattern="annule"`.
- Tester l'app construite : `APP_PATH="$PWD/dist/mac-universal/GIF vers WebP.app/Contents/MacOS/GIF vers WebP" npm run test:e2e`
- Captures des écrans pendant les tests : `SHOTS=<dossier existant> npm run test:e2e`. Les regarder après tout changement visuel.
- Si Electron manque après `npm ci` : `node node_modules/electron/install.js`.
- Le projet est dans OneDrive : `node_modules/` y serait synchronisé. Installer et tester plutôt dans un clone hors OneDrive.

## Architecture

- `src/main/index.js` : fenêtre, sélecteurs, canaux IPC, arrêt propre. Seul fichier du processus principal qui importe Electron.
- `src/main/converter.js` : arguments de `gif2webp`, conversion d'un fichier, lot (2 en parallèle), messages d'erreur.
- `src/main/gif.js` : parcours des dossiers, lecture et comptage des images.
- `src/main/naming.js` : nom de sortie, doublons. `src/main/settings.js` : réglages (`settings.json` dans `userData`).
- `src/preload.cjs` : pont `window.api`. Doit rester en CommonJS (`sandbox: true`).
- `src/renderer/` : interface sans framework ni bundler. `app.js` garde un objet `state` ; toute modification passe par `update()`, qui redessine.
- Vignettes : `imageOf()` garde les `<img>` d'un rendu à l'autre (sinon les animations repartent) ; un seul `#preview`, hors de la liste, pour l'agrandissement au survol (480 × 340, format courant des coupons).
- `body[data-state]` vaut `empty`, `ready`, `running` ou `done` ; `style.css` affiche les blocs selon cette valeur.
- `test/helpers.js` : fabrique les GIF de test (`makeGif`) et lit la structure des WebP (`readWebp`).

Ajouter un échange interface/système : `handle()` dans `index.js`, puis `preload.cjs`, puis `app.js`.

## Règles à ne pas casser

- Compression 0 = sans perte ; sinon qualité = 100 − compression. Préréglages : 0 (défaut), 20, 50, 80.
- `promo.gif` → `promo.webp`. Les GIF d'origine ne sont jamais modifiés.
- Un WebP existant n'est remplacé que s'il figure dans la liste acceptée par l'utilisateur (`replace`).
- Deux GIF de même nom dans un lot (casse et accents normalisés) : le second est signalé, puis ignoré.
- Une erreur n'arrête pas le lot. Annuler ou quitter ne laisse aucun `.part` dans la destination.
- Sécurité : `contextIsolation`, `sandbox`, CSP stricte, aucun accès réseau. L'interface ne fournit jamais le dossier de destination : il vient du sélecteur ou des réglages. `execFile` avec tableau d'arguments, jamais de shell.

## Conventions

- JavaScript ESM, sans TypeScript ni point-virgule, guillemets simples, 2 espaces. Aucune dépendance à l'exécution (`devDependencies` seulement, versions exactes).
- Identifiants en anglais ; textes affichés, commentaires et noms de tests en français. L'interface tutoie et utilise l'apostrophe `’`.
- Noms de fichiers et autres données : `textContent`, jamais `innerHTML`.
- Commits : `type: description` (feat, fix, test, docs…).

## Charte Budgetbox

Source : `../Brandbook Budgetbox 2023.pdf` (hors dépôt ; couleurs p. 19, logo p. 9 à 17, typographie p. 21).

- **N'utiliser que les 8 couleurs du brandbook** pour les éléments visibles (boutons, états, aplats), dans `:root` de `style.css` :

  | Couleur | Code | Texte lisible dessus |
  |---|---|---|
  | Bleu nuit | `#002f42` | blanc |
  | Vert foncé | `#003e2c` | blanc |
  | Vert canard | `#00938c` | blanc, en gros et gras seulement |
  | Vert | `#00b279` | bleu nuit |
  | Corail | `#e59081` | bleu nuit |
  | Bleu | `#3399ff` | bleu nuit |
  | Jaune | `#ffcb39` | bleu nuit |
  | Crème | `#faf8f4` | bleu nuit |

- Les codes hexadécimaux font foi : le brandbook donne des valeurs RVB fausses pour `#002f42` et `#e59081`.
- Toute autre teinte (nuance pour un survol, un filet, un texte secondaire) : la dériver de ces couleurs et la signaler à l'utilisateur.
- **Tout texte sur le bloc bleu est blanc**, boutons compris (demande explicite), sauf sur les aplats corail et vert du bouton principal : texte bleu nuit (validé).
- Bouton principal en aplat, sans contour, selon `data-state` : crème à 20 % (`empty`), vert canard (`ready`), corail (`running`), vert (`done`).
- Thème : `nativeTheme.themeSource` (`system` par défaut, `light`, `dark`) ; le CSS suit par `prefers-color-scheme`. En sombre, le logo est `logo-blanc.svg`.
- Typographie : Montserrat, 700 pour les titres, 400 pour le texte courant. Embarquée.
- Logo officiel, à ne pas redessiner : icône en dégradé de verts, « budgetbox » en bleu nuit sur fond clair, en **blanc sur fond sombre** (version officielle). Garder une zone vide autour.
- Logo, interdits : icône d'une seule couleur avec le nom, icône déplacée, nom sans icône, autres couleurs. L'icône seule peut être blanche ou bleu nuit sur un carré de couleur de la charte.

## Publier

1. Changer la version : `npm version X.Y.Z --no-git-tag-version`, puis commit.
2. Pousser `main` et un tag `vX.Y.Z` identique à la version, sinon le build échoue.
3. `.github/workflows/release.yml` teste, construit et publie les deux installateurs dans Releases.

Rien n'est publié si un test échoue sur Mac ou Windows. Les builds consomment le quota GitHub Actions : ne taguer que pour une vraie version, avec l'accord de l'utilisateur.

## Pièges connus

- Windows verrouille les fichiers ouverts : dans les tests, fermer l'app avant d'effacer son dossier. `t.after` s'exécute dans l'ordre d'enregistrement.
- `gif2webp` ne donne pas de progression par fichier : la barre est une simple animation.
- Boucles : un GIF « 3 répétitions » donne 4 dans le WebP, c'est normal.
- Changer la version de libwebp impose de mettre à jour les empreintes SHA-256 dans `scripts/fetch-engine.js`, et `THIRD_PARTY.md`.
- L'app n'est pas signée (signature ad hoc sur Mac) : l'avertissement au premier lancement est attendu.
- `overrides` dans `package.json` : impose des versions sans faille connue aux dépendances d'`electron-builder` 26. Les retirer quand une version stable passe `npm audit` sans elles. Ne jamais lancer `npm audit fix --force` (rétrograde `electron-builder`). Incompatible avec la cible Windows Squirrel (`temp` et `rimraf` 6) ; NSIS n'est pas concerné.
