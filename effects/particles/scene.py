"""Particles in real depth, drawn by Blender on black, to be laid on a shot as light.

`blender -b --factory-startup -P scene.py -- kind=embers out=dir frames=150 w=1920 h=1080`
(or `python scene.py …` with the `bpy` module). Two films of pictures come out: `back/`, the particles
farther than what the camera focuses on (they pass behind a person), and `front/`, the nearer ones.
The camera drifts forward (`dolly`), so the near ones move past the far ones. Same `seed`, same pictures.
`path=file.json`: how the camera of the shot moved (the `moves` of the `camera-path` task); the
particles then move with the set. `speed=0` stops their own movement, to check that.
"""

# ruff: noqa
import json
import math
import os
import random
import sys

import bpy

A = dict(a.split("=", 1) for a in sys.argv if "=" in a and not a.startswith("-"))
KIND = A.get("kind", "embers")
FRAMES, FPS = int(A.get("frames", 150)), float(A.get("fps", 30))
W, H = int(A.get("w", 1920)), int(A.get("h", 1080))
OUT = os.path.abspath(A.get("out", "particles"))
FOCUS = float(A.get("focus", 3.5))  # metres: the person stands there
NEAR, FAR = 0.9, 9.0
LENS, SENSOR = 35.0, 36.0

# count, radius (m), colours (sRGB), glow, rise (m/s, up), drift (m/s, right), sway (m), stretch along the way
KINDS = {
    "embers": (520, (0.004, 0.011), ["#FFB347", "#FF7A1A", "#FFC870", "#FF5A14"], (1.0, 3.2), 0.55, 0.10, 0.10, 2.2),
    "snow": (1100, (0.003, 0.008), ["#FFFFFF", "#E8F1FF"], (0.2, 0.7), -0.75, 0.3, 0.12, 1.0),
    "dust": (450, (0.003, 0.008), ["#FFF2D6", "#FFE6B8"], (0.25, 0.9), 0.03, 0.05, 0.07, 1.0),
}
if KIND not in KINDS:
    sys.exit(f"kind={KIND}: one of {', '.join(KINDS)}")
COUNT, SIZE, COLOURS, GLOW, RISE, DRIFT, SWAY, STRETCH = KINDS[KIND]
COUNT = int(COUNT * float(A.get("amount", 1)))

# What the set did since the first picture, as seen on the screen: shift (in metres one metre away),
# size and turn. The particles do the same, whatever their depth, as when a camera turns or zooms.
seen = [(0.0, 0.0, 1.0, 0.0)]
if "path" in A:
    for dx, dy, size, turn in json.load(open(A["path"]))[1:]:
        x, z, s, a = seen[-1]
        c, n = size * math.cos(turn), size * math.sin(turn)
        seen.append((c * x + n * z + dx * SENSOR / LENS, c * z - n * x - dy * SENSOR / LENS, s * size, a + turn))
SPEED = float(A.get("speed", 1))
# The box of the particles fills the picture at its widest, whichever way it is turned.
ROOM = 1 / min(1.0, min(s for _, _, s, _ in seen))
TURNS = max(abs(a) for _, _, _, a in seen) > 0.1

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.fps, S.frame_start, S.frame_end = round(FPS), 1, FRAMES
rng = random.Random(int(A.get("seed", 1)))


def linear(h):
    return tuple(
        v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in (int(h[i : i + 2], 16) / 255 for i in (1, 3, 5))
    )


def light(colour, strength):
    m = bpy.data.materials.new("p")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out, e = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*linear(colour), 1)
    e.inputs["Strength"].default_value = strength
    nt.links.new(e.outputs[0], out.inputs[0])
    return m


def ball():
    me = bpy.data.meshes.new("ball")
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    bm.to_mesh(me)
    bm.free()
    return me


# A few meshes, each with its light, shared by all the particles.
meshes = []
for colour in COLOURS:
    for strength in (GLOW[0], (GLOW[0] + GLOW[1]) / 2, GLOW[1]):
        me = ball()
        me.materials.append(light(colour, strength))
        meshes.append(me)

world = bpy.data.worlds.new("black")
S.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)

cam = bpy.data.cameras.new("cam")
cam.lens, cam.sensor_width = LENS, SENSOR
cam.dof.use_dof = True
cam.dof.focus_distance = FOCUS
cam.dof.aperture_fstop = float(A.get("fstop", 1.4))
eye = bpy.data.objects.new("cam", cam)
eye.rotation_euler = (math.pi / 2, 0, 0)  # looks along +Y, Z up
S.collection.objects.link(eye)
S.camera = eye

groups = {}
for name in ("back", "front"):
    groups[name] = bpy.data.collections.new(name)
    S.collection.children.link(groups[name])

def box(depth):
    wide = depth * SENSOR / LENS * 0.6 * ROOM
    high = wide * H / W * 1.15
    return (math.hypot(wide, high),) * 2 if TURNS else (wide, high)


particles = []
(bw, bh), plain = box(1), SENSOR / LENS * 0.6
COUNT = round(COUNT * bw * bh / (plain * plain * H / W * 1.15))  # as many in the picture
for _ in range(COUNT):
    # As many per volume: there are more places far than near.
    depth = (rng.uniform(NEAR**2, FAR**2)) ** 0.5
    wide, high = box(depth)
    p = dict(
        x=rng.uniform(-wide, wide),
        z=rng.uniform(-high, high),
        d=depth,
        wide=wide,
        high=high,
        v=RISE * rng.uniform(0.6, 1.5),
        u=DRIFT * rng.uniform(0.3, 1.7),
        sway=SWAY * rng.uniform(0.3, 1.5),
        rate=rng.uniform(0.5, 1.6),
        phase=rng.uniform(0, 6.3),
        r=rng.uniform(*SIZE),
        o=bpy.data.objects.new("p", rng.choice(meshes)),
    )
    groups["front" if depth < FOCUS else "back"].objects.link(p["o"])
    particles.append(p)


def turns(v, half):
    """How many times a way has gone past the box: it comes back in on the other side."""
    return math.floor((v + half) / (2 * half))


def way(p, t):
    """Where a particle is from the middle of the picture, before the size and the turn of the set."""
    s = SPEED * p["rate"] * t * 2 + p["phase"]
    x = p["x"] + SPEED * p["u"] * t + p["sway"] * math.sin(s)
    z = p["z"] + SPEED * p["v"] * t + 0.4 * p["sway"] * math.sin(1.7 * s)
    tx, tz, size, a = seen[min(round(t * FPS), len(seen) - 1)]
    c, n = math.cos(a) * p["d"] / size, math.sin(a) * p["d"] / size
    return x + c * tx - n * tz, z + n * tx + c * tz


# Straight from one key to the next: the blur of the movement follows the keys.
bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"

for f in range(1, FRAMES + 2):  # one more: the last picture is blurred towards it
    t = (f - 1) / FPS
    _, _, size, a = seen[min(f - 1, len(seen) - 1)]
    c, n = math.cos(a), math.sin(a)
    for p in particles:
        x, z = way(p, t)
        kx, kz = turns(x, p["wide"]), turns(z, p["high"])
        o = p["o"]
        x, z = x - kx * 2 * p["wide"], z - kz * 2 * p["high"]
        o.location = (size * (c * x + n * z), p["d"], size * (c * z - n * x))
        flicker = 0.75 + 0.25 * math.sin(p["phase"] * 3 + t * 11 * p["rate"]) if KIND == "embers" else 1
        r = p["r"] * flicker * size
        o.scale = (r, r, r * STRETCH)
        # An ember is drawn longer along its way.
        vx = p["u"] + p["sway"] * p["rate"] * 2 * math.cos(p["rate"] * t * 2 + p["phase"])
        o.rotation_euler = (0, math.atan2(vx, p["v"]), 0) if STRETCH != 1 else (0, 0, 0)
        o.keyframe_insert("location", frame=f)
        if KIND == "embers" or len(seen) > 1:
            o.keyframe_insert("scale", frame=f)
        if KIND == "embers":
            o.keyframe_insert("rotation_euler", frame=f)
        # About to come back in on the other side (out of the picture, where it goes): not drawn for
        # that picture, or the blur of the movement would draw a line right across.
        nx, nz = way(p, t + 1 / FPS)
        jumps = (turns(nx, p["wide"]), turns(nz, p["high"])) != (kx, kz)
        if f == 1 or jumps != o.hide_render:
            o.hide_render = jumps
            o.keyframe_insert("hide_render", frame=f)
    eye.location = (0, float(A.get("dolly", 0.6)) * t / max(FRAMES / FPS, 1e-6), 0)
    eye.keyframe_insert("location", frame=f)


def fastest(cy):
    """The graphics card when there is one; `device=cpu` does without."""
    if A.get("device") != "cpu":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.refresh_devices()
            cards = [d for d in prefs.devices if d.type == kind]
            if cards:
                for d in prefs.devices:
                    d.use = d in cards
                cy.device = "GPU"
                return f"{kind}: " + ", ".join(d.name for d in cards)
    cy.device = "CPU"
    return "cpu"


R = S.render
R.engine = "CYCLES"
cy = S.cycles
print("drawn by", fastest(cy), flush=True)
cy.samples = int(A.get("spp", 48))
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.03
cy.use_denoising = False
cy.max_bounces = 0
R.resolution_x, R.resolution_y = W, H
# Snow falls fast enough to be drawn as short streaks, not as round dots.
R.use_motion_blur, R.motion_blur_shutter = True, 1.0 if KIND == "snow" else 0.5
R.motion_blur_position = "START"  # from this picture to the next, as `jumps` takes it
R.use_persistent_data = True
R.dither_intensity = 0  # black is black: no grain laid on the shot
S.view_settings.view_transform = "Standard"
R.image_settings.file_format = "PNG"
R.image_settings.color_mode = "RGB"

frames = [int(x) for x in A["f"].split(",")] if "f" in A else range(1, FRAMES + 1)
for name, group in groups.items():
    if A.get("layer", name) != name:
        continue
    for other, g in groups.items():
        g.hide_render = other != name
    os.makedirs(os.path.join(OUT, name), exist_ok=True)
    for f in frames:
        S.frame_set(f)
        R.filepath = os.path.join(OUT, name, f"{f:04d}.png")
        bpy.ops.render.render(write_still=True)
    print("drawn", name, flush=True)
