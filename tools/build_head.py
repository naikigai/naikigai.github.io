# Builds the head assets for the site from the Lee Perry-Smith scan
# (CC BY 3.0, Infinite-Realities / Lee Perry-Smith, via the three.js examples).
#   - slims the face a little and opens the eyes (the scan has them closed)
#   - works out where hair, brows, moustache and the T-shirt go
#   - paints a new skin texture toward a darker, younger skin tone
#   - writes head.json (geometry, as base64 of a small binary file), skin.jpg, rough.jpg and normal.jpg
#
# Run from this folder: SCAN_DIR=scan OUT_DIR=../assets python3 build_head.py
# (tools/README.md says where to get the scan files.)
import base64, json, os, struct, numpy as np
from PIL import Image, ImageFilter
import mesh

S = 1024
OUT = os.environ.get('OUT_DIR', 'out')        # where the four files are written
os.makedirs(OUT, exist_ok=True)
P0, N0, UV, T = mesh.load()
P = P0.copy()
row = lambda v: (1 - v)               # texture row from glTF v (see notes)
TX = np.c_[UV[:, 0], row(UV[:, 1])]  # texture coords, 0..1, origin top-left

def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

# ---------- welding (UV seams duplicate vertices) ----------
key = np.round(P0 * 2e3).astype(np.int64)
_, weld = np.unique(key, axis=0, return_inverse=True); weld = weld.ravel()

def at_tex(x, y):  # nearest vertex to a texel (1024 space) -> index
    return int(((TX - [x / S, y / S]) ** 2).sum(1).argmin())

def normals(P):
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    acc = np.zeros((weld.max() + 1, 3))
    for k in range(3): np.add.at(acc, weld[T[:, k]], fn)
    n = acc[weld]; return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

# ---------- slim the face ----------
x0 = -0.07                                   # head's middle in x
head = smooth(-1.5, -0.7, P0[:, 1])          # 1 on the head, 0 on shoulders
jaw = smooth(2.0, 0.5, P0[:, 1]) * smooth(-1.2, -0.4, P0[:, 1]) * smooth(-0.3, 1.0, P0[:, 2])
P[:, 0] = x0 + (P0[:, 0] - x0) * (1 - 0.06 * head - 0.15 * jaw)
# a leaner jaw line: the soft part under the chin moves back toward the neck
under = smooth(-1.05, -0.75, P0[:, 1]) * smooth(0.05, -0.35, P0[:, 1]) * smooth(0.1, 0.8, P0[:, 2]) * smooth(1.2, 0.6, np.abs(P0[:, 0] - x0))
P[:, 2] -= 0.16 * under
P[:, 1] += 0.06 * under

# ---------- open the eyes ----------
# The scan's eyes are closed. Each lid gets an almond-shaped dent pushed back
# into the head, and an eyeball sits behind it, so the eyeball shows through
# the dent like an open eye. Corners measured on a front view of the scan.
eyes = []
lashv = np.zeros(len(P0))                       # dark lash line and lid shadow round each opening
for cx, cy, inner in [(-0.80, 1.645, +1), (0.50, 1.645, -1)]:
    hw = 0.36                                   # half the eye's width
    dx = (P0[:, 0] - cx) / hw
    dy = P0[:, 1] - cy
    # upper lid arches higher than the lower one; inner corner a touch lower
    lim = np.where(dy > 0, 0.10, 0.062) * np.sqrt(np.clip(1 - dx ** 2, 0, 1)) * (1 + 0.12 * dx * inner)
    r = np.where(lim > 0, np.abs(dy) / np.maximum(lim, 1e-6), 9)
    w = np.clip(1 - np.maximum(np.abs(dx) ** 1.5, r), 0, 1) * (P0[:, 2] > 1.2)
    sel = w > 0
    # just outside the opening: lash line (strong on the upper lid) and a soft lid shadow
    edge = np.clip(1 - np.abs(r - 1.12) / 0.3, 0, 1) * np.clip(1.15 - np.abs(dx), 0, 1)
    crease = np.clip(1 - np.abs(r - 2.6) / 1.2, 0, 1) * (dy > 0) * np.clip(1 - np.abs(dx), 0, 1)
    lashv = np.maximum(lashv, (edge * np.where(dy > 0, 1.0, 0.45) + 0.35 * crease) * (P0[:, 2] > 1.2))
    core = w > 0.5
    n = np.array([0.15 * np.sign(cx - x0), 0.05, 1.0]); n /= np.linalg.norm(n)
    R = 0.25                                    # eyeball, a bit under 4/5 of the eye's width
    lid = np.array([x0 + (cx - x0) * (1 - 0.06) - 0.04 * np.sign(cx - x0), cy, P0[core, 2].max()])
    centre = lid - n * (R + 0.13) + np.array([0, 0.02, 0])
    P[sel] -= n * (0.4 * np.sqrt(w[sel]))[:, None]
    eyes.append({'c': centre.tolist(), 'r': R, 'n': n.tolist()})

# ---------- normals, welded so seams stay smooth ----------
def normals(P):
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    acc = np.zeros((weld.max() + 1, 3))
    for k in range(3): np.add.at(acc, weld[T[:, k]], fn)
    n = acc[weld]; return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
N = normals(P)

# ---------- regions in 3D (on the original scan) ----------
zc = 0.25
th = np.arctan2(P0[:, 0] - x0, P0[:, 2] - zc)           # 0 = front, +-pi = back
at = np.abs(th)
# hairline height around the head: forehead, temples, sideburns, over the ear, back
HL_AT = [0, 0.5, 0.9, 1.12, 1.28, 1.5, 1.85, 2.2, np.pi]
HL_Y = [2.72, 2.7, 2.55, 2.2, 1.85, 2.15, 2.0, 1.3, 0.8]
hl = np.interp(at, HL_AT, HL_Y)
# the hairline sits a little lower across the forehead
hl = hl - smooth(1.2, 0.3, at) * 0.08
def hair_amount(P0):
    return smooth(hl - 0.06, hl + 0.2, P0[:, 1]) * smooth(-0.8, -0.2, P0[:, 1])
hair = hair_amount(P0)
# thickness: big on top and the fringe, thin on the sides and back
thick = np.interp(at, [0, 0.8, 1.25, 1.6, 2.0, np.pi], [0.46, 0.42, 0.32, 0.28, 0.26, 0.26])
thick = thick * (0.7 + 0.3 * smooth(2.0, 3.4, P0[:, 1])) + 0.16 * smooth(3.0, 3.95, P0[:, 1])
# On the sides and back the hair gets thinner toward its lower edge, so it
# lies close to the head there instead of ending in a ledge.
edge = 1 - smooth(0.6, 1.1, at) * (1 - (0.25 + 0.75 * smooth(hl, hl + 0.7, P0[:, 1])))
hairT = hair * thick * edge
neckline = np.interp(at, [0, 0.7, 1.6, np.pi], [-1.95, -1.75, -1.55, -1.25])
shirt = smooth(neckline + 0.03, neckline - 0.03, P0[:, 1])
rib = smooth(neckline + 0.03, neckline - 0.03, P0[:, 1]) * smooth(neckline - 0.32, neckline - 0.2, P0[:, 1])
N = normals(P)

# ---------- rasterise vertex data into texture space ----------
attrs = np.c_[P0, hair, shirt, rib, lashv]
UVr = np.c_[UV[:, 0], 1 - UV[:, 1]]
M = mesh.raster(UVr, T, attrs, S)
holes = np.isnan(M[..., 0])
# fill gaps along UV seams with the nearest painted texel (a few dilation passes)
for _ in range(12):
    if not np.isnan(M[..., 0]).any(): break
    for ax, sh in [(0, 1), (0, -1), (1, 1), (1, -1)]:
        R_ = np.roll(M, sh, axis=ax); m = np.isnan(M[..., 0]) & ~np.isnan(R_[..., 0]); M[m] = R_[m]
M = np.nan_to_num(M)
mLash = M[..., 6]
# Hair on the scalp: only where both the mesh's points (which decide where
# strands grow) and the exact hairline per texel agree, so it has no spikes.
X0, Y0, Z0 = M[..., 0], M[..., 1], M[..., 2]
at0 = np.abs(np.arctan2(X0 - x0, Z0 - zc))
hl0 = np.interp(at0, HL_AT, HL_Y) - smooth(1.2, 0.3, at0) * 0.08
mHair = np.minimum(M[..., 3], smooth(hl0 - 0.06, hl0 + 0.2, Y0) * smooth(-0.8, -0.2, Y0))
# The T-shirt's edge worked out per texel from its 3D position (the
# mesh's points are too far apart to give a clean edge).
X, Y, Z = M[..., 0], M[..., 1], M[..., 2]
atT = np.abs(np.arctan2(X - x0, Z - zc))
nlT = np.interp(atT, [0, 0.7, 1.6, np.pi], [-1.95, -1.75, -1.55, -1.25])
mShirt = smooth(nlT + 0.015, nlT - 0.015, Y)
mRib = mShirt * smooth(nlT - 0.2, nlT - 0.14, Y)
mContact = smooth(nlT + 0.14, nlT, Y) * (1 - mShirt)     # a soft shadow on the skin just above the collar

lee = np.asarray(Image.open(os.path.join(mesh.SCAN, 'Map-COL.jpg')).convert('RGB')).astype(float) / 255
yy, xx = np.mgrid[0:S, 0:S]

# skin colour transfer: keep the scan's pores, redness and lips, shift the tone
faceBox = (np.abs(xx - 512) < 120) & (yy > 330) & (yy < 520)
leeMean = lee[faceBox].mean(0)
target = np.array([0.56, 0.44, 0.32])         # medium-brown skin, matched to the photo (see README)
skin = lee * (target / leeMean)
# soften the scan's grey stubble: blend toward a blurred copy around the jaw
blur = np.asarray(Image.fromarray((np.clip(skin, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(float) / 255
beard = np.clip(1 - ((xx - 512) / 190) ** 2 - ((yy - 560) / 170) ** 2, 0, 1)
skin = skin * (1 - 0.55 * beard[..., None]) + blur * 0.55 * beard[..., None]

rng = np.random.default_rng(7)
def noise(scale, seed):
    r = np.random.default_rng(seed).random((S // scale + 2, S // scale + 2))
    return np.asarray(Image.fromarray((r * 255).astype(np.uint8)).resize((S + 2 * scale, S + 2 * scale), Image.BICUBIC)).astype(float)[scale:scale + S, scale:scale + S] / 255

# brows: thick, dark, nearly meeting in the middle
def blob(cx, cy, rx, ry, rot=0.0):
    X, Y = xx - cx, yy - cy
    c, s = np.cos(rot), np.sin(rot)
    return np.clip(1 - ((X * c + Y * s) / rx) ** 2 - ((-X * s + Y * c) / ry) ** 2, 0, 1)
brow = np.zeros((S, S))
for cx, dirn in [(447, -1), (582, 1)]:
    for t in np.linspace(0, 1, 24):     # a fat stroke from the inner end outward, arching
        px = cx - dirn * 52 + dirn * 108 * t
        py = 266 - 10 * np.sin(np.pi * min(1, t * 1.25)) + 8 * t
        brow = np.maximum(brow, blob(px, py, 17, 10.5 - 4 * t))
brow = np.maximum(brow, 0.55 * blob(514, 268, 20, 6))           # the faint bridge between them
strands = noise(2, 3) * 0.6 + noise(5, 4) * 0.4
brow = np.clip(brow * 1.2, 0, 1) ** 0.9 * (0.5 + 0.5 * strands)
# thin moustache and a little hair on the chin
moust = blob(512, 452, 62, 9, 0) * (0.5 + 0.5 * noise(2, 5))
chin = blob(512, 600, 40, 26) * (0.25 + 0.4 * noise(2, 6))
dark = np.array([0.05, 0.035, 0.03])
skin = skin * (1 - brow[..., None] * 0.92) + dark * brow[..., None] * 0.92
skin = skin * (1 - moust[..., None] * 0.55) + dark * moust[..., None] * 0.55
skin = skin * (1 - chin[..., None] * 0.35) + dark * chin[..., None] * 0.35

# lash lines and lid shadow round the eye openings (worked out in 3D above)
lash = np.clip(mLash, 0, 1)
skin = skin * (1 - 0.85 * lash[..., None]) + dark * 0.85 * lash[..., None]

# hair colour on the scalp under the hair shell
hairCol = np.array([0.05, 0.038, 0.032]) * (0.8 + 0.4 * noise(3, 8))[..., None]
paint = smooth(0.35, 0.95, mHair) * 0.9           # soft at the hairline, like short new hair
skin = skin * (1 - paint[..., None]) + hairCol * paint[..., None]
# T-shirt: dark slate cotton
knit = 0.94 + 0.06 * noise(2, 9)
shirtCol = np.array([0.16, 0.18, 0.22]) * (knit * (1 - 0.25 * mRib))[..., None]
skin = skin * (1 - mShirt[..., None]) + shirtCol * mShirt[..., None]
skin = skin * (1 - 0.35 * mContact[..., None])

Image.fromarray((np.clip(skin, 0, 1) ** 1 * 255).astype(np.uint8)).save(os.path.join(OUT, 'skin.jpg'), quality=88)
rough = 0.5 + 0.2 * mHair + 0.42 * mShirt
rough = np.clip(rough, 0, 1)
Image.fromarray((rough * 255).astype(np.uint8)).resize((256, 256)).save(os.path.join(OUT, 'rough.jpg'), quality=85)
# Lee's normal map, made flat under the T-shirt (it carries chest skin detail)
nm = np.asarray(Image.open(os.path.join(mesh.SCAN, 'Infinite-Level_02_Tangent_SmoothUV.jpg')).convert('RGB').resize((S, S))).astype(float)
flat = np.array([128, 128, 255.0])
nm = nm * (1 - mShirt[..., None]) + flat * mShirt[..., None]
Image.fromarray(nm.astype(np.uint8)).save(os.path.join(OUT, 'normal.jpg'), quality=82)

# ---------- write head.json ----------
# Centre the bust so the head (not the shoulders) sits at the origin.
centre = np.array([x0, 1.6, 0.3])
Pc = P - centre
scale = np.abs(Pc).max() / 32767
pos = np.round(Pc / scale).astype(np.int16)
nor = np.round(N * 127).astype(np.int8)
uv = np.round(UV * 65535).astype(np.uint16)
hb = np.round(np.clip(hairT / 0.6, 0, 1) * 255).astype(np.uint8)
idx = T.astype(np.uint16)
meta = {'count': len(P), 'tris': len(T), 'scale': scale,
        'eyes': [{'c': (np.array(e['c']) - centre).tolist(), 'r': e['r'], 'n': e['n']} for e in eyes],
        'hairMax': 0.6,
        'credit': 'Head scan by Lee Perry-Smith (Infinite-Realities), CC BY 3.0, via the three.js examples. Slimmed, eyes opened, hair and skin repainted.'}
mj = json.dumps(meta).encode(); mj += b' ' * (-len(mj) % 4)
parts = [struct.pack('<4sI', b'HEAD', len(mj)), mj]
for a in (pos, nor, uv, hb, idx):
    bts = a.tobytes(); parts += [bts, b'\0' * (-len(bts) % 4)]
json.dump({'format': 'HEAD binary, base64 (see js/head3d.js)', 'data': base64.b64encode(b''.join(parts)).decode()}, open(os.path.join(OUT, 'head.json'), 'w'))
print('ok', len(P), 'verts', sum(len(x) for x in parts), 'bytes', 'eyes', [np.round(e['c'], 2) for e in meta['eyes']])
