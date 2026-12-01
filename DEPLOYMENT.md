# Mise en ligne gratuite sur GitHub Pages

La publication donne une adresse HTTPS pour ton téléphone. GitHub Pages demande un dépôt **public** avec un compte GitHub gratuit; le code source sera donc visible publiquement. Aucune clé de carte ni donnée bancaire n’est incluse dans le projet.

## Étapes de publication

1. Dans GitHub, crée un nouveau dépôt public, par exemple `gps-camion-montreal`.
2. Ajoute les fichiers de ce dossier au dépôt, à sa racine, puis enregistre-les sur la branche `main`.
3. Dans **Settings → Pages**, choisis **GitHub Actions** comme méthode de publication si ce n’est pas déjà sélectionné.
4. Dans **Actions**, attends que **Build and publish GPS camion** se termine avec succès. GitHub affichera l’adresse HTTPS du site dans la page Pages.
5. Ouvre cette adresse sur le téléphone, autorise la localisation et ajoute la page à l’écran d’accueil depuis Safari (iPhone) ou Chrome (Android).

La compilation et la publication se font sur les serveurs GitHub : Node.js n’a pas besoin d’être installé sur ton ordinateur pour cette méthode. Chaque modification poussée sur `main` republie automatiquement le site.

La source et le site seront publics. La position de départ et la destination choisies sont conservées dans le stockage local du navigateur; elles ne sont pas écrites dans le dépôt GitHub.
