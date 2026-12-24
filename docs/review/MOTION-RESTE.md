# Motion design : ce qui reste (relevé pendant le chantier 1)

Rien ici ne bloque un montage. À reprendre quand on touche au fichier concerné, pas en chantier à part.

## Se voit à l'image
- **Illustrations** : un collage à bandes noires a été pris comme vidéo (Short Hurley). Le carton de texte figé, lui, est maintenant refusé.
  Piste mesurée : CLIP donne 0,25 à « a split screen of two pictures » sur ce collage, 0,18 au plus sur 11 autres images ; à confirmer sur une centaine.
- Six étiquettes de 16 caractères se chevauchent dans `chart`.
- Un texte très long peut passer sous la taille des sous-titres.
- Sans thème, un titre peut chevaucher un compteur.
- « vingt et un » est lu 20 (`numberInWords`) ; futur et « une fois que » mal compris dans les étapes d'une liste.

## Commandes et export
- `place_motion` refuse un nom donné par l'utilisateur mais jamais prononcé (« non dit ») : prévoir une confirmation.
- Les cibles de mixage retouchées à la main sont refaites après `place_motion` : c'est annoncé, pas évité.
- Deux exports en même temps dans le même dossier de calques se gênent. Un FFmpeg arrêté de l'extérieur passe pour réussi (`waitFor`).
- L'export n'a jamais été ouvert dans DaVinci ni Premiere ; `--ai` n'a jamais tourné avec une vraie clé.
- `--ai` : message propre pour une réponse 400, plafond de choix (40), schéma sans `anyOf`, clés de `properties` gardées par `strict()`.

## Tests et vitesse
- Premier dessin de certaines animations : 0,5 à 2 s. `render/test/motion.test.ts` : 5 min sur une machine chargée.
- `gl.test.ts` et `studio.test.ts` échouent parfois sur une machine chargée. Un test tué laisse un verrou dans `.cache/fixtures`.
- Le test au pixel près est sauté en CI. Une image PNG piégée (très compressée) n'est pas refusée.
