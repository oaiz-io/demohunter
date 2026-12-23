/** Reads and writes binary glTF (.glb): just what actors need. */
export interface GltfNode { name?: string; children?: number[]; mesh?: number; skin?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }
interface Accessor { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[]; sparse?: unknown }
export interface Gltf {
  asset: { version: string; generator?: string };
  scene?: number;
  scenes?: { nodes: number[] }[];
  nodes?: GltfNode[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; material?: number; extensions?: Record<string, unknown> }[] }[];
  skins?: { joints: number[]; inverseBindMatrices?: number; skeleton?: number }[];
  accessors?: Accessor[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
  buffers?: { byteLength: number; uri?: string }[];
  animations?: { name?: string; channels: { sampler: number; target: { node?: number; path: string } }[]; samplers: { input: number; output: number; interpolation?: string }[] }[];
  materials?: Record<string, unknown>[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  [other: string]: unknown;
}
export interface Glb { json: Gltf; bin: Buffer }

export function readGlb(data: Buffer, what = "The file"): Glb {
  if (data.length < 20 || data.readUInt32LE(0) !== 0x46546c67 || data.readUInt32LE(4) !== 2) throw new Error(`${what} is not a .glb (binary glTF 2.0).`);
  let json: Gltf | undefined, bin = Buffer.alloc(0);
  for (let at = 12; at + 8 <= data.length; ) {
    const length = data.readUInt32LE(at), kind = data.readUInt32LE(at + 4), body = data.subarray(at + 8, at + 8 + length);
    if (body.length !== length) throw new Error(`${what} ends too early.`);
    if (kind === 0x4e4f534a) json = JSON.parse(body.toString("utf8")) as Gltf;
    else if (kind === 0x004e4942 && !bin.length) bin = Buffer.from(body);
    at += 8 + length;
  }
  if (!json) throw new Error(`${what} has no glTF data.`);
  if (json.buffers?.some((b) => b.uri) || json.images?.some((i) => i.uri && !i.uri.startsWith("data:"))) throw new Error(`${what} needs other files. Export it as one .glb with everything inside.`);
  return { json, bin };
}

export function writeGlb({ json, bin }: Glb): Buffer {
  const pad = (b: Buffer, fill: number) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const body = pad(bin, 0);
  json.buffers = body.length ? [{ byteLength: body.length }] : [];
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20), head = (n: number, kind: number) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.writeUInt32LE(kind, 4); return b; };
  const parts = [head(text.length, 0x4e4f534a), text, ...(body.length ? [head(body.length, 0x004e4942), body] : [])];
  const start = Buffer.alloc(12);
  start.writeUInt32LE(0x46546c67, 0); start.writeUInt32LE(2, 4); start.writeUInt32LE(12 + parts.reduce((n, p) => n + p.length, 0), 8);
  return Buffer.concat([start, ...parts]);
}

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** An accessor's numbers, as they are meant (normalized integers become 0..1). */
export function numbers({ json, bin }: Glb, index: number): Float64Array {
  const a = json.accessors?.[index], width = SIZE[a?.type ?? ""];
  // The file is data from anywhere: its counts may not ask for more than it has.
  if (!a || !width || !Number.isSafeInteger(a.count) || a.count < 0 || a.count * width > 50_000_000) throw new Error("The .glb is damaged: a list of numbers has no correct size.");
  if (a.bufferView === undefined) return new Float64Array(a.count * width);
  const v = json.bufferViews?.[a.bufferView], start = (v?.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const [bytes, read, most] = {
    5120: [1, (at: number) => bin.readInt8(at), 127], 5121: [1, (at: number) => bin.readUInt8(at), 255], 5122: [2, (at: number) => bin.readInt16LE(at), 32767],
    5123: [2, (at: number) => bin.readUInt16LE(at), 65535], 5125: [4, (at: number) => bin.readUInt32LE(at), 1], 5126: [4, (at: number) => bin.readFloatLE(at), 1],
  }[a.componentType] as [number, (at: number) => number, number] | undefined ?? [0, () => 0, 1];
  if (!bytes) throw new Error("The .glb is damaged: unknown kind of numbers.");
  const step = v?.byteStride || bytes * width;
  if (!v || !(start >= 0) || !(step >= bytes * width) || (a.count && start + (a.count - 1) * step + bytes * width > bin.length)) throw new Error("The .glb is damaged: a list of numbers goes past its end.");
  const out = new Float64Array(a.count * width);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) out[i * width + k] = read(start + i * step + k * bytes) / (a.normalized ? most : 1);
  return out;
}
/** Adds data and gives its accessor. */
export function addNumbers(glb: Glb, data: Float32Array | Uint16Array | Uint32Array, type: keyof typeof SIZE & string, extra: Partial<Accessor> = {}): number {
  const { json } = glb, pad = (4 - (glb.bin.length % 4)) % 4, at = glb.bin.length + pad;
  glb.bin = Buffer.concat([glb.bin, Buffer.alloc(pad), Buffer.from(data.buffer, data.byteOffset, data.byteLength)]);
  (json.bufferViews ??= []).push({ buffer: 0, byteOffset: at, byteLength: data.byteLength });
  return (json.accessors ??= []).push({ bufferView: json.bufferViews.length - 1, componentType: data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125, count: data.length / SIZE[type]!, type, ...extra }) - 1;
}

/* ----- 4×4 matrices, columns first, as in glTF ----- */
export type Mat = number[];
export const multiply = (a: Mat, b: Mat): Mat => Array.from({ length: 16 }, (_, i) => { const r = i % 4, c = i - r; return a[r]! * b[c]! + a[r + 4]! * b[c + 1]! + a[r + 8]! * b[c + 2]! + a[r + 12]! * b[c + 3]!; });
export function matrixOf(n: GltfNode): Mat {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [i, j, k] = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y! * y! + z! * z!)) * a!, 2 * (x! * y! + z! * w!) * a!, 2 * (x! * z! - y! * w!) * a!, 0,
    2 * (x! * y! - z! * w!) * b!, (1 - 2 * (x! * x! + z! * z!)) * b!, 2 * (y! * z! + x! * w!) * b!, 0,
    2 * (x! * z! + y! * w!) * c!, 2 * (y! * z! - x! * w!) * c!, (1 - 2 * (x! * x! + y! * y!)) * c!, 0,
    i!, j!, k!, 1,
  ];
}
export const point = (m: Mat, x: number, y: number, z: number): [number, number, number] => [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];
/** Every node's parent (-1 for none) and its matrix in the world. */
export function worlds(json: Gltf): { parent: number[]; world: Mat[] } {
  const nodes = json.nodes ?? [], parent = nodes.map(() => -1), world: Mat[] = [];
  nodes.forEach((n, i) => n.children?.forEach((c) => (parent[c] = i)));
  const of = (i: number, depth = 0): Mat => {
    if (depth > 500) throw new Error("The model's nodes hang in a loop.");
    return (world[i] ??= parent[i]! < 0 ? matrixOf(nodes[i]!) : multiply(of(parent[i]!, depth + 1), matrixOf(nodes[i]!)));
  };
  nodes.forEach((_, i) => of(i));
  return { parent, world };
}
export interface Bone { name: string; parent: number; at: [number, number, number] }
/** The skeleton: each bone's name, parent bone and place in the world. Bones without a name get one, in the file too. */
export function skeletonOf({ json }: Glb): Bone[] {
  const joints = [...new Set((json.skins ?? []).flatMap((s) => s.joints))], { parent, world } = worlds(json);
  const used = new Set(json.nodes?.map((n) => n.name));
  joints.forEach((j, i) => { const n = json.nodes![j]!; if (!n.name) { let k = i; while (used.has(`bone_${k}`)) k++; n.name = `bone_${k}`; used.add(n.name); } });
  return joints.map((j) => {
    let p = parent[j]!;
    while (p >= 0 && !joints.includes(p)) p = parent[p]!;
    return { name: json.nodes![j]!.name!, parent: p < 0 ? -1 : joints.indexOf(p), at: point(world[j]!, 0, 0, 0) };
  });
}
/** The box around all meshes in the pose of the file. */
export function boundsOf(glb: Glb): { min: [number, number, number]; max: [number, number, number] } {
  const { world } = worlds(glb.json), min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  glb.json.nodes?.forEach((n, i) => {
    if (n.mesh === undefined) return;
    for (const p of glb.json.meshes![n.mesh]!.primitives) {
      const v = numbers(glb, p.attributes.POSITION!);
      // A skinned mesh stands where its bones are, whatever its node says.
      const m = n.skin !== undefined ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : world[i]!;
      for (let k = 0; k < v.length; k += 3) point(m, v[k]!, v[k + 1]!, v[k + 2]!).forEach((c, a) => { min[a] = Math.min(min[a]!, c); max[a] = Math.max(max[a]!, c); });
    }
  });
  return { min, max };
}
