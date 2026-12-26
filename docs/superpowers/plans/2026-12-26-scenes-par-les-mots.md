# Scène cadeau pilotée par les mots — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** le cadeau tombe, tremble, s'ouvre et sort son mot sur quatre mots choisis d'une phrase parlée.

**Architecture:** `beats.py`, sans Blender, change les temps des mots en images de la scène ou refuse avec la raison. `cadeau.py` lit ce fichier à la
place de ses constantes. `person.py` découpe la prise que `beats.py` demande.

**Tech Stack:** Python, Blender 5 (`bpy==5.3.1` ou Blender installé), FFmpeg, workers `transcribe` / `align`.

**Spec:** `docs/superpowers/specs/2026-12-26-scenes-par-les-mots-design.md`

## Global Constraints

- 30 images/s ; un choc à moins d'une image de son mot. Sans `beats=`, la scène rend les mêmes images qu'avant.
- Rushes, voix et rendus restent hors du dépôt.

## Review Focus

- Mots trop serrés ou dans le désordre : refus motivé (`test_no_room_is_said_not_squeezed`).
- Phrase qui commence avec la vidéo : la chute n'a pas la place, refus (même test).
- La phrase continue après le dernier mot : la scène attend la fin (`until`, `test_the_scene_waits_for_the_end_of_the_sentence`).
- Prise à 25 ou 60 images/s : lèvres calées (`fps=30` dans `person.py`, vérifié à l'œil).
- Prise plus courte que la scène : `person.py` s'arrête et le dit.

## Tasks

- [x] **1. Les temps** — `docs/research/scenes/beats.py`, `workers/tests/test_scene_beats.py`. Produit `place(scene, words, picks, until=None)` →
  `{start, beats: {hit, shake, open, word}, end, person: {start, count}}`.
- [x] **2. La scène** — `cadeau.py` : `beats=beats.json`, `face=`. Preuve : mêmes images avant et après sans `beats=`.
- [x] **3. La prise** — `person.py` : 30 images/s, mode `quick`.
- [x] **4. Le PC** — `pc.py` : Blender déjà installé d'abord. Preuve : la scène dessinée par un vrai Blender 5.0 et 5.3.
- [x] **5. Le brouillon** — rush libre parlé, voix, woosh ; regardé, puis envoyé. **Son avis avant la suite.**
- [x] **6. Fin de session** — `docs/decors.md`, `MEMOIRE.md`, `BILANS.md`, tests, PR brouillon.
- [x] **7. Les autres scènes** — voiture, calendrier, imprimante en brouillon (« avance un maximum sans mon autorisation »).
- [ ] **8. Après son avis** — calculs finaux, puis vertical.
