---
name: cutkiller
description: "Montage vidéo automatique avec la CLI CutKiller. Deux modes : (1) SHORTS, une vidéo longue (podcast, live, interview, tuto) devient plusieurs clips verticaux 9:16 ; (2) REEL, un rush face caméra avec des retakes, des faux départs et des pauses devient une prise propre et serrée. À utiliser quand l'utilisateur donne une vidéo et dit « fais-en des shorts », « extrais les meilleurs moments », « nettoie ce rush », « enlève les pauses / les ratés », « fais un reel »."
---

# CutKiller

La CLI fait les étapes déterministes (FFmpeg, Whisper). Toi, tu fais les choix : quels moments, quelles prises.
Toujours montrer le plan à l'utilisateur et attendre son accord avant le rendu final.

Prérequis : `cutkiller doctor` doit afficher « Prêt. ». Sinon, sous Windows : `powershell -ExecutionPolicy Bypass -File install.ps1`.
Dossier de travail : `work/<nom-de-la-vidéo>/` (ignoré par git).

## Choisir le mode
- Vidéo longue (> 3 min) avec plusieurs sujets → **SHORTS**.
- Prise face caméra courte, avec ratés et pauses → **REEL**.
- Doute → demander.

## Commun : transcription
```
cutkiller transcribe VIDEO -o work/X/transcript.json --language fr
```
`--model small` si la carte graphique a peu de mémoire (< 6 Go) ou sur CPU pour aller vite ; `large-v3` par défaut.

## Mode SHORTS
1. Lire `work/X/transcript.json` par morceaux (segments[].text avec start/end), jamais d'un bloc.
2. Proposer 8 à 12 segments de 20 à 60 s, notés selon `third_party/claude-shorts/references/scoring-rubric.md`
   (hook, cohérence autonome, émotion, densité, chute). Un segment doit se comprendre sans contexte.
3. Présenter un tableau : n°, début–fin, durée, note, hook (première phrase), pourquoi. Attendre le choix.
4. Écrire `work/X/segments.json` : `{"segments": [{"id": 1, "start": 12.3, "end": 48.0, "title": "..."}]}`.
5. `cutkiller snap --segments work/X/segments.json --transcript work/X/transcript.json --video VIDEO -o work/X/snapped.json`
   (cale sur les débuts/fins de phrase et les silences, jamais au milieu d'un mot).
6. `cutkiller shorts --segments work/X/snapped.json --video VIDEO --out-dir work/X/shorts --platform youtube tiktok instagram`
   `--frame crop` (défaut) recadre au centre en 9:16 ; `--frame fit` garde tout l'image avec des bandes.

## Mode REEL
1. `cutkiller reel VIDEO --transcript work/X/transcript.json -o work/X/reel.mp4 --plan-only`
2. Lire `work/X/reel.plan.json` et montrer à l'utilisateur :
   - chaque retake retiré (`dropped_retakes` : texte retiré → texte gardé à la place),
   - durée source → durée gardée.
   Signaler tout retrait douteux (deux phrases volontairement proches, une répétition voulue).
3. Après accord : relancer sans `--plan-only`, avec `--platform tiktok` (ou youtube / instagram) pour sortir directement en 9:16.
   Réglages : `--noise -30` si la pièce est bruyante (moins de coupes), `--min-pause 0.4` pour un rythme moins serré,
   `--keep 0.15` pour garder plus de souffle, `--no-retakes` pour ne retirer que les pauses.

## Limites actuelles (v0.1)
- Recadrage au centre seulement (le suivi du visage viendra de `third_party/ghost-editor/scripts/face_track.py`).
- Pas encore de sous-titres incrustés (prochaine étape : rendu Remotion de `third_party/claude-shorts/remotion/`, qui lit déjà ce format de transcription).
- Détection des retakes sans script : heuristique (faux départs, phrases recommencées). Toujours relire le plan.
