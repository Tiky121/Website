"""
Fit the hero portrait with 2D Gaussians and export the training trajectory for the website.

    python tools/fit_portrait.py                      # defaults below
    python tools/fit_portrait.py --n 3000 --iters 2000

Model (as in additive 2D Gaussian image representations):
    I(x) = clamp( sum_i c_i * exp(-0.5 * d_i^T Sigma_i^-1 d_i), 0, 1 ),  c_i >= 0
Each Gaussian has a center (px), log scales (2), rotation and a non-negative RGB colour.

Initialisation: centers are sampled from a Sobel edge-magnitude map mixed with a uniform floor,
so edges get dense, small Gaussians and flat areas get sparse, large ones. Scales follow the local
sampling density, rotations follow the edge direction. Then all parameters are trained with Adam.

Output: images/web/me.splat.bin, a set of parameter snapshots (log-spaced iterations) with the
real PSNR of each, which script.js replays in WebGL. Binary layout (little-endian):
    b'G2DS' | u8 version=1 | u16 W | u16 H | u32 N | u8 S | f32 cmax
    S x (u16 iter, f32 psnr)
    S x [ u16 x[N] | u16 y[N] | f16 lsx[N] | f16 lsy[N] | f16 theta[N] | u8 r[N] | u8 g[N] | u8 b[N] ]
x, y are normalised to 0..65535 over W, H; colours to 0..255 over 0..cmax.
"""
import argparse
import math
import struct
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent


def load_target(path, W, H, oy=0.2):
    """Same crop as the page: object-fit: cover; object-position: 50% 20% in a W:H box."""
    im = Image.open(path).convert('RGB')
    iw, ih = im.size
    aspect = W / H
    sw, sh = min(iw, ih * aspect), min(ih, iw / aspect)
    x0, y0 = (iw - sw) * 0.5, (ih - sh) * oy
    im = im.resize((W, H), Image.LANCZOS, box=(x0, y0, x0 + sw, y0 + sh))
    return np.asarray(im, np.float32) / 255.0


def sobel_init(target, N, rng, uniform=0.3):
    H, W, _ = target.shape
    gray = target @ np.array([0.299, 0.587, 0.114], np.float32)
    gx, gy = ndimage.sobel(gray, 1), ndimage.sobel(gray, 0)
    mag = ndimage.gaussian_filter(np.hypot(gx, gy), 1.0)
    p = uniform / (W * H) + (1 - uniform) * mag / mag.sum()
    p /= p.sum()
    idx = rng.choice(W * H, N, replace=False, p=p.ravel())
    ys, xs = np.divmod(idx, W)
    mu = np.stack([xs + rng.random(N), ys + rng.random(N)], 1)
    spacing = 1.0 / np.sqrt(p[ys, xs] * N)                 # mean distance to neighbours
    sigma = np.clip(0.6 * spacing, 0.6, 4.0)
    edge = (mag / mag.max())[ys, xs]
    theta = np.arctan2(gy, gx)[ys, xs] + math.pi / 2        # along the edge
    theta = (theta + math.pi / 2) % math.pi - math.pi / 2
    sx, sy = sigma * (1 + 0.7 * edge), sigma * (1 - 0.4 * edge)
    col = target[ys, xs]
    return mu, np.log(np.stack([sx, sy], 1)), theta, col


class Renderer:
    def __init__(self, W, H, R=13):
        self.W, self.H = W, H
        r = torch.arange(-R, R + 1)
        oy, ox = torch.meshgrid(r, r, indexing='ij')
        self.ox, self.oy = ox.reshape(1, -1), oy.reshape(1, -1)

    def __call__(self, mu, logs, th, col):
        W, H = self.W, self.H
        s = logs.exp().clamp(0.35, 4.5)
        base = mu.detach().floor().long()
        px, py = base[:, :1] + self.ox, base[:, 1:] + self.oy
        valid = ((px >= 0) & (px < W) & (py >= 0) & (py < H)).float()
        dx, dy = px + 0.5 - mu[:, :1], py + 0.5 - mu[:, 1:]
        c, sn = torch.cos(th)[:, None], torch.sin(th)[:, None]
        u = (c * dx + sn * dy) / s[:, :1]
        v = (-sn * dx + c * dy) / s[:, 1:]
        w = torch.exp(-0.5 * (u * u + v * v)) * valid
        flat = (py.clamp(0, H - 1) * W + px.clamp(0, W - 1)).reshape(-1)
        contrib = (w[..., None] * col[:, None, :]).reshape(-1, 3)
        return torch.zeros(H * W, 3).index_add(0, flat, contrib).view(H, W, 3)


def psnr(img, tgt):
    mse = F.mse_loss(img.clamp(0, 1), tgt).item()
    return 10 * math.log10(1 / max(mse, 1e-10))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--image', default=str(ROOT / 'images' / 'me.png'))
    ap.add_argument('--out', default=str(ROOT / 'images' / 'web' / 'me.splat.bin'))
    ap.add_argument('--w', type=int, default=200)
    ap.add_argument('--h', type=int, default=250)
    ap.add_argument('--n', type=int, default=3000)
    ap.add_argument('--iters', type=int, default=2000)
    ap.add_argument('--seed', type=int, default=7)
    args = ap.parse_args()
    torch.manual_seed(args.seed)
    torch.set_num_threads(max(1, torch.get_num_threads()))
    rng = np.random.default_rng(args.seed)

    W, H, N = args.w, args.h, args.n
    target = load_target(args.image, W, H)
    tgt = torch.from_numpy(target)
    render = Renderer(W, H)

    mu0, logs0, th0, col0 = sobel_init(target, N, rng)
    mu = torch.tensor(mu0, dtype=torch.float32, requires_grad=True)
    logs = torch.tensor(logs0, dtype=torch.float32, requires_grad=True)
    th = torch.tensor(th0, dtype=torch.float32, requires_grad=True)
    # Scale colours so the first render has the right overall brightness (Gaussians overlap).
    with torch.no_grad():
        first = render(mu, logs, th, torch.tensor(col0))
        k = float(tgt.mean() / first.mean().clamp_min(1e-6))
    beta = 10.0
    c_init = np.clip(col0 * k, 2e-3, None)
    raw = torch.tensor(np.log(np.expm1(beta * c_init)) / beta, dtype=torch.float32, requires_grad=True)
    color = lambda: F.softplus(raw, beta=beta)

    opt = torch.optim.Adam([
        {'params': [mu], 'lr': 0.06},
        {'params': [logs], 'lr': 0.012},
        {'params': [th], 'lr': 0.012},
        {'params': [raw], 'lr': 0.012},
    ])
    base_lrs = [g['lr'] for g in opt.param_groups]
    snap_at = sorted(set([0, 10, 30, 70, 150, 300, 600, 1100, args.iters]))
    snaps = []

    def snapshot(it):
        with torch.no_grad():
            img = render(mu, logs, th, color())
            snaps.append((it, psnr(img, tgt), mu.clone().numpy(), logs.clone().numpy(), th.clone().numpy(), color().clone().numpy()))
            print(f'  iter {it:5d}  PSNR {snaps[-1][1]:.2f} dB', flush=True)

    t0 = time.time()
    for it in range(args.iters + 1):
        if it in snap_at:
            snapshot(it)
        if it == args.iters:
            break
        f = 0.5 * (1 + math.cos(math.pi * it / args.iters))       # cosine decay to 10 %
        for g, lr in zip(opt.param_groups, base_lrs):
            g['lr'] = lr * (0.1 + 0.9 * f)
        img = render(mu, logs, th, color())
        loss = F.mse_loss(img, tgt) + 0.2 * (img - tgt).abs().mean()
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        with torch.no_grad():
            mu[:, 0].clamp_(0, W - 1e-3)
            mu[:, 1].clamp_(0, H - 1e-3)
            logs.clamp_(math.log(0.35), math.log(4.5))
    print(f'trained {args.iters} iters in {time.time() - t0:.0f}s')

    cmax = float(max(s[5].max() for s in snaps))
    out = bytearray()
    out += b'G2DS' + struct.pack('<BHHIBf', 1, W, H, N, len(snaps), cmax)
    for it, p, *_ in snaps:
        out += struct.pack('<Hf', it, p)
    for _, _, m, ls, t, c in snaps:
        out += np.round(m[:, 0] / W * 65535).clip(0, 65535).astype('<u2').tobytes()
        out += np.round(m[:, 1] / H * 65535).clip(0, 65535).astype('<u2').tobytes()
        out += ls[:, 0].astype('<f2').tobytes()
        out += ls[:, 1].astype('<f2').tobytes()
        out += t.astype('<f2').tobytes()
        for ch in range(3):
            out += np.round(c[:, ch] / cmax * 255).clip(0, 255).astype('u1').tobytes()
    Path(args.out).write_bytes(out)
    print(f'wrote {args.out} ({len(out) / 1024:.0f} KiB), final PSNR {snaps[-1][1]:.2f} dB, cmax {cmax:.2f}')

    # Preview of the final fit next to the target, for a quick visual check.
    with torch.no_grad():
        img = render(mu, logs, th, color()).clamp(0, 1).numpy()
    prev = np.concatenate([target, img], 1)
    Image.fromarray((prev * 255).astype(np.uint8)).save(Path(__file__).with_name('fit_preview.png'))


if __name__ == '__main__':
    main()
