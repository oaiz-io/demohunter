"""A picture of one figure or thing → a 3D model with colours, with TRELLIS.2 (Microsoft). Started by lab.ts in its own environment."""
import json, os, sys

HOME, WEIGHTS = sys.argv[1], sys.argv[2]
request = json.load(open(sys.argv[3]))
os.environ.update(
    HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HOME=os.path.join(HOME, "hf"), TRELLIS2_ROOT=os.path.join(HOME, "silicon", "TRELLIS.2"), REMBG_MODEL=os.path.join(WEIGHTS, "birefnet"),
    SPARSE_CONV_BACKEND="none", PYTORCH_ENABLE_MPS_FALLBACK="1",
)
say = lambda **o: print("@" + json.dumps(o), flush=True)

# The settings name their parts by public name: point them to the files here.
base = os.path.join(WEIGHTS, "trellis2")
settings = json.load(open(os.path.join(base, "pipeline.json")))
args = settings["args"]
args["models"]["sparse_structure_decoder"] = os.path.join(WEIGHTS, "trellis1", "ckpts", os.path.basename(args["models"]["sparse_structure_decoder"]))
args["image_cond_model"]["args"]["model_name"] = os.path.join(WEIGHTS, "dinov3")
json.dump(settings, open(os.path.join(base, "local.json"), "w"))

from trellis_silicon import core  # noqa: F401  (sets up the Mac parts of the model)
from PIL import Image
import numpy as np
import torch
from trellis2.pipelines.trellis2_image_to_3d import Trellis2ImageTo3DPipeline

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import surface
sys.path.pop(0)

size = "512"
steps = {"steps": request["steps"]} if request.get("steps") else {}
say(step="Loading the 3D model maker")
pipeline = Trellis2ImageTo3DPipeline.from_pretrained(base, config_file="local.json", pipeline_type=size)
pipeline.low_vram = True
pipeline.to(torch.device("mps"))
picture = Image.open(request["image"])


def seen(image):
    """Colours and outline of a picture's figure, for the model's colour picture."""
    image = image.convert("RGBA") if image.mode == "P" else image
    image.thumbnail((2048, 2048), Image.LANCZOS)
    cut = core.color_reference(pipeline, image).split()[-1].resize(image.size, Image.LANCZOS)
    return np.asarray(image.convert("RGB"), np.float32) / 255, np.asarray(cut, np.float32) / 255


say(step="Cutting the figure out")
pictures = [(*seen(picture), False)] + ([(*seen(Image.open(request["back"])), True)] if request.get("back") else [])
for out, seed in zip(request["out"], request["seeds"]):
    say(step=f"Making the shape and its colours (seed {seed}); about two minutes")
    made = pipeline.run(picture, seed=seed, pipeline_type=size, sparse_structure_sampler_params=steps, shape_slat_sampler_params=steps, tex_slat_sampler_params=steps)
    made = made[0] if isinstance(made, list) else made
    if not len(made.faces):
        raise SystemExit("The model maker found no figure in this picture. Close heavy programs and try again, or use a picture of one whole figure.")
    raw = {"v": made.vertices, "f": made.faces, "a": made.attrs.float(), "c": made.coords, "o": made.origin}
    raw = {k: v.cpu().numpy() for k, v in raw.items()}
    torch.mps.empty_cache()
    say(done=out, seed=seed, **surface.finish({**raw, "s": float(made.voxel_size)}, out, request.get("faces", 60000), request.get("texture", 2048), pictures, lambda text: say(step=text)))
