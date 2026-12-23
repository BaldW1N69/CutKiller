# AI agents (MCP)

CutKiller ships an [MCP](https://modelcontextprotocol.io) server, so Claude, Cursor, Codex or any MCP client can edit videos, read the quality report, fix the EDL and render again.

## Connect

=== "Claude Code (plugin)"

    ```sh
    claude plugin marketplace add BaldW1N69/CutKiller
    claude plugin install cutkiller@cutkiller
    ```

    The plugin adds the `video-editing` skill (the edit → report → fix → render loop) and the MCP server (Docker).

=== "Any MCP client (Docker)"

    ```json
    {
      "mcpServers": {
        "cutkiller": {
          "command": "docker",
          "args": ["run", "-i", "--rm", "-v", "/path/to/videos:/work", "-v", "cutkiller-models:/models",
                   "ghcr.io/baldw1n69/cutkiller:latest", "mcp"]
        }
      }
    }
    ```

=== "From source"

    ```sh
    claude mcp add cutkiller -- pnpm --dir /path/to/CutKiller --silent cutkiller mcp
    ```

## Tools

| Tool | What it does |
|---|---|
| `auto_edit` | Analyse, plan, render and score in one call; returns the score and every failed rule |
| `plan_edit` | Write the editable EDL without rendering |
| `read_edl` / `write_edl` | Read the EDL; validate and save an edited one (refused if invalid) |
| `make_shorts` | One long recording → N ranked Shorts; `render: false` stops at their EDLs |
| `motion_brief` | What can be animated in a planned edit: numbered words, moments, what is on screen, models, limits |
| `place_motion` | Place the graphics the agent chose, with their sounds; refuses one by one what is not said or does not fit |
| `render_edl` | Render an EDL (draft or final) |
| `quality_check` | Score a video on the 39 rules |
| `export_timeline` | `.otio` / `.xml` for Premiere Pro, DaVinci Resolve, Final Cut |
| `find_sound` | Free music (Jamendo, Openverse) or a recorded sound effect (Freesound), with its credit |
| `list_styles` | Profiles, looks and supported languages |
| `doctor` | Installation check with fixes |

## Let Claude choose the animations

No API key needed: the choice is made in the conversation.

1. `plan_edit`, or `make_shorts` with `render: false`, writes the EDL and its analysis.
2. `motion_brief` gives the numbered words, the models (chart, ring, checklist, quote, animated phrase, counter…) and the limits. A long edit comes in several parts (`fromWord`).
3. `place_motion` takes the choices, the most important first:

    ```json
    {
      "edlPath": "out/edit.edl.json",
      "choices": [
        { "content": { "model": "ring", "percent": 65, "label": "clients fidèles" }, "wordFrom": 0, "wordTo": 8 }
      ]
    }
    ```

    `wordTo` is excluded. A figure, a name or a quote that nobody says is refused, with the reason; the other choices are placed. When none of the choices can be read, the EDL is left as it was; `"choices": []` removes those of the call before.

    The edit keeps the profile it was planned with: `profile` is only needed (as a path) for your own `.yaml`, and another one is refused. A `lottie` file is given relative to the EDL, inside the workspace.

    **Sounds**: each call makes the sound effects (tracks `sfx1`, `sfx2`…), the music ducking and the mix targets of the whole edit again, from the profile. What you changed there by hand is lost, and the result says so: place the graphics first, adjust the sound after. Sounds on other tracks stay.

4. `render_edl`, look at the result, and call `place_motion` again with the whole list to change it: each call replaces the choices of the one before (`claude-…`), never the graphics placed by hand (`manual-…`). An automatic graphic (`auto-…`) that a choice covered does not come back: plan the edit again to have it.

With Docker, paths are inside the container: use paths relative to the mounted folder.
