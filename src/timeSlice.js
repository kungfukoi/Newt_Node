const curves = ["linear", "ease_in", "ease_out", "ease_in_out", "exponential"];
const number = (label, value, min, max, step = 1) => ({ label, value, min, max, step });
const choice = (label, options) => ({ label, value: options[0], options });

export const sliceFields = {
  effect: choice("Effect", ["Cascade", "Wave", "Dual"]),
  slices: number("Slices", 20, 1, 2000),
  angle: number("Angle (°)", 0, -180, 180),
  offset: number("Offset A (frames)", 1, -120, 120),
  offsetB: number("Offset B (frames)", 1, -120, 120),
  maxOffset: number("Wave depth (frames)", 8, 1, 120),
  waveCount: number("Wave count", 1, .25, 20, .25),
  waveSpeed: number("Wave speed", 2, 0, 50, .25),
  pattern: choice("Pattern", ["alternate", "pairs", "aba", "aabb", "abba"]),
  mix: number("Source B mix", .5, 0, 1, .05),
  loop: choice("Clip ends", ["loop", "ping_pong", "trim"]),
  spacing: choice("Spacing", [...curves.slice(0, 4), "random"]),
  direction: choice("Direction", ["forward", "reverse", "center_out", "edges_in"]),
  curve: choice("Cascade curve", curves),
  jitter: number("Jitter (frames)", 0, 0, 60),
  blend: number("Edge blend (px)", 0, 0, 400),
  seed: number("Seed", 0, 0, 4294967295),
  animate: { label: "Animate", value: false },
  slicesEnd: number("End slices", 60, 1, 2000),
  angleEnd: number("End angle (°)", 0, -180, 180),
  offsetEnd: number("End offset A", 6, -120, 120),
  offsetBEnd: number("End offset B", 6, -120, 120),
  temporalCurve: choice("Timing curve", curves),
  frameCount: number("Animation frames (0 = full clip)", 0, 0, 100000),
  output: choice("Output", ["Sliced video", "Slice edges", "Mask"])
};

export function sliceSettings(raw = {}) {
  const result = {};
  for (const [key, field] of Object.entries(sliceFields)) {
    const value = raw[key] ?? field.value;
    if (field.options ? !field.options.includes(value) : field.step
      ? !Number.isFinite(value) || value < field.min || value > field.max || (field.step === 1 && !Number.isInteger(value))
      : typeof value !== "boolean") throw Error("Invalid TimeSlice setting: " + field.label);
    result[key] = value;
  }
  return result;
}

export function slicePorts(data, colors = {}) {
  return [
    { id: "videoIn", label: "Video A", color: colors.video },
    { id: "videoBIn", label: "Video B", color: colors.video },
    { id: "sliceMaskIn", label: "Mask", color: colors.image }
  ];
}
