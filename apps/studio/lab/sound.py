"""Words → sound effects (MOSS-SoundEffect 2) or a speaking voice (Kokoro); and sound → what one hears in it (Audio Spectrogram Transformer). Started by lab.ts in its own environment."""
import json, os, sys, types, wave

HOME, WEIGHTS = sys.argv[1], sys.argv[2]
request = json.load(open(sys.argv[3]))
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HOME=os.path.join(HOME, "hf"), PYTORCH_ENABLE_MPS_FALLBACK="1", TORCH_COMPILE_DISABLE="1", TORCHDYNAMO_DISABLE="1")
say = lambda **o: print("@" + json.dumps(o), flush=True)

import numpy as np
import torch

# New versions of torch are without this old speed-up; the function itself does the same.
if not hasattr(torch.jit, "script"):
    torch.jit.script = lambda f, *a, **k: f

device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"


def save(file, samples, rate):
    samples = np.asarray(samples, dtype=np.float32)
    with wave.open(file, "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(rate)
        f.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())


def effects():
    # Its sound decoder asks a big audio package for two small things only.
    class Model(torch.nn.Module):
        @classmethod
        def load(cls, file):
            saved = torch.load(file, "cpu", weights_only=True)
            model = cls(**saved["metadata"]["kwargs"])
            model.load_state_dict(saved["state_dict"])
            return model

        device = property(lambda self: next(self.parameters()).device)

    tools, ml = types.ModuleType("audiotools"), types.ModuleType("audiotools.ml")
    tools.AudioSignal, ml.BaseModel, tools.ml = type("AudioSignal", (), {}), Model, ml
    sys.modules.update({"audiotools": tools, "audiotools.ml": ml})
    sys.path.insert(0, os.path.join(HOME, "moss-tts"))
    # Numbers of 64 bits do not exist on a Mac GPU: calculate with them on the CPU, and give the GPU 32 bits.
    from moss_soundeffect_v2.diffsynth.models import wan_audio_dit, wan_video_dit

    def patch(m):
        time, turns = m.sinusoidal_embedding_1d, m.precompute_freqs_cis
        m.sinusoidal_embedding_1d = lambda dim, position: time(dim, position.cpu()).to(position.device)
        m.precompute_freqs_cis = lambda *a, **k: turns(*a, **k).to(torch.complex64)

    # Other files of the model hold the time function by name.
    old = {m.sinusoidal_embedding_1d: m for m in (wan_audio_dit, wan_video_dit)}
    patch(wan_audio_dit); patch(wan_video_dit)
    for m in list(sys.modules.values()):
        if getattr(m, "__name__", "").startswith("moss_soundeffect_v2") and getattr(m, "sinusoidal_embedding_1d", None) in old:
            m.sinusoidal_embedding_1d = old[m.sinusoidal_embedding_1d].sinusoidal_embedding_1d
    from moss_soundeffect_v2 import MossSoundEffectPipeline

    say(step="Loading the sound model")
    pipe = MossSoundEffectPipeline.from_pretrained(os.path.join(WEIGHTS, "moss"), torch_dtype=torch.bfloat16, device=device)
    pipe.engine.vae.float()
    for i, job in enumerate(request["effects"]):
        say(step=f"Making sound {i + 1} of {len(request['effects'])}")
        # It always makes 30 seconds and cuts them (a shorter window sounds bad), so a short sound costs the same.
        out = pipe(prompt=job["text"], seconds=job["seconds"], num_inference_steps=request.get("steps", 30), seed=job["seed"], progress_bar_cmd=lambda x: x)
        save(job["out"], out.float().cpu().numpy().reshape(-1), pipe.sample_rate)
        say(made=job["out"], seed=job["seed"])
    del pipe


def voice():
    from kokoro import KModel, KPipeline

    say(step="Loading the voice")
    home = os.path.join(WEIGHTS, "kokoro")
    model = KModel(repo_id="hexgrad/Kokoro-82M", config=os.path.join(home, "config.json"), model=os.path.join(home, "kokoro-v1_0.pth")).eval()
    for job in request["voice"]:
        name = job["voice"]
        speak = KPipeline(lang_code=name[0], repo_id="hexgrad/Kokoro-82M", model=model)
        parts, sounds, at = [], [], 0.0
        for part in speak(job["text"], voice=os.path.join(home, "voices", f"{name}.pt"), speed=job.get("speed", 1)):
            audio = part.audio.numpy()
            for token in part.tokens or []:
                if token.start_ts is None or token.end_ts is None or not token.phonemes:
                    continue
                sounds.append([round(at + token.start_ts, 3), round(at + token.end_ts, 3), token.phonemes, token.text])
            parts.append(audio)
            at += len(audio) / 24000
        if not parts:
            raise SystemExit("These words have nothing to say.")
        save(job["out"], np.concatenate(parts), 24000)
        say(done=job["out"], seconds=round(at, 3), sounds=sounds)


def listen():
    from transformers import ASTFeatureExtractor, ASTForAudioClassification

    home = os.path.join(WEIGHTS, "ear")
    ready, model = ASTFeatureExtractor.from_pretrained(home), ASTForAudioClassification.from_pretrained(home).eval()
    names, rate = model.config.id2label, 16000

    def heard(parts, least):
        """Most certain first. General words say little: leave them out when there is a better one."""
        with torch.inference_mode():
            all_sure = torch.sigmoid(model(**ready([p for p in parts], sampling_rate=rate, return_tensors="pt")).logits)
        out = []
        for sure in all_sure:
            best = [(names[int(i)], round(float(sure[i]), 2)) for i in sure.argsort(descending=True)[:8] if sure[i] >= least]
            out.append({name: k for name, k in best[:5]})
        return out

    for file in request["listen"]:
        with wave.open(file) as f:
            samples = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float32) / 32768
        long, step = 10 * rate, 2 * rate
        whole = heard([samples[:long]], 0.05)[0]
        moments = []
        if request.get("moments") and len(samples) > step:
            starts = list(range(0, max(1, len(samples) - rate // 2), step))
            for i in range(0, len(starts), 8):
                some = starts[i : i + 8]
                for at, h in zip(some, heard([samples[a : a + step] for a in some], 0.15)):
                    moments.append({"atMs": at * 1000 // rate, "hears": h})
        say(done=file, hears=whole, moments=moments)


if request.get("effects"):
    effects()
if request.get("voice"):
    voice()
if request.get("listen"):
    listen()
