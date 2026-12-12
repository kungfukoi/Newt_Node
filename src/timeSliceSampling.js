// Temporal slicing adapted from SYSTMS TimeSlice Nodes. See server/routes/TimeSlice-LICENSE.txt.
function ease(t, mode) {
  switch (mode) {
    case "ease_in": return t * t;
    case "ease_out": return 1 - (1 - t) ** 2;
    case "ease_in_out": return t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
    case "exponential": return Math.expm1(3 * t) / Math.expm1(3);
    default: return t;
  }
}

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function sources(count, s) {
  const pattern = { alternate: "01", pairs: "0011", aba: "010", aabb: "0011", abba: "0110" }[s.pattern];
  const map = Array.from({ length: count }, (_, i) => Number(s.effect === "Dual" && pattern[i % pattern.length] === "1"));
  if (s.effect !== "Dual" || s.mix === .5) return map;
  const delta = Math.round(count * s.mix) - map.reduce((a, b) => a + b, 0);
  const indices = map.map((_, i) => i).filter(i => map[i] === Number(delta < 0));
  const next = random(s.seed + 9999);
  for (let i = 0; i < Math.abs(delta); i++) {
    const k = i + Math.floor(next() * (indices.length - i));
    [indices[k], indices[i]] = [indices[i], indices[k]];
    map[indices[i]] = Number(delta > 0);
  }
  return map;
}

function bands(s, t, length) {
  const wave = s.effect === "Wave";
  const progress = s.animate && !wave ? ease(Math.min(1, t / Math.max(1, (s.frameCount || length) - 1)), s.temporalCurve) : 0;
  const tween = (a, b) => a + (b - a) * progress;
  const count = Math.round(tween(s.slices, s.slicesEnd));
  const angle = tween(s.angle, s.angleEnd);
  const map = sources(count, s);
  const steps = [Math.round(tween(s.offset, s.offsetEnd)), Math.round(tween(s.offsetB, s.offsetBEnd))];
  const jitter = [random(s.seed + 1234), random(s.seed + 1241)];
  const offsets = map.map((source, i) => {
    if (wave) return Math.round(s.maxOffset * Math.sin(2 * Math.PI * (s.waveCount * i / count + s.waveSpeed * t / length)));
    const u = i / Math.max(1, count - 1);
    const directed = { forward: u, reverse: 1-u, center_out: Math.abs(2*u-1), edges_in: 1-Math.abs(2*u-1) }[s.direction];
    return Math.round(ease(directed, s.curve) * (count - 1) * steps[source])
      + Math.floor(jitter[source]() * (2 * s.jitter + 1)) - s.jitter;
  });
  return { map, offsets, count, angle };
}

function frameIndex(t, n, mode) {
  if (mode === "trim") return Math.max(0, Math.min(n-1, t));
  const period = mode === "loop" ? n : Math.max(1, 2*n-2);
  const index = ((t % period) + period) % period;
  return index < n ? index : period-index;
}

export function slicePlan(s, lengths) {
  const length = Math.min(...lengths);
  const wave = s.effect === "Wave";
  const fixed = !s.animate && !wave ? bands(s, 0, length) : null;
  const low = lengths.map(() => Infinity), high = lengths.map(() => -Infinity);
  if (wave) {
    low[0] = s.loop === "trim" ? -s.maxOffset : 0;
    high[0] = s.maxOffset;
  } else {
    for (let t = 0; t < (fixed ? 1 : length); t++) {
      const { map, offsets } = fixed || bands(s, t, length);
      for (let i = 0; i < map.length; i++) {
        const j = map[i];
        low[j] = Math.min(low[j], offsets[i]);
        high[j] = Math.max(high[j], offsets[i]);
      }
    }
  }
  const frames = s.loop === "trim" ? Math.min(...lengths.map((n, i) =>
    Number.isFinite(low[i]) ? Math.max(1, n - high[i] + low[i]) : n)) : length;
  return { frames, original: t => frameIndex(wave && s.loop === "trim" ? t+s.maxOffset : t, lengths[0], "trim"),
    at(t) {
      const data = fixed || bands(s, t, wave ? frames : length);
      return { ...data, indices: data.map.map((j, i) => frameIndex(t + data.offsets[i] - low[j], lengths[j], s.loop)) };
    } };
}

export function geometry(s, count, angle, w, h) {
  const dx = Math.cos(angle*Math.PI/180), dy = Math.sin(angle*Math.PI/180);
  const x = (w-1)*dx, y = (h-1)*dy;
  const min = Math.min(0,x) + Math.min(0,y), span = Math.abs(x) + Math.abs(y) || 1;
  const next = random(s.seed);
  const cuts = Array.from({ length: count-1 }, (_, i) => s.spacing === "random" ? next() : ease((i+1)/count, s.spacing));
  if (s.spacing === "random") cuts.sort((a,b) => a-b);
  return { dx, dy, cuts: cuts.map(v => min+v*span) };
}

export function paintStrip({ s, width, y, size, geo, count, samples, matte, original, out, channels = 3 }) {
  const { dx, dy, cuts } = geo;
  const color = s.output === "Sliced video";
  for (let row = 0; row < size/width; row++) {
    let band = dx < 0 ? count-1 : 0;
    for (let col = 0; col < width; col++) {
      const p = row*width+col, projection = col*dx+(row+y)*dy;
      while (band < count-1 && projection >= cuts[band]) band++;
      while (band > 0 && projection < cuts[band-1]) band--;
      const left = band ? projection-cuts[band-1] : Infinity;
      const right = band < count-1 ? cuts[band]-projection : Infinity;
      const distance = Math.min(left,right), alpha = matte ? matte[p]/255 : 1;
      if (!color) {
        const value = s.output === "Mask" || distance <= .5 ? Math.round(255*alpha) : 0;
        out.fill(value, channels*p, channels*p+3);
        continue;
      }
      const blend = s.blend > 1 ? Math.max(0, .5-distance/s.blend) : 0;
      const own = samples[band], other = blend ? samples[left<=right ? band-1 : band+1] : own;
      for (let ch = channels*p; ch < channels*p+3; ch++) {
        const value = own[ch] + blend*(other[ch]-own[ch]);
        out[ch] = Math.round(original ? original[ch]+alpha*(value-original[ch]) : value);
      }
    }
  }
}
