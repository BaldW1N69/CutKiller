"""Particles in real depth, drawn by Blender on black, to be laid on a shot as light.

`blender -b --factory-startup -P scene.py -- kind=embers out=dir frames=150 w=1920 h=1080`
(or `python scene.py …` with the `bpy` module). Two films of pictures come out: `back/`, the particles
farther than what the camera focuses on (they pass behind a person), and `front/`, the nearer ones.
The camera drifts forward, so the near ones move past the far ones. Same `seed`, same pictures.
"""

# ruff: noqa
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
    "snow": (900, (0.004, 0.012), ["#FFFFFF", "#E8F1FF"], (0.7, 1.4), -0.45, 0.08, 0.14, 1.0),
    "dust": (700, (0.002, 0.006), ["#FFF2D6", "#FFE6B8"], (0.8, 2.2), 0.03, 0.05, 0.07, 1.0),
}
if KIND not in KINDS:
    sys.exit(f"kind={KIND}: one of {', '.join(KINDS)}")
COUNT, SIZE, COLOURS, GLOW, RISE, DRIFT, SWAY, STRETCH = KINDS[KIND]
COUNT = int(COUNT * float(A.get("amount", 1)))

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

particles = []
for _ in range(COUNT):
    # As many per volume: there are more places far than near.
    depth = (rng.uniform(NEAR**2, FAR**2)) ** 0.5
    wide = depth * SENSOR / LENS * 0.6
    high = wide * H / W * 1.15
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


def wrap(v, half):
    return (v + half) % (2 * half) - half


for f in range(1, FRAMES + 1):
    t = (f - 1) / FPS
    for p in particles:
        s = p["rate"] * t * 2 + p["phase"]
        vx = p["u"] + p["sway"] * p["rate"] * 2 * math.cos(s)
        vz = p["v"]
        x = wrap(p["x"] + p["u"] * t + p["sway"] * math.sin(s), p["wide"])
        z = wrap(p["z"] + p["v"] * t + 0.4 * p["sway"] * math.sin(1.7 * s), p["high"])
        o = p["o"]
        o.location = (x, p["d"], z)
        flicker = 0.75 + 0.25 * math.sin(p["phase"] * 3 + t * 11 * p["rate"]) if KIND == "embers" else 1
        o.scale = (p["r"] * flicker, p["r"] * flicker, p["r"] * flicker * STRETCH)
        # An ember is drawn longer along its way.
        o.rotation_euler = (0, math.atan2(vx, vz), 0) if STRETCH != 1 else (0, 0, 0)
        o.keyframe_insert("location", frame=f)
        if KIND == "embers":
            o.keyframe_insert("scale", frame=f)
            o.keyframe_insert("rotation_euler", frame=f)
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
R.use_motion_blur, R.motion_blur_shutter = True, 0.5
R.use_persistent_data = True
S.view_settings.view_transform = "Standard"
R.image_settings.file_format = "PNG"
R.image_settings.color_mode = "RGB"

frames = [int(x) for x in A["f"].split(",")] if "f" in A else range(1, FRAMES + 1)
for name, group in groups.items():
    for other, g in groups.items():
        g.hide_render = other != name
    os.makedirs(os.path.join(OUT, name), exist_ok=True)
    for f in frames:
        S.frame_set(f)
        R.filepath = os.path.join(OUT, name, f"{f:04d}.png")
        bpy.ops.render.render(write_still=True)
    print("drawn", name, flush=True)
