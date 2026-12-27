# Family tree

A family tree in two pages, live at <https://tristangiando.github.io/family_tree/>:

- **Tree** (`index.html`): portraits and names by generation. Click someone to open their card.
- **Map** (`carte.html`): the family through time. Each portrait appears at its birthplace and moves through life, with a timeline to play or scrub.

It is a static site with no build step. Everything is generated from one file.

## Data

All the data lives in [data/family.yaml](data/family.yaml). The fields are documented at the top of that file.

Photos go in `photos/`, named after the person's number: `photos/12.jpg` for the portrait, then `photos/12-2.jpg`, `photos/12-3.jpg`… for more pictures of the same person. Keep them around 800 px. After adding or removing a picture, run `python tools/photos_index.py`: it rewrites `photos/index.json`, the list of pictures the site reads.

## Suggesting changes from the website

Anyone can edit a card or add a person on the live site, without access to this repository:

1. Open a card, then choose "Modifier cette fiche" or "Ajouter une personne".
2. Save. The change shows up immediately, but only in that browser.
3. Click "Télécharger family.yaml" and send the file, with any new photos, to the maintainer.

To publish, the maintainer replaces `data/family.yaml` with the file received, adds the photos and commits. Only the edited cards differ from the original, so `git diff` shows exactly what changed.

Two files sent by different people do not merge on their own: publish one before asking for the next.

## Credits

[Leaflet](https://leafletjs.com/) and [js-yaml](https://github.com/nodeca/js-yaml) are bundled in `vendor/`. Country outlines come from [Natural Earth](https://www.naturalearthdata.com/) (public domain).

Part of the Vorarlberg ancestry (Dornbirn, Mellau) comes from [wer-wir-waren. Historische Personendatenbank Vorarlberg](https://www.wer-wir-waren.at/) — Stadtarchiv Dornbirn (Dornbirner Familienbuch) and Bregenzerwald Archiv (data by Gottfried Winkel, Mellau baptism registers) — used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
