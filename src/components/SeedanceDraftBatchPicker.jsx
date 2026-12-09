import { createContext, useContext, useState } from "react";
import { existingResultItemsForNode, resultPreviewIndex } from "../mediaResults.js";
import { previewStarKey, previewStarReferences } from "../previewSelection.js";
import { seedanceVersion, seedanceDraftFinishResolutions, seedanceDraftFinishLabel } from "../seedanceDraft.js";

export const DraftPreviewStarsContext = createContext(new Map());

export function SeedanceDraftBatchPicker({ node, sourcePort, drafts, running, onFinish }) {
  const [selection, setSelection] = useState([]);
  const items = existingResultItemsForNode(node, "video");
  const activeDraftId = items[resultPreviewIndex(items, node.data.selectedResultIndex)]?.seedanceDraft?.receiptId;
  const starKeys = useContext(DraftPreviewStarsContext).get(node.id);
  const starredDraftIds = new Set();
  if (starKeys?.size) {
    const starRefs = previewStarReferences({ sourceNodeId: node.id, sourcePort, items });
    for (const [index, item] of items.entries()) {
      if (item.seedanceDraft && starKeys.has(previewStarKey(starRefs[index]))) {
        starredDraftIds.add(item.seedanceDraft.receiptId);
      }
    }
  }
  const receiptIds = drafts.map(item => item.seedanceDraft.receiptId);
  const selected = receiptIds.filter(id => selection.includes(id));
  const canFinish4k = drafts.filter(item => selected.includes(item.seedanceDraft.receiptId))
    .every(item => seedanceDraftFinishResolutions(item.seedanceDraft.provider).includes("4k"));

  return (
    <details className="seedance-draft-batch nodrag nopan" onPointerDown={event => event.stopPropagation()}>
      <summary>Finish multiple drafts ({drafts.length} available)</summary>
      <div className="seedance-draft-batch-list nowheel" style={{ "--visible-draft-rows": Math.min(drafts.length, 4) }}>
        {drafts.map(item => {
          const id = item.seedanceDraft.receiptId;
          const { name } = seedanceVersion(item);
          return <label key={id} title={name} aria-current={id === activeDraftId ? "true" : undefined}>
            <input type="checkbox" checked={selected.includes(id)} disabled={running} onChange={event => {
              setSelection(event.target.checked ? [...selected, id] : selected.filter(value => value !== id));
            }} />
            <span className={starredDraftIds.has(id) ? "is-starred" : undefined}>{name}</span>
          </label>;
        })}
      </div>
      <div className="seedance-draft-actions">
        <button type="button" disabled={running || !drafts.length} onClick={() => setSelection(selected.length === drafts.length ? [] : receiptIds)}>
          {selected.length === drafts.length ? "Clear selection" : "Select all"}
        </button>
        {(canFinish4k && selected.length ? ["1080p", "4k"] : ["1080p"]).map(resolution => (
          <button key={resolution} type="button" disabled={running || !selected.length} onClick={() => onFinish(selected, resolution)}
            title="Each selected draft is finished and billed separately using its original provider and key.">
            Finish selected at {seedanceDraftFinishLabel(resolution)} ({selected.length})
          </button>
        ))}
      </div>
    </details>
  );
}
