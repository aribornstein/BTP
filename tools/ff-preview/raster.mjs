// Tiny perspective software rasteriser: textured triangles, Normal / Add blending, depth test, 2x supersampling.
import { deflateSync } from "node:zlib";

export function writePng(path, w, h, rgba, fs) {
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, "ascii"); Buffer.from(d).copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  fs.writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

function sample(tex, u, v, out) {
  const x = Math.min(tex.w - 1.001, Math.max(0, u * tex.w - 0.5)), y = Math.min(tex.h - 1.001, Math.max(0, (1 - v) * tex.h - 0.5));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, d = tex.data, w = tex.w;
  const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
  for (let k = 0; k < 4; k++) out[k] = ((d[i00 + k] * (1 - fx) + d[i10 + k] * fx) * (1 - fy) + (d[i01 + k] * (1 - fx) + d[i11 + k] * fx) * fy) / 255;
}

export function makeCamera(eye, target, fovDeg, W, H) {
  const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]], cr = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const nrm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
  const f = nrm(sub(target, eye)), r = nrm(cr(f, [0, 0, 1])), u = cr(r, f), fy = 1 / Math.tan(fovDeg * Math.PI / 360);
  return p => { const d = sub(p, eye), z = d[0]*f[0] + d[1]*f[1] + d[2]*f[2];
    return [W / 2 + (d[0]*r[0] + d[1]*r[1] + d[2]*r[2]) / z * fy * H / 2, H / 2 - (d[0]*u[0] + d[1]*u[1] + d[2]*u[2]) / z * fy * H / 2, z]; };
}

/** items: [{v, W, seq}] ; returns {pixels RGBA8 (W x H after downsample), stats} */
export function render(items, cam, W, H, bg, SS = 2) {
  const w = W * SS, h = H * SS, col = new Float32Array(w * h * 3), dep = new Float32Array(w * h).fill(Infinity);
  for (let i = 0; i < w * h; i++) { col[i*3] = bg[0]; col[i*3+1] = bg[1]; col[i*3+2] = bg[2]; }
  const sorted = [...items].sort((a, b) => a.v.order - b.v.order || a.seq - b.seq);
  const s4 = [0, 0, 0, 0]; let drawn = 0;
  for (const it of sorted) {
    const b = it.v.mesh.builder, tu = (b.off && b.off.texture0 !== undefined) ? b.off.texture0 : 3, pass = it.v.mainMaterial.mainPass, tex = pass.baseTex, bc = pass.baseColor, st = b.stride, vs = b.verts, ix = b.indices;
    const add = pass.blendMode === 7, dw = pass.depthWrite !== false, dt = pass.depthTest !== false;
    const m = it.W.m, t = it.W.t, sv = [];
    for (let i = 0; i < vs.length / st; i++) {
      const x = vs[i*st], y = vs[i*st+1], z = vs[i*st+2];
      const p = cam([m[0]*x + m[1]*y + m[2]*z + t[0], m[3]*x + m[4]*y + m[5]*z + t[1], m[6]*x + m[7]*y + m[8]*z + t[2]]);
      sv.push({ x: p[0] * SS, y: p[1] * SS, z: p[2], u: vs[i*st+tu], v: vs[i*st+tu+1] });
    }
    for (let k = 0; k + 2 < ix.length; k += 3) {
      const A = sv[ix[k]], B = sv[ix[k+1]], C = sv[ix[k+2]];
      if (A.z < 0.2 || B.z < 0.2 || C.z < 0.2) continue;
      const area = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
      if (Math.abs(area) < 1e-6) continue;
      if (pass.twoSided === false && area > 0) continue;
      const x0 = Math.max(0, Math.floor(Math.min(A.x, B.x, C.x))), x1 = Math.min(w - 1, Math.ceil(Math.max(A.x, B.x, C.x)));
      const y0 = Math.max(0, Math.floor(Math.min(A.y, B.y, C.y))), y1 = Math.min(h - 1, Math.ceil(Math.max(A.y, B.y, C.y)));
      const iA = 1 / A.z, iB = 1 / B.z, iC = 1 / C.z; drawn++;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + .5, py = y + .5;
        const w0 = ((B.x - px) * (C.y - py) - (B.y - py) * (C.x - px)) / area, w1 = ((C.x - px) * (A.y - py) - (C.y - py) * (A.x - px)) / area, w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const iw = w0 * iA + w1 * iB + w2 * iC, z = 1 / iw, o = y * w + x;
        if (dt && z > dep[o] + 1e-4) continue;
        const u = (w0 * A.u * iA + w1 * B.u * iB + w2 * C.u * iC) * z, v = (w0 * A.v * iA + w1 * B.v * iB + w2 * C.v * iC) * z;
        if (tex) sample(tex, u, v, s4); else { s4[0] = s4[1] = s4[2] = s4[3] = 1; }
        const a = s4[3] * bc.w; if (a < 0.003) continue;
        const r = s4[0] * bc.x, g = s4[1] * bc.y, bl = s4[2] * bc.z, c = o * 3;
        if (add) { col[c] += r * a; col[c+1] += g * a; col[c+2] += bl * a; }
        else { col[c] = r * a + col[c] * (1 - a); col[c+1] = g * a + col[c+1] * (1 - a); col[c+2] = bl * a + col[c+2] * (1 - a); }
        if (dw && a >= 0.5) dep[o] = z;
      }
    }
  }
  const out = new Uint8Array(W * H * 4), n = SS * SS;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const c = ((y * SS + j) * w + x * SS + i) * 3; r += col[c]; g += col[c+1]; b += col[c+2]; }
    const o = (y * W + x) * 4; out[o] = Math.min(255, r / n * 255); out[o+1] = Math.min(255, g / n * 255); out[o+2] = Math.min(255, b / n * 255); out[o+3] = 255;
  }
  return { pixels: out, drawnTriangles: drawn };
}
