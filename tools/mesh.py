# Read LeePerrySmith.glb into numpy arrays, and rasterize a UV -> 3D position map.
import json, struct, numpy as np
import os
SCAN = os.environ.get('SCAN_DIR', 'scan')   # folder with the three files from the three.js examples (see README)

def load(path=os.path.join(SCAN, 'LeePerrySmith.glb')):
    b = open(path, 'rb').read()
    jl, _ = struct.unpack('<I4s', b[12:20]); j = json.loads(b[20:20 + jl])
    off = 20 + jl; bl, _ = struct.unpack('<I4s', b[off:off + 8]); bin_ = b[off + 8: off + 8 + bl]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
        dt = {5123: np.uint16, 5126: np.float32, 5125: np.uint32}[a['componentType']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        arr = np.frombuffer(bin_, dtype=dt, count=a['count'] * n, offset=v['byteOffset'] + a.get('byteOffset', 0))
        return arr.reshape(-1, n) if n > 1 else arr
    p = j['meshes'][0]['primitives'][0]
    return (acc(p['attributes']['POSITION']).astype(np.float64), acc(p['attributes']['NORMAL']).astype(np.float64),
            acc(p['attributes']['TEXCOORD_0']).astype(np.float64), acc(p['indices']).reshape(-1, 3).astype(np.int64))

def raster(uv, tris, attr, size):
    """For every texel, the attribute interpolated over the triangle covering it (NaN where none)."""
    out = np.full((size, size, attr.shape[1]), np.nan)
    P = uv * size  # texel space; glTF uv origin is top-left, which matches image rows
    for t in tris:
        a, b, c = P[t]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0: continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12: continue
        l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l3 = 1 - l1 - l2
        m = (l1 >= -1e-3) & (l2 >= -1e-3) & (l3 >= -1e-3)
        if not m.any(): continue
        v = l1[..., None] * attr[t[0]] + l2[..., None] * attr[t[1]] + l3[..., None] * attr[t[2]]
        sub = out[y0:y1 + 1, x0:x1 + 1]; sub[m] = v[m]
    return out
