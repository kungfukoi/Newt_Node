import React from "react";
import { imageEditColors } from "../imageEdit.js";
import { Crop, FlipHorizontal, FlipVertical, RotateCw, Paintbrush, Sun, CaseSensitive, Move, Hand, ScanSearch, Boxes, Pencil, Stamp, Eraser, Type, Undo2, Redo2, Trash2 } from "lucide-react";
import { ImageShapeTool, shapeTools } from "./ImageShapeTool.jsx";

const groups = [
  [["move", Move, "Move"], ["hand", Hand, "Pan"]],
  [["object", ScanSearch, "Object Selection"], ["boxes", Boxes, "Boxes"]],
  [["pen", Pencil, "Draw"], ["stamp", Stamp, "Clone Stamp"], ["eraser", Eraser, "Erase marks"]],
  [["shape"], ["text", Type, "Text note"]],
  [["crop", Crop, "Crop image"], ["flipHorizontal", FlipHorizontal, "Flip horizontal"], ["flipVertical", FlipVertical, "Flip vertical"], ["rotateClockwise", RotateCw, "Rotate 90 degrees clockwise"]],
  [["overlay", CaseSensitive, "Text overlay"], ["inpaint", Paintbrush, "Inpaint with brush"], ["tone", Sun, "Adjust brightness, contrast, saturation, and curves"]]
];

const toolNames = new Map([...groups.flat(), ...shapeTools].map(([id, , label]) => [id, label]));
export const imageEditToolLabel = id => id === "tone" ? "Adjustments" : toolNames.get(id) || "";

export function IconButton({ icon: Icon, label, active = false, ...props }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active}
    className={`ies-icon ${active ? "active" : ""}`} {...props}><Icon size={18} /></button>;
}

export function ImageEditToolbar({ current, choose, disabled, selection, undo, redo, clear }) {
  return <div className="ies-toolbar" role="toolbar" aria-label="Drawing tools">
    {groups.map((group, i) => <React.Fragment key={group[0][0]}>
      {i > 0 && <div className="ies-divider" />}
      {group.map(([id, icon, label]) => id === "shape" ?
        <ImageShapeTool key={id} tool={current} choose={choose} disabled={disabled(id)} selection={selection} /> :
        <IconButton key={id} icon={icon} label={label} active={id === current} disabled={disabled(id)} onClick={() => choose(id)} />)}
    </React.Fragment>)}
    <div className="ies-divider" />
    <IconButton icon={Undo2} label="Undo stroke" onClick={undo.run} disabled={undo.disabled} />
    <IconButton icon={Redo2} label="Redo stroke" onClick={redo.run} disabled={redo.disabled} />
    <IconButton icon={Trash2} label="Clear active layer" onClick={clear.run} disabled={clear.disabled} />
  </div>;
}

function OptionSlider({ label, accessibleName, value, readout, min, max, step = 1, change }) {
  return <label className="ies-option-slider"><span>{label}</span>
    <input type="range" aria-label={accessibleName} aria-valuetext={readout} min={min} max={max} step={step}
      value={value} onChange={event => change(event.target.valueAsNumber)} /><output>{readout}</output>
  </label>;
}

export function DrawingToolOptions({ tool, layer, size, inlinePixels, masking, brushSize, setBrushSize, opacity, setOpacity,
  hardness, setHardness, aligned, setAligned, color, setColor, note, setNote, disabled }) {
  const diameter = size ? Math.max(1, Math.round(Math.min(size.width, size.height) * brushSize / 100)) + " px" : brushSize.toFixed(1) + "%";
  return <fieldset className="ies-drawing-options" aria-label="Drawing tool options" disabled={disabled}>
    <OptionSlider label="Size" accessibleName="Brush size" min={0.2} max={12} step={0.2} value={brushSize} readout={diameter} change={setBrushSize} />
    {layer === "drawing" && <OptionSlider label="Opacity" accessibleName="Drawing opacity" min={10} max={100} value={opacity} readout={opacity + "%"} change={setOpacity} />}
    {inlinePixels && <OptionSlider label="Hardness" accessibleName="Brush hardness" min={0} max={100} value={hardness} readout={hardness + "%"} change={setHardness} />}
    {inlinePixels && !masking && <label><input type="checkbox" checked={aligned} onChange={event => setAligned(event.target.checked)} /> Aligned sample</label>}
    {layer === "drawing" && !inlinePixels && <div className="ies-color-row" role="group" aria-label="Drawing color">
      {imageEditColors.map(value => <button type="button" key={value} aria-label={"Color " + value} title={value}
        aria-pressed={color === value} className={"ies-swatch" + (color === value ? " active" : "")}
        style={{ background: value }} onClick={() => setColor(value)} />)}
      <input aria-label="Custom drawing color" type="color" value={color} onChange={event => setColor(event.target.value)} />
    </div>}
    {tool === "text" && <label>Text <textarea rows={1} aria-label="Text note" maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></label>}
  </fieldset>;
}
