# A Blender shot

Use Blender when a shot needs what flat layers cannot give: a solid object that turns, real reflections, gears that mesh, a camera that goes around, physics, Grease Pencil in space. Everything else is quicker and easier to change on the stage.

`studio shot` runs the person's own Blender (4.2 or newer) with your Python script and writes a video that a scene plays frame-exactly.

```sh
bun run studio shot <dir> shots/gears.py --still 1 --draft      # look at one frame first
bun run studio shot <dir> shots/gears.py --duration 4000 --fps 24 --alpha
```

- The script **builds** the scene. The command sets size, frame rate, frame range and output, and renders. Do not call `bpy.ops.render`.
- `--alpha`: transparent ground (`film_transparent`), so the shot is one layer among your pictures.
- Render at the film's frame rate. `--still N` returns one PNG; open it before you render all. `--draft` is half size with few samples.
- The result is cached: same script and settings, no new render. If only a file that the script loads changed (a texture, a `.blend`, a module), add `--again`. An interrupted render goes on.
- Start with an empty file. Take the number of frames from the arguments:

```python
import bpy, sys, math
args = sys.argv[sys.argv.index("--") + 1:]
frames = int(args[args.index("--frames") + 1])          # also --fps --width --height --project
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
names = [e.identifier for e in s.render.bl_rna.properties["engine"].enum_items]
s.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in names else "BLENDER_EEVEE_NEXT"   # seconds; "CYCLES" for glass and soft light
# objects, materials, camera, lights …
ob.rotation_euler.z = 0; ob.keyframe_insert("rotation_euler", index=2, frame=1)
ob.rotation_euler.z = math.tau; ob.keyframe_insert("rotation_euler", index=2, frame=frames + 1)
```

Constant motion: `bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"` before you insert keys. Metal needs something to reflect: 2–4 large area lights and a world that is not black.

In the scene:

```js
const gears = stage.film("shots/gears.webm", { x: 960, y: 540, width: 1920, depth: -400 });
stage.play((ms) => { gears.time = Math.max(0, ms - 1200); });   // starts at 1.2 s, holds its last frame
```

Match it to the pictures: the same light direction, `brightness`, `saturation` and `tint` near the plate's, the film's `grain` and `paper` on top of both.

Without Blender the command says how to install it. Ask the person before you install a program.
