import React from "react";
import { Shuffle } from "lucide-react";
import { NodeRow } from "./NodePorts.jsx";
import { sliceFields, sliceSettings } from "../timeSlice.js";

const sliceCounts = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48];
const sliceAngles = Array.from({length: 12}, (_, i) => i * 15 - 75);
function pickDifferent(options, current) {
  const choices = options.filter(value => value !== current);
  return choices[Math.floor(Math.random() * choices.length)];
}

export default function TimeSliceControls({ raw, save, busy }) {
  const settings = sliceSettings(raw);
  const wave = settings.effect === "Wave";
  const dual = settings.effect === "Dual";
  function randomize() {
    const next = {
      ...settings,
      slices: pickDifferent(sliceCounts, settings.slices),
      angle: pickDifferent(sliceAngles, settings.angle),
      spacing: pickDifferent(sliceFields.spacing.options, settings.spacing),
      seed: Math.floor(Math.random() * 0x100000000)
    };
    if (dual) {
      // "pairs" and "aabb" describe the same repeating layout.
      next.pattern = pickDifferent(["alternate", "aba", "aabb", "abba"], settings.pattern === "pairs" ? "aabb" : settings.pattern);
    }
    if (!wave && settings.animate) {
      next.slicesEnd = pickDifferent(sliceCounts, settings.slicesEnd);
      next.angleEnd = pickDifferent(sliceAngles, settings.angleEnd);
    }
    save(next);
  }
  function field(id) {
    const { label, options, min, max, step } = sliceFields[id];
    const value = settings[id];
    const set = next => save({ ...raw, [id]: next });
    const props = { "aria-label": label, disabled: busy };
    return <NodeRow key={id} label={label}>
      {options ? <select {...props} value={value} onChange={e => set(e.target.value)}>
        {options.map(option => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
      </select> : typeof value === "boolean" ? <input {...props} type="checkbox" checked={value} onChange={e => set(e.target.checked)} />
        : <div className="slice-number">{id !== "seed" && id !== "frameCount" && <input type="range" aria-label={label+" slider"}
          min={min} max={max} step={step} value={value} onChange={e=>set(e.target.valueAsNumber)} />}
          <input {...props} key={value} type="number" min={min} max={max} step={step} defaultValue={value}
          onBlur={e => {
            const input = e.currentTarget;
            if (Number.isFinite(input.valueAsNumber) && input.validity.valid) set(input.valueAsNumber);
            else input.value = value;
          }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} /></div>}
    </NodeRow>;
  }
  return <>
    {field("effect")}
    <button type="button" className="slice-randomize" onClick={randomize} disabled={busy}>
      <Shuffle size={14} aria-hidden="true" /> Randomize slices
    </button>
    {["slices", "angle", ...(wave ? ["maxOffset", "waveCount", "waveSpeed"] : ["offset"]),
      ...(dual ? ["offsetB", "pattern", "mix"] : []), "loop", "output"].map(field)}
    <details className="model-settings-drawer"><summary>Slice settings</summary>
      {["spacing", ...(wave ? [] : ["direction", "curve", "jitter"]), "blend", "seed"].map(field)}
      {!wave && field("animate")}
      {!wave && settings.animate && ["slicesEnd", "angleEnd", "offsetEnd", ...(dual ? ["offsetBEnd"] : []), "temporalCurve", "frameCount"].map(field)}
    </details>
  </>;
}
