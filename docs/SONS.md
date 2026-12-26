# Bruitages

**Montage en musique : aucun bruitage**, la musique fait tout (demande de l'utilisateur, 2026-12-23). La suite concerne les vidéos parlées.

**Dosage** : les moments forts seulement. `maxPerMin` et `minSpacingS` (dans `audio.sfx` du profil) limitent les bruitages à 5 ou 6
pour 40 s en Short : d'abord ce qui se lit (titres, animations, chiffres), l'accroche et la fin, puis les mouvements d'image.
Le même son ne passe jamais deux fois de suite si sa famille en a un autre.

## Tes propres sons

Dépose des fichiers (wav, mp3, m4a, ogg, flac, aif, opus) dans un de ces dossiers, puis lance un montage :

- Windows : `%APPDATA%\cutkiller\sons\`
- Linux et macOS : `~/.config/cutkiller/sons/`

| Dossier | Quand il s'entend |
|---|---|
| `passage` | une transition, une image qui entre |
| `titre` | un titre, une citation, une carte |
| `detail` | une ligne de liste, un chiffre, un mot qui surgit |
| `montee` | juste avant un changement de partie |
| `chute` | sur ce changement de partie |

- Chaque fichier est coupé autour de son point le plus fort, remis au même niveau que les autres, et calé à l'image près. Un son par fichier.
- Avec au moins deux sons dans un dossier, ils remplacent ceux de CutKiller ; un seul alterne avec eux.
- Rien n'est envoyé ni copié dans le dépôt. Vérifie tes droits : un son de jeu, d'anime ou de banque payante peut valoir une réclamation.
