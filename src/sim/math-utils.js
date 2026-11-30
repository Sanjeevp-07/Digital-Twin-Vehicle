export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

export function lookup1D(xs, ys, x) {
  if (!xs || xs.length === 0) return 0;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (x >= xs[i] && x <= xs[i + 1]) {
      const t = (x - xs[i]) / Math.max(1e-6, xs[i + 1] - xs[i]);
      return lerp(ys[i], ys[i + 1], t);
    }
  }
  return ys[ys.length - 1];
}

export function lookup2D(xs, ys, table, x, y) {
  if (!xs?.length || !ys?.length || !table?.length) return 0;

  let xi = 0;
  if (x >= xs[xs.length - 1]) xi = xs.length - 2;
  else {
    for (let i = 0; i < xs.length - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        xi = i;
        break;
      }
    }
  }

  let yi = 0;
  if (y >= ys[ys.length - 1]) yi = ys.length - 2;
  else {
    for (let j = 0; j < ys.length - 1; j++) {
      if (y >= ys[j] && y <= ys[j + 1]) {
        yi = j;
        break;
      }
    }
  }

  const tx = clamp((x - xs[xi]) / Math.max(1e-6, xs[xi + 1] - xs[xi]), 0, 1);
  const ty = clamp((y - ys[yi]) / Math.max(1e-6, ys[yi + 1] - ys[yi]), 0, 1);

  const q00 = table[xi][yi];
  const q10 = table[xi + 1][yi];
  const q01 = table[xi][yi + 1];
  const q11 = table[xi + 1][yi + 1];

  return lerp(lerp(q00, q10, tx), lerp(q01, q11, tx), ty);
}
