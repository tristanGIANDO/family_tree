# Family tree

A family tree in two pages, live at <https://tristangiando.github.io/family_tree/>:

- **Tree** (`index.html`): portraits and names by generation. Click someone to open their card.
- **Map** (`carte.html`): the family through time. Each portrait appears at its birthplace and moves through life, with a timeline to play or scrub.

It is a static site with no build step. Everything is generated from one file.

## Data

All the data lives in [data/family.yaml](data/family.yaml). The fields are documented at the top of that file.

Photos go in `photos/`, named after the person's number (`photos/12.jpg`). Keep them around 800 px.

## Credits

[Leaflet](https://leafletjs.com/) and [js-yaml](https://github.com/nodeca/js-yaml) are bundled in `vendor/`. Country outlines come from [Natural Earth](https://www.naturalearthdata.com/) (public domain).
