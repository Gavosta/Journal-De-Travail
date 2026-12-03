# Journal de travail — mise en ligne, connexion Google et APK

Ce dossier contient l'appli complète. Il faut le mettre sur GitHub (gratuit), puis brancher Google et fabriquer l'APK.

## 1. Compte et dépôt GitHub
1. Crée un compte sur github.com (si ce n'est pas déjà fait). Note ton nom d'utilisateur, par exemple `marie`.
2. Clique sur **+ → New repository**. Nom du dépôt : **`marie.github.io`** (ton nom d'utilisateur suivi de `.github.io`). Choisis **Public**, puis **Create repository**.
   Ce nom précis est important : il donne l'adresse `https://marie.github.io/` à la racine, ce dont l'APK a besoin.

## 2. Envoyer les fichiers
1. Dézippe ce dossier sur un ordinateur (c'est plus facile que sur téléphone).
2. Dans ton dépôt, clique sur **Add file → Upload files**.
3. Glisse **tout le contenu** du dossier : `index.html`, `config.js`, `manifest.webmanifest`, `sw.js`, `LISEZ-MOI.md` et le dossier `icons`. Le fichier `.nojekyll` est caché : s'il n'est pas visible, ce n'est pas grave pour l'instant.
4. Clique sur **Commit changes**.

## 3. Activer le lien public (GitHub Pages)
1. Dans le dépôt : **Settings → Pages**.
2. Sous *Build and deployment*, choisis **Deploy from a branch**, branche **main**, dossier **/(root)**, puis **Save**.
3. Après 1 à 2 minutes, l'appli est en ligne à `https://marie.github.io/`. Ouvre-la sur ton téléphone : le navigateur propose « Ajouter à l'écran d'accueil ».

## 4. Connexion Google (synchronisation)
1. Va sur console.cloud.google.com, crée un **nouveau projet** (nom libre).
2. **API et services → Bibliothèque** : cherche **Google Drive API** et clique sur **Activer**.
3. **API et services → Écran de consentement OAuth** : type **Externe**, nom de l'appli « Journal de travail », ton courriel comme contact. À l'étape des champs d'application, ajoute `.../auth/drive.appdata` et `.../auth/userinfo.email`. Ajoute ton courriel Google comme **utilisateur test** (ou publie l'appli).
4. **API et services → Identifiants → Créer des identifiants → ID client OAuth**. Type : **Application Web**. Dans *Origines JavaScript autorisées*, ajoute exactement `https://marie.github.io` (sans barre oblique à la fin). Clique sur **Créer** et copie l'**ID client** (il finit par `.apps.googleusercontent.com`).
5. Sur GitHub, ouvre `config.js` → icône crayon → remplace la valeur de `GOOGLE_CLIENT_ID` par ton ID client → **Commit changes**. C'est fait une seule fois par le développeur : les utilisateurs n'ont rien à saisir, ils touchent seulement « Se connecter avec Google ». Pour l'APK, ajoute aussi `https://TON-UTILISATEUR.github.io/NOM-DU-DEPOT/oauth.html` dans les *URI de redirection autorisés* de l'ID client.
6. Dans l'appli : **Paramètres → Se connecter avec Google**. Dès que c'est fait, les heures, notes, finances et photos se synchronisent automatiquement à chaque changement, à l'ouverture de l'appli et toutes les 5 minutes. Les données sont dans un espace caché de ton Drive, propre à cette appli.

Limites à connaître : Google redemande parfois une confirmation d'un toucher (le jeton dure 1 heure). Si deux appareils modifient des données hors ligne en même temps, la version la plus récente gagne. Les photos sont gardées telles quelles (seules celles de plus de 3 Mo sont légèrement recompressées pour tenir sur Drive) et envoyées une par une, sans limite de nombre.

## 5. Fabriquer l'APK (Android)
1. Va sur **pwabuilder.com**, colle `https://marie.github.io/` et clique sur **Start**.
2. Clique sur **Package for stores → Android**. Mets un identifiant comme `com.marie.journal`, garde les options par défaut, puis **Generate**.
3. Télécharge le zip : il contient l'**APK** (à installer), un fichier **AAB** (pour le Play Store), la **clé de signature** (garde-la précieusement, il faut la même pour chaque mise à jour) et un fichier `assetlinks.json`.
4. Pour enlever la barre d'adresse dans l'appli : sur GitHub, **Add file → Create new file**, tape comme nom `.well-known/assetlinks.json`, colle le contenu du fichier fourni par PWABuilder, puis **Commit**. Ajoute aussi un fichier vide nommé `.nojekyll` s'il n'existe pas.
5. Sur ton téléphone : ouvre l'APK et autorise « Sources inconnues » si demandé.

## 6. Publier une release GitHub
1. Dans le dépôt : **Releases → Create a new release**.
2. Tag : `v1.0`. Titre : « Journal de travail 1.0 ».
3. Glisse le fichier `.apk` dans la zone des fichiers, puis **Publish release**. Le lien de téléchargement est alors public.
