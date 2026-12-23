# Export to Premiere / Resolve / Final Cut

CutKiller does the tedious part; an editor can finish by hand in their own tool.

```sh
cutkiller export out/edit.edl.json -o edit.xml    # Premiere Pro, DaVinci Resolve, Final Cut (FCP7 XML)
cutkiller export out/edit.edl.json -o edit.otio   # DaVinci Resolve, Avid, OpenTimelineIO tools
cutkiller export out/edit.edl.json -o edit.xml --no-layers   # without the graphics
```

| Travels | Does not travel |
|---|---|
| Every cut of every video track, frame-accurate | Animated keyframes (punch-in animations, transitions) |
| The rushes' audio under the main track | Grading and looks |
| Music clips with their gain | Burnt-in captions → import `final.srt` instead |
| Every graphic, as a transparent clip on its own track | The motion blur and film texture of the render |
| Static punch-ins (scale) | Synthesized SFX (a marker at each impact instead) |
| One marker per edit decision (« cut before: « um » (filler) ») | |
| Edits cut on music, `.xml`: each cell of a mosaic cropped, scaled and in its place; frozen shots as still pictures | Slides, slow pushes and animated passages (listed on screen); in `.otio`, the cells are full frame |

## Graphics

Titles, numbers, pictures, motion and Lottie animations are written to `<output name>-calques/` next to the timeline (`edit.xml` → `edit-calques/`), one clip per graphic, named after its id: ProRes 4444 with a straight alpha channel, at the size and rate of the edit, exactly as long as the graphic. The render's own drawing code makes them (same theme, same room left for the captions). They sit on `Motion` tracks above the shots: graphics on screen together get one track each, stacked as in the render, so any of them can be moved, trimmed or deleted.

A graphic that cannot be drawn (missing picture, refused Lottie file) is left out and said so; the rest of the export goes on. Exporting again replaces the clips of the same name in the folder: copy or rename a clip you have retouched. Each clip is rendered and ProRes 4444 is large: count some seconds and some tens of MB or more per graphic. The MCP tool `export_timeline` does the same (`layers: false` to skip them).

## Edits cut on music

In `.xml`, every shot of a `montage` edit carries the crop, scale and position of the render, at rest: a mosaic opens as one track per cell. A frozen shot becomes a `.png` in the same `-calques/` folder. Positions are written as shares of the size of the shot, as Premiere Pro does. We could not check how DaVinci Resolve reads them for a shot whose size is not that of the edit: if a cell is off there, please report it.

Media are referenced by absolute `file://` paths: open the timeline on the machine that holds the rushes, or relink.

The `.otio` output is checked in CI by the reference implementation ([opentimelineio](https://github.com/AcademySoftwareFoundation/OpenTimelineIO)); the `.xml` by an XML parser. Import in each application is tested by hand — please [report](https://github.com/BaldW1N69/CutKiller/issues) any import problem with the file attached.
