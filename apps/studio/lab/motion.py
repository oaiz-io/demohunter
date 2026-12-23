"""Words → human motion, with Kimodo (NVIDIA). Started by lab.ts in its own environment.

Reads a request (JSON file), writes one motion file per take. A motion holds, for each frame, how far every joint is turned in the
world from a T-pose that faces +Z, and where the hips are. It says nothing about one character, so every actor can play it.
"""
import json, os, sys

HOME, WEIGHTS = sys.argv[1], sys.argv[2]
request = json.load(open(sys.argv[3]))
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", CHECKPOINT_DIR=WEIGHTS, TOKENIZERS_PARALLELISM="false")
sys.path[:0] = [os.path.join(HOME, "kimodo"), os.path.join(HOME, "adapter")]

import numpy as np
import torch
import transformers

# New versions of PyTorch have no TorchScript; the functions work without it.
if not hasattr(torch.jit, "script"):
    torch.jit.script = lambda f=None, **k: f

say = lambda **o: print("@" + json.dumps(o), flush=True)
device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() and request.get("gpu", True) else "cpu"

# The adapter's file names its base model by its public name: give it the local folder.
config = json.load(open(os.path.join(WEIGHTS, "adapter", "config.json")))
base = config["base_model_name_or_path"]
for kind in (transformers.AutoModel, transformers.AutoTokenizer):
    load = kind.from_pretrained
    setattr(kind, "from_pretrained", lambda name, *a, _load=load, **k: _load(os.path.join(WEIGHTS, "encoder") if name == base else name, *a, **k))

from kimodo.constraints import EndEffectorConstraintSet, FullBodyConstraintSet, Root2DConstraintSet
from kimodo.model.load_model import load_model
from kimodo_qwen_encoder import QwenKimodoEncoder

say(step="Loading the motion model")
encoder = QwenKimodoEncoder.from_pretrained(os.path.join(WEIGHTS, "adapter"), device="cpu", dtype="float32")
if device == "mps":
    torch.set_default_dtype(torch.float32)
    os.environ["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"


class Words(torch.nn.Module):
    """The text encoder stays on the CPU: one short sentence."""

    def __init__(self, inner):
        super().__init__()
        self.inner = [inner]

    def forward(self, texts):
        out = self.inner[0](texts)
        return tuple(o.to(device) if hasattr(o, "to") else o for o in out) if isinstance(out, tuple) else out.to(device)

    def to(self, *a, **k):
        return self


# Read on the CPU: some tables are 64-bit, which the GPU of a Mac does not have.
model = load_model("Kimodo-SOMA-RP-v1.2", device="cpu", text_encoder=Words(encoder))
for part in model.modules():
    for name, table in part.named_buffers(recurse=False):
        if table is not None and table.dtype == torch.float64:
            setattr(part, name, table.float())
model.device = device
model.to(device)
fps = float(model.fps)
skeleton = model.skeleton
KEEP = ["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head", "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand",
        "LeftLeg", "LeftShin", "LeftFoot", "LeftToeBase", "RightLeg", "RightShin", "RightFoot", "RightToeBase"]

phrases = request["phrases"]
counts = [max(8, round(p["seconds"] * fps)) for p in phrases]
total = sum(counts)
at = lambda seconds: int(min(total - 1, max(0, round(seconds * fps))))


def matrix(q):
    x, y, z, w = (np.asarray(q, dtype=np.float64) / np.linalg.norm(q))
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def quaternions(m):
    """[..., 3, 3] → [..., xyzw], the largest component first for a stable result."""
    m = np.asarray(m, dtype=np.float64)
    t = np.stack([m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2], m[..., 1, 1] - m[..., 0, 0] - m[..., 2, 2], m[..., 2, 2] - m[..., 0, 0] - m[..., 1, 1], m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2]], -1)
    a, b, c = m[..., 2, 1] - m[..., 1, 2], m[..., 0, 2] - m[..., 2, 0], m[..., 1, 0] - m[..., 0, 1]
    d, e, f = m[..., 1, 0] + m[..., 0, 1], m[..., 2, 0] + m[..., 0, 2], m[..., 2, 1] + m[..., 1, 2]
    one = 1 + t
    options = np.stack([np.stack([one[..., 0], d, e, a], -1), np.stack([d, one[..., 1], f, b], -1), np.stack([e, f, one[..., 2], c], -1), np.stack([a, b, c, one[..., 3]], -1)], -2)
    q = np.take_along_axis(options, np.argmax(t, -1)[..., None, None], -2)[..., 0, :]
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def limits(ends):
    """The path and the poses that the motion must go through. ends: where on the floor a pose stands that has no place of its own; None leaves such a pose out."""
    out = []
    path = request.get("path") or []
    if path:
        times = [p["at"] for p in path]
        frames = np.arange(at(times[0]), at(times[-1]) + 1) if request.get("follow", True) and len(path) > 1 else np.array(sorted({at(t) for t in times}))
        from scipy.interpolate import PchipInterpolator

        def through(key):
            values = [p[key] for p in path]
            return np.full(len(frames), values[0], dtype=float) if len(path) == 1 else PchipInterpolator(times, values)(np.clip(frames / fps, times[0], times[-1]))

        if any("facing" in p for p in path):
            turns = [p for p in path if "facing" in p]
            where = torch.tensor([at(p["at"]) for p in turns])
            xz = torch.tensor([[p["x"], p["z"]] for p in turns], dtype=torch.float32, device=device)
            a = torch.tensor([np.radians(p["facing"]) for p in turns], dtype=torch.float32, device=device)
            out.append(Root2DConstraintSet(skeleton, where, xz, global_root_heading=torch.stack([torch.cos(a), torch.sin(a)], -1)))
        out.append(Root2DConstraintSet(skeleton, torch.tensor(frames), torch.tensor(np.stack([through("x"), through("z")], -1), dtype=torch.float32, device=device)))
    for pose in request.get("poses") or []:
        if "x" not in pose and ends is None:
            continue
        saved = pose["pose"]
        names = list(skeleton.bone_order_names)
        world = {n: matrix(q) for n, q in zip(saved["joints"], saved["rotations"])}
        parents = [int(p) for p in skeleton.joint_parents]
        turn = np.zeros((len(names), 3, 3))
        for j, name in enumerate(names):
            turn[j] = world.get(name, turn[parents[j]] if parents[j] >= 0 else np.eye(3))
        local = np.stack([turn[j] if parents[j] < 0 else turn[parents[j]].T @ turn[j] for j in range(len(names))])
        hips = np.array(saved["root"], dtype=float)
        hips[[0, 2]] = (pose["x"], pose["z"]) if "x" in pose else ends[at(pose["at"])]
        rotations, positions, _ = skeleton.fk(torch.tensor(local[None], dtype=torch.float32, device=device), torch.tensor(hips[None], dtype=torch.float32, device=device))
        frame, ground = torch.tensor([at(pose["at"])]), torch.tensor(hips[None][:, [0, 2]], dtype=torch.float32, device=device)
        if pose.get("only"):
            out.append(EndEffectorConstraintSet(skeleton, frame, positions, rotations, ground, joint_names=pose["only"]))
        else:
            out.append(FullBodyConstraintSet(skeleton, frame, positions, rotations, ground))
    return out


for take, seed in enumerate(request["seeds"]):
    say(step=f"Take {take + 1} of {len(request['seeds'])} (seed {seed})")
    np.random.seed(seed)
    path = request.get("path") or []
    first = torch.tensor([np.radians(path[0].get("facing", 0.0))], dtype=torch.float32, device=device) if path else None

    def play(ends):
        torch.manual_seed(seed)
        return model([p["text"] for p in phrases], counts, constraint_lst=limits(ends), num_denoising_steps=request.get("steps", 100), num_samples=1, multi_prompt=True, post_processing=False,
                    first_heading_angle=first, cfg_weight=request.get("strength", [2.0, 2.0]), return_numpy=True, progress_bar=lambda x: x)

    with torch.inference_mode():
        ends = None
        if any("x" not in p for p in request.get("poses") or []):
            # How far do the words take the body? The last pose then stands there.
            draft = np.asarray(play(None)["posed_joints"])
            ends = draft.reshape(-1, *draft.shape[-2:])[:, 0][:, [0, 2]]
        out = play(ends)
    one = {k: np.asarray(v)[0] if np.asarray(v).ndim and np.asarray(v).shape[0] == 1 else np.asarray(v) for k, v in out.items()}
    order = list(model.output_skeleton.bone_order_names)
    pick = [order.index(n) for n in KEEP]
    turns = quaternions(one["global_rot_mats"][:, pick])
    # q and -q are the same turn: keep neighbours on one side, so blends go the short way.
    for f in range(1, len(turns)):
        turns[f][np.sum(turns[f] * turns[f - 1], -1) < 0] *= -1
    joints = one["posed_joints"]
    contact = one["foot_contacts"]
    rest = model.output_skeleton.neutral_joints.cpu().numpy()
    json.dump({
        "format": "demohunter.body-motion", "version": 1, "fps": fps, "frames": len(turns), "joints": KEEP,
        "hips": round(float(rest[order.index("Hips"), 1] - rest[[order.index("LeftToeBase"), order.index("RightToeBase")], 1].min()), 4),
        "root": np.round(joints[:, 0], 4).tolist(), "rotations": np.round(turns, 4).reshape(len(turns), -1).tolist(),
        "contacts": [[int(c) for c in row] for row in (contact[:, [0, 1, contact.shape[1] // 2, contact.shape[1] // 2 + 1]] > 0.5)],
        "phrases": phrases, "seed": seed, "model": "Kimodo-SOMA-RP-v1.2",
    }, open(request["out"][take], "w"), separators=(",", ":"))
    say(done=request["out"][take])
