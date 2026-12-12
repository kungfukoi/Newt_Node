import { outputFormat, outputRatios, outputResolutions } from "../../public/mograph/output-format.mjs";
import React from "react";
import { createPortal } from "react-dom";
import { moGraphApi } from "../api/newtApi.js";
import { NodeRow, OutputPortRow } from "./NodePorts.jsx";
import { ResultPane } from "./MediaViews.jsx";
import { maxAudioTracks, moGraphActivePorts } from "../nodeRunners/mograph.js";
import "./mograph.css";
import TimeSliceEditor from "./TimeSliceEditor.jsx";

export default function MoGraphNodeBody({ node, config, inputs, onUpdate, onRun, onPreviewOpen, ...ports }) {
  const [editing, setEditing] = React.useState(false);
  const d = node.data;
  const patch = value => onUpdate(node.id, value);
  const busy = ["running", "uploading"].includes(d.status);
  const results = d.resultItems || [];
  const slicing = d.moGraphTool === "TimeSlice";
  const warp = d.moGraphTool === "Warp Director";
  const director = warp ? "Warp Director" : "Face Director";
  const takeKey = warp ? "warpTake" : "moGraphTake";
  const modeKey = warp ? "warpMode" : "moGraphMode";
  const promptKey = warp ? "warpPrompt" : "prompt";
  const mode = d[modeKey] || (warp ? "Overlay" : "Control");
  const emptyWarp = warp && !d.warpTake?.clouds?.some(c => c.enabled);
  const activePorts = moGraphActivePorts(d, config.input);
  const inactiveWires = config.input.filter(p => !activePorts.includes(p) && ports.connectedPortKeys.has(node.id+":"+p.id));
  const count = activePorts.length - 2;
  const last = activePorts.at(-1).id;
  function trackSummary(port) {
    const names = inputs.audioTracks.filter(track => track.port === port).map(track => track.name);
    const summary = names.length > 1 ? names.length + " tracks · " + names.join(", ") : names[0] || "Optional driver";
    return <span className="mograph-track" title={names.join("\n")}>{summary}</span>;
  }
  const canRemove = count > 1 && !inputs.audioTracks.some(track => track.port === last)
    && !d.warpTake?.clouds?.some(c => c.routes.some(r => r.track.split(":")[0] === last))
    && !d.moGraphTake?.tracks?.routes?.some(route => route.track?.split(":")[0] === last)
    && !d.moGraphTake?.tracks?.fx?.some(fx => fx.track?.split(":")[0] === last);
  const selectedAudio = d.moGraphOutputAudio || "";
  const { ratio, resolution, width, height } = outputFormat(d.moGraphOutputFormat);
  const paid = !slicing && mode === "fal";
  const frames = d[takeKey]?.n || 121;
  const seconds = (frames - 1) / 24;
  const quoteKey = [ratio, resolution, frames].join("/");
  const [retry, refreshQuote] = React.useReducer(n => n + 1, 0);
  const [quote, setQuote] = React.useState(null);
  React.useEffect(() => {
    let active = true;
    setQuote(null);
    if (paid) moGraphApi.quote(frames, { ratio, resolution }).then(
      value => { if (active) setQuote(Number.isFinite(value.usd) && value.usd > 0 ? { ...value, key:quoteKey } : { error:"Could not confirm the fal estimate." }); },
      error => { if (active) setQuote({ error: error.message }); }
    );
    return () => { active = false; };
  }, [paid, frames, ratio, resolution, quoteKey, retry, d.error]);
  const estimateUsd = quote?.key === quoteKey ? quote.usd : null;
  const estimate = estimateUsd ? " · ~$" + (Math.ceil(estimateUsd * 1000) / 1000).toFixed(3) : "";
  function initialize(event) {
    event.currentTarget.contentWindow.initializeMoGraph({
      ...inputs, format: { ratio, resolution }, take: d[takeKey], results, selectedResult: d.selectedResultIndex, outputAudio: selectedAudio,
      onClose(take, outputAudio = selectedAudio, format = { ratio, resolution }) {
        if (take) patch({ [takeKey]: take, moGraphOutputAudio: outputAudio, moGraphOutputFormat: format });
        setEditing(false);
      }
    });
  }
  return <div className="node-body model-node-body mograph-body">
    <ResultPane label="Run MoGraph to see video" resultItems={results} selectedIndex={d.selectedResultIndex || 0}
      type="video" status={d.status} error={d.error} sourceNodeId={node.id} sourcePort="videoOut"
      onSelectResult={i => patch({ selectedResultIndex: i, resultUrl: results[i]?.url || "" })} onPreviewOpen={onPreviewOpen} />
    <NodeRow label="Tool"><select aria-label="MoGraph tool" value={slicing ? "TimeSlice" : director} disabled={busy}
      onChange={e => patch({ moGraphTool: e.target.value })}><option>Face Director</option><option>Warp Director</option><option>TimeSlice</option></select></NodeRow>
    {slicing ? <>
      {activePorts.map(p => <NodeRow key={p.id} label={p.label} node={node} inputPort={p} {...ports}>
        {inputs[p.id] ? "Connected" : p.id === "sliceMaskIn" ? "Optional image or video" : p.id === "videoBIn" ? "Used by Dual" : "Connect video"}
      </NodeRow>)}
      <button type="button" className="mograph-open" disabled={busy} onClick={()=>setEditing(true)}>Open TimeSlice · {d.timeSlice?.effect || "Cascade"}</button>
      {inputs.missing && <p className="utility-model-description">{inputs.missing}</p>}
    </> : <>
    {activePorts.map(p => <NodeRow key={p.id} label={warp && p.id === "imageIn" ? "Image" : p.label} node={node} inputPort={p} {...ports}>
      {p.id === "imageIn" ? inputs.connected ? "Connected image" :
        <label><input type="checkbox" checked={!!d.moGraphSample} disabled={busy} onChange={e => patch({ moGraphSample: e.target.checked })} /> Use sample portrait</label>
        : p.id === "warpMaskIn" ? inputs.warpMask ? "Connected mask" : "Optional · white moves"
        : p.id === "depthIn" ? inputs.depth ? "Connected map" : "Optional image"
        : <div className="mograph-audio-input">
          {trackSummary(p.id)}
          {p.id === last && <>
            <button type="button" aria-label="Add audio input" title="Add audio input" disabled={busy || count >= maxAudioTracks}
              onClick={() => patch({ moGraphAudioCount: count + 1 })}>+</button>
            <button type="button" aria-label="Remove last audio input" title="Remove the last unused audio input" disabled={busy || !canRemove}
              onClick={() => patch({ moGraphAudioCount: count - 1 })}>−</button>
          </>}
        </div>}
    </NodeRow>)}
    <button type="button" className="mograph-open" disabled={busy || !!inputs.missing} title={inputs.missing}
      onClick={() => setEditing(true)}>Open {director} · {seconds}s</button>
    <NodeRow label="Output"><select aria-label="MoGraph output" disabled={busy} value={mode}
      onChange={e => patch({ [modeKey]: e.target.value })}>
      <option value="Control">Control map</option><option value="Overlay">{warp ? "Image overlay" : "Portrait overlay"}</option>
      <option value="Rig">3D rig</option><option value="fal">LTX 2.3 Quality · fal</option>
    </select></NodeRow>
    {(inputs.audioTracks.length > 0 || selectedAudio) && <NodeRow label="Output audio">
      <select aria-label="MoGraph output audio" value={selectedAudio} disabled={busy} title={inputs.soundtrack?.label || "Silent"}
        onChange={e => patch({ moGraphOutputAudio: e.target.value, ...(d[takeKey] && e.target.value
          ? { [takeKey]: { ...d[takeKey], monitor: e.target.value } } : {}) })}>
        <option value="">Silent</option>
        {inputs.missingSoundtrack && !inputs.soundtrack && <option value={selectedAudio}>Disconnected</option>}
        {inputs.audioTracks.map(track => <option key={track.id} value={track.id}>{track.name} · {track.label.split(" · ")[0]}</option>)}
      </select>
    </NodeRow>}
    {inputs.missingSoundtrack && <p className="utility-model-description" role="alert">{inputs.missingSoundtrack}</p>}
    {d.moGraphWarning && <p className="utility-model-description" role="alert">{d.moGraphWarning}</p>}
    {results.length > 0 && inputs.soundtrack?.url && <button className="mograph-audio-copy" type="button" disabled={busy}
      title="Add only the selected audio to a new copy of the displayed video. No generation charge."
      onClick={() => onRun(node, "mograph-audio-copy")}>Save copy with audio · Local</button>}
    <details className="model-settings-drawer" open={!!d.settingsOpen}
      onToggle={e => { if (e.currentTarget.open !== !!d.settingsOpen) patch({ settingsOpen: e.currentTarget.open }); }}>
      <summary>Settings</summary>
      <NodeRow label="Aspect ratio"><select aria-label="MoGraph aspect ratio" value={ratio} disabled={busy}
        onChange={e => patch({ moGraphOutputFormat: { ratio:e.target.value, resolution } })}>
        {outputRatios.map(value => <option key={value}>{value}</option>)}</select></NodeRow>
      <NodeRow label="Resolution"><select aria-label="MoGraph resolution" value={resolution} disabled={busy}
        onChange={e => patch({ moGraphOutputFormat: { ratio, resolution:e.target.value } })}>
        {outputResolutions.map(value => <option key={value} value={value}>{value}</option>)}</select></NodeRow>
      <p className="utility-model-description">{width} × {height} · 24 fps · MP4. Only Output audio is included. {paid ? "Run sends the image and motion guide to fal." : "Local export. No generation cost."}</p>
      <NodeRow label="fal prompt"><textarea aria-label="MoGraph fal prompt" placeholder="Automatic from motion" value={d[promptKey] || ""}
        disabled={busy} onChange={e => patch({ [promptKey]: e.target.value })} /></NodeRow>
    </details>
    {paid && quote?.error && <p className="utility-model-description">{quote.error} <button type="button" onClick={refreshQuote}>Refresh estimate</button></p>}
    </>}
    {inactiveWires.map(p => <NodeRow key={p.id} label={p.label} node={node} inputPort={p} {...ports}>Inactive in this tool</NodeRow>)}
    <OutputPortRow node={node} port={config.output[0]} {...ports} />
    <button type="button" className="run-node-button" disabled={busy || emptyWarp || !!inputs.missing || !!inputs.missingSoundtrack || (paid && !estimateUsd)} title={inputs.missingSoundtrack || inputs.missing || (emptyWarp ? "Place a point in Warp Director first." : "")}
      onClick={() => onRun(node, paid ? { moGraphEstimateUsd: estimateUsd } : {})}>{busy ? d.moGraphProgress || "Preparing…" : paid ? "Run · fal" + estimate : "Run"}</button>
    {editing && slicing && createPortal(<TimeSliceEditor inputs={inputs} initial={d.timeSlice} onClose={settings=>{
      if (settings) patch({timeSlice:settings});
      setEditing(false);
    }} />,document.body)}
    {editing && !slicing && createPortal(<div className="mograph-modal" role="dialog" aria-modal="true" aria-label={director}
      onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
      <iframe title={director} src={warp ? "/mograph/warp.html" : "/mograph/index.html"} onLoad={initialize} />
    </div>, document.body)}
  </div>;
}
