# Mon GPS camion · Montréal

PWA en français pour iPhone et Android : carte OpenStreetMap/MapLibre, position du téléphone par GNSS/GPS, choix du départ et de la destination, guidage vocal et profil camion. Aucun compte de cartographie, clé API ou renseignement bancaire n’est demandé.

## Calcul camion sans clé

Le calculateur utilise Valhalla, un moteur libre qui calcule une route avec le profil camion et les données routières OpenStreetMap. Le réseau officiel du MTMD est interrogé autour de la route; l’app tente d’éviter les segments interdits et vérifie le détour. Si le service MTMD est inaccessible ou incomplet, le démarrage est bloqué plutôt que de prétendre que les restrictions ont été confirmées.

Les travaux et avertissements du MTMD apparaissent sur la carte. Quand cette couche est affichée, elle se rafraîchit aux dix minutes; le GPS ne déclenche pas de requête d’itinéraire en continu. Le GNSS fournit la position du téléphone; il ne fournit ni les bouchons ni les fermetures. Dans cette version gratuite, les vitesses de congestion ne sont pas utilisées pour choisir la route et les entraves affichées ne sont pas automatiquement évitées par le calculateur. Le temps affiché est donc une estimation sans trafic en direct.

La Ville de Montréal publie aussi gratuitement un flux d’entraves en temps réel. Il couvre le territoire municipal, tandis que les travaux d’autres organisations peuvent relever du MTMD ou d’autres propriétaires de route. [Fiche officielle des entraves](https://www.donneesquebec.ca/recherche/dataset/vmtl-entraves-circulation) · [réseau de camionnage du MTMD](https://www.donneesquebec.ca/recherche/dataset/reseau-camionnage).

## Profil provisoire

Les valeurs par défaut sont une estimation prudente : **25 pi de longueur totale, 102 po de largeur, 13 pi de hauteur et 19 500 lb de PNBV**. Certaines configurations Isuzu acceptent une caisse de 20 pi et le NRR peut avoir un PNBV de 19 500 lb; la hauteur et la largeur dépendent de la caisse installée. Confirme les mesures réelles et la plaque du véhicule avant de partir.

## Lancer et utiliser sur téléphone

Sur l’ordinateur de développement, depuis ce dossier :

```bash
npm run dev
```

Pour utiliser le GPS sur iPhone ou Android, il faut ouvrir l’app depuis une adresse HTTPS et autoriser l’accès à la position. La plupart des navigateurs combinent le GNSS du téléphone avec d’autres signaux disponibles.

## Limites

- Le serveur public Valhalla est gratuit mais soumis à une politique d’usage raisonnable et peut limiter ou interrompre des requêtes; il n’offre pas de garantie de disponibilité. Si une utilisation publique se généralise, il faudra demander l’autorisation à ses opérateurs ou héberger son propre serveur.
- Le GPS et les données de carte exigent une connexion Internet. La carte n’est pas téléchargée pour un usage hors ligne.
- Pour limiter l’usage LTE, la couche d’entraves est actualisée toutes les dix minutes seulement lorsqu’elle est visible. Le fond de carte télécharge les tuiles de la zone affichée; explorer de nouvelles zones en télécharge davantage.
- Il n’y a pas de vitesses de congestion en direct ni de recalcul selon les bouchons dans cette configuration gratuite. Les travaux et avertissements du MTMD restent visibles sur la carte.
- La recherche d’adresses repose sur le service public Photon/Komoot, qui peut limiter les requêtes.
- Les mesures du camion doivent être vérifiées sur le véhicule. Les panneaux et restrictions locales sur place prévalent.
- Les tuiles OpenStreetMap sont attribuées à leurs contributeurs et proviennent d’une infrastructure communautaire sans garantie de disponibilité.

Valhalla : [moteur libre](https://valhalla.github.io/valhalla/) · [serveur public et politique d’usage](https://valhalla.github.io/valhalla/start/introduction/#public-demo-server).
