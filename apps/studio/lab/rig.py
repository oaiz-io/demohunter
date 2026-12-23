"""A 3D model → the same model with a skeleton, with SkinTokens (VAST-AI, Tsinghua). Started by lab.ts in its own environment.

The .glb keeps its meshes, materials and textures byte for byte: joints and weights are added to it. No Blender is used.
"""
import json, os, sys, types

HOME, WEIGHTS = sys.argv[1], sys.argv[2]
request = json.load(open(sys.argv[3]))
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TOKENIZERS_PARALLELISM="false", PYTORCH_ENABLE_MPS_FALLBACK="1")
sys.path.insert(0, os.path.join(HOME, "skintokens"))
os.chdir(WEIGHTS)
# Its code opens weights and settings from one folder.
if not os.path.lexists("configs"):
    os.symlink(os.path.join(HOME, "skintokens", "configs"), "configs")

import numpy as np
import torch
import torch.nn.functional as F

say = lambda **o: print("@" + json.dumps(o), flush=True)
device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"


# SkinTokens asks for the package flash-attn, which exists for NVIDIA only. PyTorch's own attention gives the same result.
def attention(q, k, v, *_, **__):
    q, k, v = (t.permute(0, 2, 1, 3) for t in (q, k, v))
    if q.shape[1] != k.shape[1]:
        k, v = (t.repeat_interleave(q.shape[1] // t.shape[1], dim=1) for t in (k, v))
    dtype = torch.promote_types(q.dtype, k.dtype)
    return F.scaled_dot_product_attention(q.to(dtype), k.to(dtype), v.to(dtype)).permute(0, 2, 1, 3), None


shim = types.ModuleType("flash_attn_interface")
shim.flash_attn_func = attention
sys.modules["flash_attn_interface"] = shim
sys.modules.setdefault("bpy", types.ModuleType("bpy"))

import transformers

make = transformers.AutoModelForCausalLM.from_config
transformers.AutoModelForCausalLM.from_config = lambda config, attn_implementation=None, **k: make(config, attn_implementation="sdpa", **k)
if device != "cuda":
    torch.cuda.get_device_name = lambda *a, **k: device
    # The code asks for CUDA's automatic precision; on another GPU the weights' own precision is used.
    autocast = torch.autocast
    torch.autocast = lambda *a, **k: autocast(device_type=device if device == "mps" else "cpu", dtype=torch.bfloat16, enabled=k.get("enabled", True))

from src.data.transform import Transform
from src.model.spec import ModelInput
from src.model.tokenrig import TokenRig
from src.rig_package.info.asset import Asset
from src.tokenizer.parse import get_tokenizer

source = request["model"]
raw = open(source, "rb").read()
size = int.from_bytes(raw[12:16], "little")
gltf = json.loads(raw[20:20 + size])
blob = raw[28 + size:28 + size + int.from_bytes(raw[20 + size:24 + size], "little")]
nodes, top_nodes = gltf["nodes"], gltf["scenes"][gltf.get("scene", 0)]["nodes"]

# ---- all primitives as one mesh, in the glTF world (Y up, facing +Z) ----
DTYPE = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read(i):
    a = gltf["accessors"][i]
    v = gltf["bufferViews"][a["bufferView"]]
    d, w = np.dtype(DTYPE[a["componentType"]]), WIDTH[a["type"]]
    start, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or d.itemsize * w
    if a["count"] < 1 or start < 0 or step < d.itemsize * w or start + (a["count"] - 1) * step + d.itemsize * w > len(blob):
        raise ValueError("The .glb is damaged: a list of numbers goes past its end.")
    rows = np.lib.stride_tricks.as_strided(np.frombuffer(blob, np.uint8)[start:], (a["count"], d.itemsize * w), (step, 1))
    return np.frombuffer(rows.tobytes(), d).reshape(a["count"], w)


def local(node):
    if node.get("matrix"):
        return np.array(node["matrix"], float).reshape(4, 4).T
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    m = np.eye(4)
    m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(node.get("scale", [1, 1, 1]))
    m[:3, 3] = node.get("translation", [0, 0, 0])
    return m


world = {}


def walk(i, parent):
    world[i] = parent @ local(nodes[i])
    for c in nodes[i].get("children", []):
        walk(c, world[i])


for root in top_nodes:
    walk(root, np.eye(4))
pieces, points, faces, count = [], [], [], 0
for i, node in enumerate(nodes):
    if "mesh" not in node or i not in world:
        continue
    for p in gltf["meshes"][node["mesh"]]["primitives"]:
        at = read(p["attributes"]["POSITION"]).astype(float)
        at = at @ world[i][:3, :3].T + world[i][:3, 3]
        index = read(p["indices"]).reshape(-1, 3).astype(np.int64) if "indices" in p else np.arange(len(at)).reshape(-1, 3)
        pieces.append((i, p, count, len(at)))
        points.append(at)
        faces.append(index + count)
        count += len(at)
points, faces = np.concatenate(points), np.concatenate(faces)

say(step="Loading the rig model")
model = TokenRig.load_from_system_checkpoint(checkpoint_path=os.path.join(WEIGHTS, "experiments/articulation_xl_quantization_256_token_4/grpo_1400.ckpt")).to(device).eval()
model.tokenizer_config and get_tokenizer(**model.tokenizer_config)
transform = Transform.parse(**model.transform_config["predict_transform"])

# SkinTokens learned from Blender's axes: Z up. And it looks at the surface, not at the seams of the texture.
to_blender = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
welded, same = np.unique(np.round(points / np.ptp(points, axis=0).max(), 5), axis=0, return_inverse=True)
same = same.reshape(-1)
first = np.zeros(len(welded), np.int64)
first[same[::-1]] = np.arange(len(points))[::-1]
v = (points[first] @ to_blender.T).astype(np.float32)
f = same[faces]
f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]

best = None
for attempt, seed in enumerate(request.get("seeds", [1, 2, 3])):
    say(step=f"Finding the skeleton (seed {seed})")
    torch.manual_seed(seed)
    np.random.seed(seed)
    asset = Asset(vertices=v.copy(), faces=f.copy().astype(np.int32), cls=None, path=source)
    transform.apply(asset)
    batch = model.process_fn([ModelInput(asset=asset, tokens=None)])[0]
    options = dict(max_length=2048, top_k=5, top_p=0.95, temperature=1.0, repetition_penalty=2.0, num_return_sequences=1, num_beams=request.get("beams", 10), do_sample=True)
    try:
        with torch.inference_mode():
            out = model.generate(vertices=batch["vertices"].to(device), normals=batch["normals"].to(device), cls=request.get("kind", "articulation"), **options)
    except Exception as error:
        say(step=f"Seed {seed} gave no skeleton: {error}")
        continue
    if out.skin_pred is None:
        continue
    joints, parents = np.array(out.detokenize_output.joints, float), np.array([-1 if p is None else p for p in out.detokenize_output.parents])
    best = (asset, batch["vertices"].float().cpu().numpy(), out.skin_pred.float().cpu().numpy(), joints, parents, seed)
    break
if best is None:
    raise SystemExit("No skeleton was found for this model.")
asset, sampled, skin, joints, parents, seed = best

# Back from the size that the model works in: solve scale and shift from the vertices.
a, b = asset.vertices, v
scale = np.ptp(b, axis=0).max() / np.ptp(a, axis=0).max()
shift = b.mean(0) - a.mean(0) * scale
joints = (joints * scale + shift) @ to_blender
from scipy.spatial import cKDTree

d, near = cKDTree(sampled).query(asset.vertices, k=8)
w = 1 / (d + 1e-8)
weights = np.einsum("nk,nkj->nj", w / w.sum(1, keepdims=True), skin[near])


def tidy(weights):
    """A hoof beside the other hoof, or a tail beside a leg, can get the wrong bone: near in space, far along the skin."""
    from scipy.sparse import coo_matrix, diags
    from scipy.sparse.csgraph import connected_components, dijkstra

    n, size = len(v), float(np.ptp(v, axis=0).max())
    a, b = np.concatenate([f[:, 0], f[:, 1], f[:, 2]]), np.concatenate([f[:, 1], f[:, 2], f[:, 0]])
    length = np.maximum(np.linalg.norm(v[a] - v[b], axis=1), size * 1e-5)
    # Pieces that only touch (a separate eye, a button) are joined to the nearest skin.
    _, piece = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), False)
    count = np.bincount(piece)
    main = piece == count.argmax()
    if not main.all():
        far, close = cKDTree(v[main]).query(v[~main])
        order, own = np.lexsort((far, piece[~main])), piece[~main]
        _, first = np.unique(own[order], return_index=True)
        pick = order[first]
        a, b = np.concatenate([a, np.flatnonzero(~main)[pick]]), np.concatenate([b, np.flatnonzero(main)[close[pick]]])
        length = np.concatenate([length, np.maximum(far[pick], size * 1e-5)])
    i, j, d = np.concatenate([a, b]), np.concatenate([b, a]), np.concatenate([length, length])
    order = np.lexsort((d, j, i))
    i, j, d = i[order], j[order], d[order]
    one = np.r_[True, (i[1:] != i[:-1]) | (j[1:] != j[:-1])]
    skinway = coo_matrix((d[one], (i[one], j[one])), (n, n)).tocsr()
    # Each bone rules one connected area: a large one that is near the bone. The rest of its area goes to the neighbours.
    bone_at = joints @ to_blender.T

    def nearness(bone, points):
        """How far points are from a bone: from its joint to the joints that hang on it."""
        out = np.linalg.norm(points - bone_at[bone], axis=1)
        for end in bone_at[parents == bone]:
            way = end - bone_at[bone]
            t = np.clip((points - bone_at[bone]) @ way / max(way @ way, 1e-12), 0, 1)
            out = np.minimum(out, np.linalg.norm(points - bone_at[bone] - t[:, None] * way, axis=1))
        return out

    apart = np.stack([nearness(bone, v) for bone in range(len(joints))], 1)
    # How much farther this bone is than the nearest one: about 1 for a bone inside this part of the body.
    apart = apart / (apart.min(1, keepdims=True) + size * 0.006)
    weights = weights * np.clip(1.7 - apart / 2.8, 0, 1) + 1e-9 / (1 + apart)
    ruler = weights.argmax(1)
    s, t = skinway.nonzero()
    alike = ruler[s] == ruler[t]
    _, area = connected_components(coo_matrix((np.ones(alike.sum()), (s[alike], t[alike])), (n, n)), False)
    sizes, good = np.bincount(area), np.zeros(n, bool)
    for bone in np.unique(ruler):
        mine = np.flatnonzero(ruler == bone)
        areas, which = np.unique(area[mine], return_inverse=True)
        far = np.bincount(which, apart[mine, bone]) / np.bincount(which)
        best = (sizes[areas] / np.maximum(1, far) ** 3).argmax()
        if far[best] < 2.5:
            good |= area == areas[best]
    around = diags(1 / np.maximum(1, np.diff(skinway.indptr))) @ (skinway > 0).astype(float)
    known = good.copy()
    weights = np.where(known[:, None], weights, 0)
    while not known.all():
        reach = around @ known.astype(float)
        new = ~known & (reach > 0)
        if not new.any():
            break
        weights[new] = (around @ weights)[new] / reach[new, None]
        known |= new
    # And it has no say far along the skin from that area.
    ruler = weights.argmax(1)
    for bone in np.unique(top_bones(weights)):
        own = np.flatnonzero(ruler == bone)
        if len(own):
            away = dijkstra(skinway, indices=own, min_only=True, limit=size * 0.08)
            weights[:, bone] *= np.clip(1.6 - away / (size * 0.05), 0, 1) if np.isfinite(away).any() else 1
        else:
            weights[:, bone] = 0
    for _ in range(4):
        weights = 0.5 * weights + 0.5 * (around @ weights)
    return weights * (np.clip(1.7 - apart / 2.8, 0, 1) + 1e-6)


def top_bones(weights):
    return np.flatnonzero(weights.max(0) > 0)


weights = tidy(weights)[same]
top = np.argsort(-weights, axis=1)[:, :4]
value = np.take_along_axis(weights, top, 1)
value[value < 0.02] = 0
empty = value.sum(1) <= 0
value[empty, 0] = 1
value = (value / value.sum(1, keepdims=True)).astype(np.float32)
top = np.where(value > 0, top, 0).astype(np.uint8 if len(joints) < 256 else np.uint16)

# ---- write joints and weights into the .glb ----
data = bytearray(blob)


def add(array, kind, target=None, **more):
    while len(data) % 4:
        data.append(0)
    gltf["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": array.nbytes, **({"target": target} if target else {})})
    data.extend(array.tobytes())
    code = next(k for k, t in DTYPE.items() if np.dtype(t) == array.dtype)
    gltf["accessors"].append({"bufferView": len(gltf["bufferViews"]) - 1, "componentType": code, "count": len(array), "type": kind, **more})
    return len(gltf["accessors"]) - 1


base = len(nodes)
for j, parent in enumerate(parents):
    children = [base + int(k) for k in np.flatnonzero(parents == j)]
    nodes.append({"name": f"bone_{j}", "translation": [float(x) for x in joints[j] - (joints[parent] if parent >= 0 else 0)], **({"children": children} if children else {})})
top_nodes += [base + int(j) for j in np.flatnonzero(parents < 0)]
binds = np.tile(np.eye(4, dtype=np.float32), (len(joints), 1, 1))
binds[:, 3, :3] = -joints  # column-major
gltf["skins"] = [{"joints": [base + j for j in range(len(joints))], "skeleton": base + int(np.argmin(parents)), "inverseBindMatrices": add(binds.reshape(-1, 16), "MAT4")}]
for i, p, start, size in pieces:
    a = p["attributes"]
    # A skinned mesh stands in the world of its joints: put its node's own place into the vertices.
    if not np.allclose(world[i], np.eye(4)):
        at = points[start:start + size].astype(np.float32)
        a["POSITION"] = add(at, "VEC3", 34962, min=at.min(0).tolist(), max=at.max(0).tolist())
        if "NORMAL" in a:
            n = read(a["NORMAL"]) @ np.linalg.inv(world[i][:3, :3])
            a["NORMAL"] = add((n / np.maximum(1e-9, np.linalg.norm(n, axis=1, keepdims=True))).astype(np.float32), "VEC3", 34962)
    a["JOINTS_0"] = add(top[start:start + size], "VEC4", 34962)
    a["WEIGHTS_0"] = add(value[start:start + size], "VEC4", 34962)
for i in {i for i, *_ in pieces}:
    nodes[i]["skin"] = 0
    for key in ("matrix", "translation", "rotation", "scale"):
        nodes[i].pop(key, None)
    for other in nodes:
        if i in other.get("children", []):
            other["children"].remove(i)
            if not other["children"]:
                del other["children"]
            top_nodes.append(i)
gltf["buffers"] = [{"byteLength": len(data)}]
text = json.dumps(gltf, separators=(",", ":")).encode()
text += b" " * (-len(text) % 4)
data += bytes(-len(data) % 4)
with open(request["out"], "wb") as f:
    f.write(b"glTF" + (2).to_bytes(4, "little") + (28 + len(text) + len(data)).to_bytes(4, "little"))
    f.write(len(text).to_bytes(4, "little") + b"JSON" + text + len(data).to_bytes(4, "little") + b"BIN\0" + bytes(data))
say(done=request["out"], joints=len(joints), seed=seed)
