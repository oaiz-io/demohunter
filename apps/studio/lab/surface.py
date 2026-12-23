"""The raw surface of the 3D model maker → a clean, closed model with a colour picture, on the CPU.

The raw surface has holes, loose pieces and triangles that face both ways, so
light and a skeleton do not work on it. A new skin is laid around it: the
distance to the raw surface on a grid, the inside filled, and the skin where
that distance is less than one cell.
"""
import numpy as np

SMOOTH = 8
HOLE = 2.4
SKY = 6


def sky(free):
    """In how many of 26 directions each place sees the open air. Inside a sleeve or a trouser leg it is few."""
    count = np.zeros(free.shape, np.uint8)
    for d in np.ndindex(3, 3, 3):
        d = np.array(d) - 1
        if not d.any():
            continue
        axis = int(np.argmax(np.abs(d)))
        planes, sums = np.moveaxis(free, axis, 0), np.moveaxis(count, axis, 0)
        a, b = np.delete(d, axis)
        cut = lambda k: (slice(max(0, k), min(0, k) or None), slice(max(0, -k), min(0, -k) or None))
        (ta, fa), (tb, fb) = cut(a), cut(b)
        before = np.ones(planes.shape[1:], bool)
        for i in range(len(planes)) if d[axis] > 0 else range(len(planes) - 1, -1, -1):
            now = planes[i].copy()
            now[ta, tb] &= before[fa, fb]
            sums[i] += now
            before = now
    return count


def skin(vertices, faces, cell):
    import igl
    from scipy import ndimage
    from skimage.measure import marching_cubes

    pad = 6
    low = vertices.min(0) - pad * cell
    shape = np.ceil((vertices.max(0) - low) / cell).astype(int) + pad
    # Only nodes near the surface need their exact distance.
    near = np.zeros(shape, bool)
    middles = vertices[faces].mean(1)
    for points in (vertices, middles):
        near[tuple(np.clip(np.round((points - low) / cell).astype(int), 0, shape - 1).T)] = True
    near = ndimage.binary_dilation(near, np.ones((3, 3, 3), bool), iterations=3)
    at = np.argwhere(near)
    square, _, _ = igl.point_mesh_squared_distance(low + at * cell, vertices, faces)
    away = np.full(shape, 4.0, np.float32)
    away[near] = np.minimum(4.0, np.sqrt(square) / cell)
    wall = 0.9
    # The outside must not come in through a hole: it goes where a ball of some cells can go, and a little farther.
    parts, _ = ndimage.label(away > HOLE)
    outside = ndimage.binary_dilation((parts == parts[0, 0, 0]) & (ndimage.gaussian_filter(sky(away > wall).astype(np.float32), 1.0) >= SKY), iterations=5, mask=away > wall)
    field = ndimage.gaussian_filter(np.where(outside | (away <= wall), np.minimum(away - wall, 1.5), -wall), 0.6)
    points, triangles, _, _ = marching_cubes(field, 0.0)
    points = low + points * cell
    a, b, c = (points[triangles[:, k]] for k in range(3))
    if np.einsum("ij,ij->i", a, np.cross(b, c)).sum() < 0:
        triangles = triangles[:, ::-1]
    triangles = triangles.astype(np.int64)
    # Back by the wall, evenly: the raw surface has layers, and going to the nearest one makes wrinkles.
    points = smooth(points, triangles, SMOOTH)
    return points - normals_of(points, triangles) * cell * wall * 0.7, triangles


def main_parts(points, triangles, least=0.004):
    """Without the loose crumbs."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    n = len(points)
    edges = np.vstack([triangles[:, [0, 1]], triangles[:, [1, 2]]])
    _, part = connected_components(coo_matrix((np.ones(len(edges)), (edges[:, 0], edges[:, 1])), (n, n)), directed=False)
    a, b, c = (points[triangles[:, k]] for k in range(3))
    area = np.bincount(part[triangles[:, 0]], np.linalg.norm(np.cross(b - a, c - a), axis=1))
    return triangles[area[part[triangles[:, 0]]] > least * area.sum()]


def smooth(points, triangles, times=2):
    """Taubin: takes the steps of the grid away and keeps the size."""
    m = around(triangles, len(points))
    for _ in range(times):
        for k in (0.5, -0.53):
            points = points + k * (m @ points - points)
    return points


def normals_of(points, triangles):
    a, b, c = (points[triangles[:, k]] for k in range(3))
    n = np.cross(b - a, c - a)
    out = np.zeros_like(points)
    for k in range(3):
        np.add.at(out, triangles[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-20)


def texels(points, normals, triangles, uvs, size):
    """The place on the model of every texel."""
    where = np.zeros((size, size, 3), np.float32)
    filled = np.zeros((size, size), bool)
    at = uvs * size - 0.5
    for t in triangles:
        q, p = at[t], points[t]
        x0, y0 = np.maximum(np.floor(q.min(0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(q.max(0)).astype(int), size - 1)
        if x1 < x0 or y1 < y0:
            continue
        d = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1])
        if abs(d) < 1e-12:
            continue
        x, y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        dx, dy = x - q[0, 0], y - q[0, 1]
        u = (dx * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * dy) / d
        v = ((q[1, 0] - q[0, 0]) * dy - dx * (q[1, 1] - q[0, 1])) / d
        inside = (u >= -0.02) & (v >= -0.02) & (u + v <= 1.02)
        if inside.any():
            u, v, x, y = u[inside], v[inside], x[inside], y[inside]
            where[y, x] = (1 - u - v)[:, None] * p[0] + u[:, None] * p[1] + v[:, None] * p[2]
            filled[y, x] = True
    return where, filled


def splat(at, depth, shape, reach=1):
    """The nearest depth that covers each pixel; at = (x, y) in pixels."""
    best = np.full(shape, np.inf)
    x, y = np.round(at[:, 0]).astype(int), np.round(at[:, 1]).astype(int)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            ok = (x + dx >= 0) & (y + dy >= 0) & (x + dx < shape[1]) & (y + dy < shape[0])
            np.minimum.at(best, (y[ok] + dy, x[ok] + dx), depth[ok])
    return best


class View:
    """How a picture of the model saw it: found from the outline of the figure."""

    def __init__(self, points, alpha, back=False):
        from scipy.ndimage import zoom
        from scipy.optimize import minimize

        self.side = -1.0 if back else 1.0
        self.middle = (points.min(0) + points.max(0)) / 2
        self.tall = float(np.ptp(points[:, 2]))
        rows, columns = np.where(alpha.max(1) > 0.5)[0], np.where(alpha.max(0) > 0.5)[0]
        self.height, self.width = alpha.shape
        start = [(columns[0] + columns[-1]) / 2, (rows[0] + rows[-1]) / 2, (rows[-1] - rows[0]) / self.tall]
        self.small = 150 / (rows[-1] - rows[0])
        goal = zoom(alpha, self.small, order=1) > 0.5
        some = points[:: max(1, len(points) // 120000)]
        size = np.array([start[2] * self.tall * 0.05, start[2] * self.tall * 0.05, start[2] * 0.06, 0.25, 6.0, 6.0, 0.05])

        def wrong(q):
            self.fit = np.array([start[0], start[1], start[2], 0.25, 0.0, 0.0, 1.0]) + q * size
            seen = np.isfinite(splat(self.pixels(some)[0] * self.small, np.zeros(len(some)), goal.shape, 0))
            return 1 - (seen & goal).sum() / max(1, (seen | goal).sum()) + 0.002 * float((q[4:] ** 2).sum()) + (10 if self.fit[3] < 0 or self.fit[3] > 1.2 else 0)

        best = min((minimize(wrong, [0, 0, 0, k, 0, 0, 0], method="Nelder-Mead", options={"maxiter": 400, "initial_simplex": np.vstack([[0, 0, 0, k, 0, 0, 0], np.array([0, 0, 0, k, 0, 0, 0]) + np.diag([0.5, 0.5, 0.5, 0.8, 0.6, 0.6, 0.6])])}) for k in (-0.8, 0.8)), key=lambda r: r.fun)
        self.error = float(wrong(best.x))

    def turned(self, points):
        """Right, up and toward the camera."""
        x0, y0, scale, near, pitch, yaw, wide = self.fit
        p = points * [1, 1, 1]
        a, b = np.radians(yaw + (180 if self.side < 0 else 0)), np.radians(pitch)
        x, y = p[:, 0] * np.cos(a) + p[:, 1] * np.sin(a), -p[:, 0] * np.sin(a) + p[:, 1] * np.cos(a)
        toward, up = -y, p[:, 2]
        return np.stack([x, up * np.cos(b) - toward * np.sin(b), toward * np.cos(b) + up * np.sin(b)], 1)

    def pixels(self, points):
        x0, y0, scale, near, pitch, yaw, wide = self.fit
        p = self.turned(points - self.middle)
        k = scale / (1 - near * p[:, 2] / self.tall)
        return np.stack([x0 + p[:, 0] * k * wide, y0 - p[:, 1] * k], 1), p[:, 2]


def project(picture, alpha, back, fine, normals, colours, cell):
    """The colours of a picture for any place on the model, how sure each point of the skin is, and the error of the outline."""
    import cv2
    from scipy.ndimage import distance_transform_edt

    view = View(fine, alpha, back)
    at, toward = view.pixels(fine)
    height, width = alpha.shape
    # What is nearest to the camera, on a grid of about one cell.
    cells = max(1e-6, view.fit[2] * cell)
    front = -splat(at / cells, -toward, (int(height / cells) + 3, int(width / cells) + 3), 1)
    gx, gy = np.clip((at / cells).round().astype(int), 0, np.array(front.shape)[::-1] - 1).T
    facing = view.turned(normals)[:, 2]
    seen = toward > front[gy, gx] - cell * (3 + 2 / np.clip(facing, 0.2, 1))
    # The figure and the picture never agree to the pixel: move the picture by a soft flow until they do.
    shape = (round(height * 640 / max(height, width)), round(width * 640 / max(height, width)))
    k = shape[0] / height
    mine, count = np.zeros((*shape, 3)), np.zeros(shape)
    x, y = np.clip((at * k).astype(int), 0, np.array(shape)[::-1] - 1).T
    np.add.at(mine, (y[seen], x[seen]), colours[seen]); np.add.at(count, (y[seen], x[seen]), 1)
    there = count > 0
    mine[there] /= count[there][:, None]
    light = lambda c: (cv2.GaussianBlur(c.astype(np.float32), (0, 0), 2.0) * 255).clip(0, 255).astype(np.uint8)
    small, inside = cv2.resize(picture, shape[::-1], interpolation=cv2.INTER_AREA), cv2.resize(alpha, shape[::-1], interpolation=cv2.INTER_AREA)
    grey = lambda c, m: light(np.where(m[..., None], c, 0.5) @ np.array([0.3, 0.55, 0.15]) * 0.6 + m * 0.4)
    flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM).calc(grey(mine, there), grey(small, inside > 0.5), None)
    sure = (there & (inside > 0.5)).astype(np.float32)
    soft = 14.0
    total = cv2.GaussianBlur(sure, (0, 0), soft) + 1e-3
    flow = np.stack([cv2.GaussianBlur(np.clip(flow[..., i], -14, 14) * sure, (0, 0), soft) / total for i in (0, 1)], -1)
    # Outside the figure is the ground: spread the figure's own colours over its edge first.
    core = cv2.erode((alpha > 0.9).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(1, round(height / 700)))
    _, (iy, ix) = distance_transform_edt(core == 0, return_indices=True)
    spread, edge = picture[iy, ix], cv2.GaussianBlur(alpha.astype(np.float32), (0, 0), height / 300)

    def take(image, x, y, how=cv2.INTER_LINEAR):
        n = len(x)
        side = int(np.ceil(np.sqrt(n)))
        grid = lambda v: np.pad(v.astype(np.float32), (0, side * side - n)).reshape(side, side)
        return cv2.remap(image, grid(x), grid(y), how, borderMode=cv2.BORDER_REPLICATE).reshape(side * side, *image.shape[2:])[:n]

    def place(points):
        q = view.pixels(points)[0]
        fx, fy = take(flow, q[:, 0] * k, q[:, 1] * k).T
        return q[:, 0] + fx / k, q[:, 1] + fy / k

    colour = lambda points: np.clip(take(spread, *place(points), cv2.INTER_CUBIC), 0, 1)
    t = np.clip((facing - 0.12) / 0.33, 0, 1)
    return colour, t * t * (3 - 2 * t) * seen * np.clip((take(edge, *place(fine)) - 0.25) / 0.4, 0, 1), view.error


def around(triangles, n):
    """Each point's neighbours, as a matrix that averages them."""
    from scipy.sparse import coo_matrix, diags

    e = np.vstack([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]])
    e = np.vstack([e, e[:, ::-1]])
    m = coo_matrix((np.ones(len(e), np.float32), (e[:, 0], e[:, 1])), (n, n)).tocsr()
    m.data[:] = 1
    return diags((1 / np.maximum(1, np.asarray(m.sum(1)).ravel())).astype(np.float32)) @ m


def painted(pictures, fine, normals, triangles, own, cell):
    """The pictures on the skin, without a line where they end: near an end the model's own colours go toward them."""
    m = around(triangles, len(fine))
    all_seen, total, mix, fits = [], np.zeros(len(fine), np.float32), np.zeros_like(own), []
    for picture, alpha, back in pictures:
        colour, sure, error = project(picture, alpha, back, fine, normals, own, cell)
        fits.append(round(error, 3))
        # Its end goes inward, and is soft: single points that are hidden make a rough line.
        sure = sure.astype(np.float32)
        for _ in range(6):
            sure = 0.5 * sure + 0.5 * (m @ sure)
        sure = np.clip((sure - 0.35) / 0.65, 0, 1)
        for _ in range(8):
            sure = 0.5 * sure + 0.5 * (m @ sure)
        all_seen.append((colour, sure))
        mix += colour(fine) * (sure**2)[:, None]; total += sure**2
    known = (total > 0.35)[:, None]
    change = np.where(known, mix / np.maximum(total, 1e-6)[:, None] - own, 0).astype(np.float32)
    weight = known.astype(np.float32)
    wide, wide_weight = change.copy(), weight.copy()
    for _ in range(220):
        wide, wide_weight = m @ wide, m @ wide_weight
        wide[known[:, 0]], wide_weight[known[:, 0]] = change[known[:, 0]], 1
    return all_seen, own + wide, fits


def finish(raw, out, faces=60000, size=2048, pictures=(), say=lambda text: None):
    """raw: v, f (surface), c (cells), a (their colour first), o (origin), s (cell size).
    pictures: (colours 0 to 1, alpha, seen from the back?) of the same figure, for a sharp colour picture."""
    import fast_simplification
    import trimesh
    import xatlas
    from PIL import Image
    from scipy.ndimage import distance_transform_edt
    from scipy.spatial import cKDTree

    cell = float(raw["s"])
    vertices, raw_faces = np.asarray(raw["v"], np.float64), np.asarray(raw["f"], np.int64)
    say("Making a closed skin")
    fine, triangles = skin(vertices, raw_faces, cell)
    triangles = main_parts(fine, triangles)
    fine_normals = normals_of(fine, triangles)
    used = np.unique(triangles)
    points, few = fast_simplification.simplify(fine.astype(np.float32), triangles.astype(np.int32), target_count=min(faces, len(triangles) - 1), agg=4)
    say("Making the colour picture")
    order, index, uvs = xatlas.parametrize(points.astype(np.float32), few.astype(np.uint32))
    points, few = points[order].astype(np.float64), index.reshape(-1, 3).astype(np.int64)
    _, close = cKDTree(fine[used]).query(points, k=6, workers=-1)
    normals = fine_normals[used][close].sum(1)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-20)
    where, filled = texels(points, normals, few, uvs, size)
    centres = (np.asarray(raw["c"], np.float64) + 0.5) * cell + np.asarray(raw["o"], np.float64)
    known, colours = cKDTree(centres), np.clip(np.asarray(raw["a"], np.float32)[:, :3], 0, 1)

    def colour(at):
        far, near = known.query(at, k=8, workers=-1)
        weight = np.exp(-((far / (0.75 * cell)) ** 2)) + 1e-9 / (1 + far / cell) ** 4
        return ((colours[near] * weight[..., None]).sum(1) / weight.sum(1, keepdims=True)).astype(np.float32)

    fits = []
    if not len(pictures):
        own = colour(where[filled])
    else:
        say("Putting the picture onto the model")
        places, number = where[filled].astype(np.float64), np.full(len(fine), -1)
        number[used] = np.arange(len(used))
        all_seen, first, fits = painted(pictures, fine[used], fine_normals[used], number[triangles], colour(fine[used]), cell)
        far, near = cKDTree(fine[used]).query(places, k=4, workers=-1)
        weight = 1 / (far + 0.05 * cell)
        weight = (weight / weight.sum(1, keepdims=True)).astype(np.float32)
        own = (first[near] * weight[..., None]).sum(1)
        seen, total = np.zeros_like(own), np.zeros(len(own), np.float32)
        for look, sure in all_seen:
            sure = (sure[near] * weight).sum(1) ** 2
            seen += look(places) * sure[:, None]
            total += sure
        most = np.clip(total / 0.35, 0, 1)[:, None]
        own = own * (1 - most) + most * seen / np.maximum(total, 1e-6)[:, None]
        own = np.clip(own, 0, 1)
    picture = np.zeros((size, size, 3), np.float32)
    picture[filled] = own
    _, (y, x) = distance_transform_edt(~filled, return_indices=True)
    image = Image.fromarray((picture[y, x] * 255 + 0.5).astype(np.uint8))
    # The model maker has z up; a .glb has y up and faces +z.
    turn = lambda p: np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
    material = trimesh.visual.material.PBRMaterial(baseColorTexture=image, metallicFactor=0.0, roughnessFactor=0.85)
    image.format = "PNG"
    uvs = np.stack([uvs[:, 0], 1 - uvs[:, 1]], 1)
    mesh = trimesh.Trimesh(turn(points), few, vertex_normals=turn(normals), visual=trimesh.visual.TextureVisuals(uv=uvs, material=material), process=False)
    with open(out, "wb") as f:
        f.write(trimesh.exchange.gltf.export_glb(mesh, include_normals=True))
    return {"triangles": int(len(few)), "vertices": int(len(points)), "fits": fits}
