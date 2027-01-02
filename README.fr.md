<div align="center">

# CutKiller

**Tu parles à la caméra. CutKiller fait le montage, puis te dit ce qui cloche encore.**

Coupes, cadrage vertical, sous-titres, titres, images et son, sur ton ordinateur, gratuitement.

[Essayer](#essayer) · [Ce qu'il fait](#ce-quil-fait) · [Limites](#ce-quil-ne-fait-pas-encore) · [Documentation, en anglais](docs/getting-started.md) · [English](README.md)

<img src="docs/media/demo.webp" alt="À gauche, un entretien brut, sombre à contre-jour. À droite, le montage vertical, plus clair, avec titres animés et sous-titres" width="100%">

<sub>Un vrai entretien d'une minute et le Short qu'en tire <code>cutkiller auto interview.mp4 -p short</code>. Rien n'est retouché à la main.</sub>

</div>

## Essayer

Avec [Docker](https://docs.docker.com/get-docker/), depuis le dossier de ta vidéo. La même ligne marche dans PowerShell, sur macOS et sur Linux :

```sh
docker run --rm -e CUTKILLER_LANG=fr -v "${PWD}:/work" -v cutkiller-models:/models ghcr.io/baldw1n69/cutkiller auto mavideo.mp4 -p short -o out
```

Tu obtiens `out/final.mp4`, ses sous-titres, et `out/quality.md`, le rapport.

**Patience la première fois** : au moins 3 Go de modèles à télécharger. Ensuite, la minute de vidéo ci-dessus a pris 18 minutes sur 4 cœurs, sans carte graphique.

Pour une vidéo horizontale, écris `-p long`. Pour ajouter une musique, mets un second fichier après le premier.

**Sous Windows, sans Docker** : télécharge le dépôt, puis lance `powershell -ExecutionPolicy Bypass -File install.ps1`. Les commandes commencent alors par `pnpm cutkiller`, et une carte NVIDIA est utilisée toute seule.

## Ce qu'il fait

- **Coupe** les silences, les « euh », les faux départs et les prises répétées, sans manger un mot.
- **Recadre** en vertical en suivant le visage, et égalise la lumière d'un plan à l'autre.
- **Écrit** les sous-titres mot à mot, loin de la bouche et des boutons de TikTok, Reels et Shorts.
- **Montre** ce que tu dis : titres, chiffres, et images libres trouvées pour tes mots-clés, créditées dans `credits.txt`.
- **Mixe** ta voix au niveau attendu par YouTube, avec la musique baissée dessous.

Il comprend 16 langues, reconnues tout seul. Les titres animés ne sont choisis qu'en français et en anglais.

<img src="docs/media/animations.webp" alt="Six animations à côté d'une personne dessinée : phrase clé, graphique, liste cochée, anneau, mot annoté, citation" width="100%">
<sub>Six des douze animations. Elles ne montrent que ce qui est dit, et ne couvrent jamais un visage.</sub>

### Il se note lui-même

Chaque montage arrive avec un rapport : 58 règles mesurables, avec le moment exact à regarder. Une interview filmée devant une fenêtre : **66,3/100** (fichier propre 15,6/20, ce qu'on voit 35/35, éditorial 15,7/25), avec une source de 360 lignes trop agrandie et une fin en milieu de phrase. La note s'arrête à 80 : le choix des images, le goût et l'émotion ne se mesurent pas.

Une bonne note veut dire un montage propre, pas une bonne histoire. Cette partie reste la tienne : change ce que tu veux et relance, seul ce qui a changé est redessiné.

### Et aussi, à la demande

| | |
|---|---|
| Plusieurs Shorts tirés d'une longue vidéo, classés | `cutkiller shorts podcast.mp4 -p short -o shorts --count 5` |
| Des plans coupés sur une musique, sans parole | `cutkiller montage plage.mp4 ville.mp4 --music chanson.mp3 -p cinematic -o edit.mp4` |
| Monter en décochant des phrases, dans le navigateur | `cutkiller studio interview.mp4 -p short -o out` |
| 31 filtres pour une image, une vidéo ou la personne seule | `cutkiller filter video.mp4 --with comic` |

<img src="docs/media/filters.webp" alt="La même vue de Québec la nuit avec onze filtres" width="100%">

## Ce qu'il ne fait pas encore

- **Plusieurs caméras** : une seule à la fois.
- **Plus que du 1080p**, ni les vidéos HDR ou « log », qui sortent délavées.
- **Aller vite** : 11 images par seconde en rendu cinéma sur un portable RTX 4060, environ 3 minutes de rendu par minute de vidéo. Moins vite sans carte.
- **Toujours choisir la bonne image** : dans l'entretien ci-dessus, un pilote de bateau a eu un cockpit d'avion. Regarde avant de publier, ou ajoute `--no-images`.
- **Remplacer ton œil** : il a été essayé sur des entretiens libres de droits, pas encore sur la vidéo complète d'un créateur. [Dis-nous](https://github.com/BaldW1N69/CutKiller/issues) ce qu'il rate sur les tiennes.

**Tes vidéos restent sur ton ordinateur.** Seuls des mots-clés partent en ligne, pour chercher des images (`--no-images` l'empêche). L'option `--ai` envoie la transcription à Claude et demande une clé payante.

## Pour les monteurs, les développeurs et les agents IA

- **Finir ailleurs** : `cutkiller export` ouvre le montage dans DaVinci Resolve, Premiere Pro ou Final Cut, animations sur leurs propres calques. [Export](docs/export.md)
- **Laisser un agent piloter** : serveur MCP intégré pour Claude, Cursor ou Codex. [Agents IA](docs/agents.md)
- **Toutes les décisions sont dans un fichier JSON** lisible et modifiable. [Format](docs/EDL.md)
- [Les 58 règles](docs/rules.md) · [Mesures](docs/BENCHMARK.md) · [Décors et gags](docs/decors.md) · [Filtres](docs/filtres.md) · [Contribuer](CONTRIBUTING.md) · [Feuille de route](ROADMAP.md)

## Licence et crédits

[Apache-2.0](LICENSE). Modèles, polices et sons utilisés : [LICENSES.md](LICENSES.md).

Entretien : Global Lives Project, « [Pierre Vallee, Trois-Rivières](https://archive.org/details/globallivesproject_Pierre_Vallee_2013_fra_Trois_Rivieres_CA-QC-010004-013005_life_story_interview) », CC BY 3.0, monté par CutKiller. Photo des filtres : « Chateau Frontenac illuminated at night in Quebec City », Wilfredo Rodríguez, CC0.
