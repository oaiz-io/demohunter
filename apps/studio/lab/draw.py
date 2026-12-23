"""Words and pictures → a picture, with FLUX.2 klein 4B through MLX. Started by lab.ts in its own environment."""
import gc, json, os, sys

HOME, WEIGHTS = sys.argv[1], sys.argv[2]
request = json.load(open(sys.argv[3]))
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HOME=os.path.join(HOME, "hf"), MFLUX_CACHE_DIR=os.path.join(HOME, "hf"))
say = lambda **o: print("@" + json.dumps(o), flush=True)

import mlx.core as mx
from PIL import Image, ImageOps
from mflux.models.common.config import ModelConfig
from mflux.models.common.vae.tiling_config import TilingConfig
from mflux.models.flux2.variants import Flux2Klein, Flux2KleinEdit

say(step="Loading the drawing model")
kind = Flux2KleinEdit if request.get("images") else Flux2Klein
model = kind(model_config=ModelConfig.flux2_klein_4b(), model_path=WEIGHTS)
# Without a limit it keeps every buffer it ever used: 35 GB after one picture.
mx.set_cache_limit(1_000_000_000)
model.tiling_config = TilingConfig()


made = []


def small(file, i):
    """At most one megapixel: more does not help the model, and costs a lot."""
    picture = ImageOps.exif_transpose(Image.open(file)).convert("RGB")
    k = (1_000_000 / (picture.width * picture.height)) ** 0.5
    if k >= 1:
        return file
    out = os.path.join(os.path.dirname(request["jobs"][0]["out"]), f"small-{os.getpid()}-{i}.png")
    made.append(out)
    picture.resize((round(picture.width * k), round(picture.height * k)), Image.LANCZOS).save(out)
    return out


images = [small(file, i) for i, file in enumerate(request.get("images") or [])]
for i, job in enumerate(request["jobs"]):
    say(step=f"Drawing {i + 1} of {len(request['jobs'])}")
    more = {"image_paths": images} if images else {}
    picture = model.generate_image(seed=job["seed"], prompt=job["prompt"], num_inference_steps=request.get("steps", 4), width=request["width"], height=request["height"], guidance=1.0, **more)
    picture.image.save(job["out"])
    del picture
    gc.collect()
    mx.clear_cache()
    say(done=job["out"], seed=job["seed"], gigabytes=round(mx.get_peak_memory() / 1e9, 1))
for file in made:
    os.remove(file)
