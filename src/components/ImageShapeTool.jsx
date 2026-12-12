import React from "react";
import { ArrowUpRight, Circle, Square } from "lucide-react";

export const shapeTools = [["rectangle", Square, "Rectangle"], ["ellipse", Circle, "Circle"], ["arrow", ArrowUpRight, "Arrow"]];

export function ImageShapeTool({ tool, choose, disabled, selection }) {
  const [last, setLast] = React.useState("rectangle");
  const menu = React.useRef(null);
  const trigger = React.useRef(null);
  const current = shapeTools.find(([id]) => id === tool) || shapeTools.find(([id]) => id === last && !(selection && id === "arrow")) || shapeTools[0];
  const [id, Icon, label] = current;
  function open(event) {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    const rect = trigger.current.getBoundingClientRect();
    const panel = menu.current;
    if (panel.matches(":popover-open")) return;
    panel.style.left = Math.min(innerWidth - 148, rect.right + 4) + "px";
    panel.style.top = Math.min(innerHeight - 135, rect.top) + "px";
    panel.showPopover();
    panel.querySelector('[aria-checked="true"]')?.focus();
  }
  return <div className="ies-shape-group" onContextMenu={open}>
    <button ref={trigger} type="button" className={"ies-icon " + (tool === id ? "active" : "")} aria-label={label} aria-pressed={tool === id}
      title={label + " · Right-click for shapes"} disabled={disabled} aria-haspopup="menu" onClick={() => choose(id)}
      onAuxClick={e => { if (e.button === 2) open(e); }}
      onKeyDown={e => { if (e.key === "ArrowDown") open(e); }}><Icon size={16} /></button>
    <button type="button" aria-label="Choose shape" title="Choose shape" className="ies-shape-caret" disabled={disabled} onClick={open}>▾</button>
    <div ref={menu} popover="auto" role="menu" aria-label="Shape tools" className="ies-shape-menu" onKeyDown={e => {
      const buttons = [...menu.current.querySelectorAll("button:not(:disabled)")];
      if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); buttons[(buttons.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length].focus(); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); menu.current.hidePopover(); trigger.current.focus(); }
    }}>
      {shapeTools.map(([key, Glyph, name]) => <button type="button" key={key} role="menuitemradio" aria-checked={key === id} disabled={selection && key === "arrow"}
        onClick={() => { setLast(key); choose(key); menu.current.hidePopover(); trigger.current.focus(); }}><Glyph size={15}/>{name}</button>)}
    </div>
  </div>;
}
