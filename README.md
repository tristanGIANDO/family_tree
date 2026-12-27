# Arbre généalogique

Un arbre généalogique épuré, en deux pages :

- **Arbre** (`index.html`) — portraits et noms reliés par génération. Un clic sur une personne ouvre sa fiche : dates et lieux de naissance et de décès, texte de présentation, liens vers ses proches.
- **Carte** (`carte.html`) — la famille à travers le temps. Chaque portrait apparaît à son lieu de naissance, se déplace jusqu'à son lieu de décès (ou de résidence), puis s'efface. Une frise permet de lancer la lecture ou de choisir une année.

## Lancer le site

Le site lit `data/famille.yaml` au chargement : il faut donc le servir par HTTP (un double-clic sur `index.html` ne suffit pas).

```
python -m http.server 8000
```

Puis ouvrir <http://localhost:8000>. Aucune installation ni compilation : tout serveur de fichiers statiques convient (extension « Live Server » de VS Code, GitHub Pages…).

## Ajouter ou modifier des personnes

Tout se passe dans [data/famille.yaml](data/famille.yaml) ; il suffit de recharger la page.

```yaml
places:
  Dornbirn: [47.4125, 9.7417]      # [latitude, longitude]

people:
  - id: 4                           # numéro unique
    name: Karolina Hämmerle         # « Prénoms Nom »
    sex: F                          # M ou F — choisit le portrait par défaut
    birth: { date: 1865-10-09, place: Dornbirn }
    death: { date: 1904-03-10, place: Dornbirn }     # absent = en vie
    wedding: { date: 1895-05-27, place: Dornbirn }   # chez un seul des époux
    parents: [6, 10]                # numéros des parents
    spouse: 5                       # ou [5, 9] pour plusieurs unions
    residence: Dornbirn             # lieu de vie actuel (personnes en vie)
    moves: [{ 1890: Hohenems }]     # étapes pour la carte — année d'arrivée : lieu
    bio: >
      Quelques phrases sur la personne.
```

À savoir :

- **Identifiants** : un simple numéro par personne, que l'on cite dans `parents` et `spouse`. Une personne seulement citée (un parent dont on ne sait rien encore) a quand même besoin de son bloc, avec au minimum `id` et `name`.
- **Noms** : dans `name`, le dernier mot est le nom de famille (« Johann Kaspar Moosmann »), particules comprises (« Maria von Trapp »). Pour un nom de famille en plusieurs mots, utiliser `firstName` et `lastName`. Un surnom entre guillemets (`Lorenz Hammerle "Kristes"`), une variante entre parenthèses ou après une virgule s'affichent dans la fiche, pas dans l'arbre.
- **Dates** : `1925`, `1925-01` ou `1925-01-15`. Une information inconnue s'omet, ou se note `-`.
- **Lieux** : tout lieu cité doit figurer dans `places` avec ses coordonnées, sinon la personne n'apparaît pas sur la carte (un avertissement s'affiche dans la console du navigateur).
- **Photos** : déposer l'image dans `photos/` en lui donnant le numéro de la personne (`photos/4.jpg`, `.jpeg`, `.png` ou `.webp`) : elle est trouvée toute seule. Pour un autre nom de fichier ou une URL, l'indiquer avec `photo: chemin`. Un format carré de 400 à 800 px suffit largement ; une image de plusieurs Mo ralentit le chargement. Sans photo, un portrait par défaut est affiché selon le champ `sex` : [vert sauge pour un homme](assets/portrait-homme.svg), [ocre pour une femme](assets/portrait-femme.svg), [neutre](assets/portrait.svg) si le champ est absent. Pour utiliser vos propres images, ajouter en tête du fichier `defaultPhoto: { M: chemin, F: chemin }` (ou `defaultPhoto: chemin` pour une image unique).
- **Couples** : `spouse` n'est nécessaire que d'un seul côté, et deux personnes ayant un enfant en commun sont automatiquement réunies. Pour plusieurs unions, donner une liste : `spouse: [11, 20]`.
- **Frères et sœurs** : rien à déclarer, ils se déduisent des parents communs.
- **Arbre** : il s'ouvre sur les générations les plus récentes ; le bouton en bas à gauche affiche l'arbre entier.
- **Carte** : seules les personnes ayant une date et un lieu de naissance y figurent. Sans `moves`, la personne glisse progressivement de son lieu de naissance à son lieu de décès. Chaque étape ajoute un point de passage daté ; deux étapes rapprochées (par exemple `1924 Stuttgart` puis `1926 Marseille`) donnent un déménagement net.

## Liens directs

- `index.html#4` ouvre la fiche de la personne n° 4 dans l'arbre.
- `carte.html#4` place la carte à sa naissance ; `carte.html?t=1950` l'ouvre sur une année.

## Fond de carte

Par défaut, la carte dessine elle-même les contours des pays (données [Natural Earth](https://www.naturalearthdata.com/), domaine public), sans dépendre d'un service externe. Pour utiliser un fond de tuiles à la place, ajouter dans `famille.yaml` :

```yaml
map:
  tiles: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
  attribution: "© OpenStreetMap"
```

## Organisation

```
index.html, carte.html   les deux pages
data/famille.yaml        la famille (seul fichier à modifier)
photos/                  les portraits
css/style.css            couleurs, typographie, mise en page
js/data.js               lecture et vérification du fichier YAML
js/tree.js               mise en page et navigation de l'arbre
js/map.js                carte animée et frise
js/panel.js              fiche d'une personne
assets/, vendor/         portrait par défaut, contours des pays, Leaflet, js-yaml
```
