import React from "react";
import { CanvasVideo } from "./CanvasVideo.jsx";
import { ComparisonVideo } from "./ComparisonVideo.jsx";
import { Box, ChevronLeft, ChevronRight, Download, FileAudio, FileImage, Film, FolderOpen, GripVertical, ImagePlus, PanelRightClose, Plus, RefreshCw, Video, X } from "lucide-react";
import { capitalizeMediaType, displayMediaUrl, finishOutputItemDragData, fullResolutionFallbackAttemptAttribute, fullResolutionImageProps, nextFullResolutionImageFallback, outputDragMime as defaultOutputDragMime, previewImageUrl, setOutputItemDragData, videoPosterUrl } from "../mediaAssets.js";
import { normalizedResultItems, resultDownloadFileName, resultPreviewIndex } from "../mediaResults.js";
import { imageEditDraftScope, imageLayerDraftKey } from "../imageLayerDrafts.js";

const LazyModel3DViewer = React.lazy(() => import("./Model3DViewer.jsx").then((module) => ({ default: module.Model3DViewer })));
const LazyImageEditStudio = React.lazy(() => import("./ImageEditStudio.jsx").then((module) => ({ default: module.ImageEditStudio })));
const projectOutputDrawerDefaultWidth = 116;
const projectOutputDrawerMinWidth = 116;
const projectOutputDrawerMaxWidth = 560;
const projectOutputDrawerWidthStorageKey = "newtnode.project-output-drawer-width";

function clampedProjectOutputDrawerWidth(width, workspace) {
  const workspaceWidth = workspace?.getBoundingClientRect?.().width || window.innerWidth || projectOutputDrawerMaxWidth;
  const toolbarAllowance = workspace?.classList?.contains("toolbar-collapsed") ? 0 : 196;
  const availableWidth = workspaceWidth - toolbarAllowance - 336;
  const responsiveMaximum = Math.max(projectOutputDrawerMinWidth, Math.min(projectOutputDrawerMaxWidth, availableWidth));
  return Math.round(Math.min(responsiveMaximum, Math.max(projectOutputDrawerMinWidth, Number(width) || projectOutputDrawerDefaultWidth)));
}

export function MediaPreview({ node, onPreviewOpen }) {
  if (!node.data.resultUrl) {
    return (
      <div className="media-preview empty">
        <UploadIcon type={node.type} />
        <span>No upload yet</span>
      </div>
    );
  }

  const dragItem = {
    id: `${node.id}:${node.data.resultUrl}`,
    url: node.data.resultUrl,
    type: node.type,
    label: node.data.fileName || capitalizeMediaType(node.type),
    fileName: node.data.fileName || "",
    mimeType: node.data.mimeType || "",
    sourceNodeId: node.id,
    sourcePort: `${node.type}Out`
  };
  function startPreviewDrag(event) {
    setOutputItemDragData(event.dataTransfer, dragItem, defaultOutputDragMime);
  }

  function endPreviewDrag(event) {
    finishOutputItemDragData(dragItem, event);
  }

  function startVideoHandleDrag(event) {
    event.stopPropagation();
    startPreviewDrag(event);
  }

  function endVideoHandleDrag(event) {
    event.stopPropagation();
    endPreviewDrag(event);
  }

  if (node.type === "image") {
    const itemIndex = Math.max(0, normalizedResultItems(node.data.resultItems, node.data.resultUrl, "image").findIndex((item) => item.url === node.data.resultUrl));
    return (
      <div
        className="media-preview aspect-safe-media-frame nodrag"
        draggable
        onPointerDown={(event) => event.stopPropagation()}
        onDragStart={startPreviewDrag}
        onDragEnd={endPreviewDrag}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onPreviewOpen?.({
            ...dragItem,
            type: "image",
            editContext: {
              type: "nodeResult",
              nodeId: node.id,
              itemIndex
            }
          });
        }}
        title="Drag image into another node or double-click to edit"
      >
        <img {...fullResolutionImageProps(node.data.resultUrl, node.data.fileName)} src={displayMediaUrl(previewImageUrl(node.data.resultUrl, node.data.thumbnailUrl))} alt={node.data.fileName || "Uploaded image"} draggable={false} loading="lazy" decoding="async" onError={useNewtNodeImageFallback} />
      </div>
    );
  }

  if (node.type === "video") {
    return (
      <div
        className="media-preview aspect-safe-media-frame nodrag"
        draggable
        onPointerDown={(event) => event.stopPropagation()}
        onDragStart={startPreviewDrag}
        onDragEnd={endPreviewDrag}
        title="Drag video to the canvas to create another Video node, or add it to Timeline."
      >
        <CanvasVideo key={node.data.resultUrl} item={node.data.resultUrl} src={displayMediaUrl(node.data.resultUrl)} controls muted loop playsInline preload="metadata" draggable={false} onLoadedMetadata={useNewtNodeVideoReady} onError={useNewtNodeVideoFallback} />
        <button
          type="button"
          className="video-output-drag-handle"
          draggable
          title="Drag video to the canvas or Timeline media bin"
          aria-label="Drag video output"
          onPointerDown={(event) => event.stopPropagation()}
          onDragStart={startVideoHandleDrag}
          onDragEnd={endVideoHandleDrag}
        >
          <GripVertical size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="media-preview audio" draggable onDragStart={startPreviewDrag} onDragEnd={endPreviewDrag} title="Drag audio into another node">
      <FileAudio size={28} />
      <audio src={displayMediaUrl(node.data.resultUrl)} controls />
    </div>
  );
}

export function UploadIcon({ type }) {
  if (type === "image") return <FileImage size={22} />;
  if (type === "video") return <Video size={22} />;
  if (type === "audio") return <FileAudio size={22} />;
  return <Plus size={22} />;
}

export const ProjectOutputDrawer = React.memo(function ProjectOutputDrawer({
  items,
  total = 0,
  assetScope = "project",
  onAssetScopeChange,
  onClose,
  onOpenFolder,
  onRefresh,
  onLoadMore,
  hasMore = false,
  loading = false,
  error = "",
  onPreviewOpen,
  openFolderBusy = false,
  outputDragMime = defaultOutputDragMime
}) {
  const drawerRef = React.useRef(null);
  const moreRef = React.useRef(null);
  React.useEffect(() => {
    if (!hasMore || loading || error || !moreRef.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onLoadMore?.();
    }, { root: moreRef.current.closest(".project-output-list"), rootMargin: "180px" });
    observer.observe(moreRef.current);
    return () => observer.disconnect();
  }, [hasMore, loading, error, onLoadMore]);
  const resizeDragRef = React.useRef(null);
  const resizeFrameRef = React.useRef(null);
  const [drawerWidth, setDrawerWidth] = React.useState(projectOutputDrawerDefaultWidth);

  const applyDrawerWidth = React.useCallback((width, persist = false) => {
    const workspace = drawerRef.current?.closest(".node-workspace");
    if (!workspace) return projectOutputDrawerDefaultWidth;
    const nextWidth = clampedProjectOutputDrawerWidth(width, workspace);
    workspace.style.setProperty("--project-output-drawer-width", `${nextWidth}px`);
    if (persist) {
      try {
        window.localStorage.setItem(projectOutputDrawerWidthStorageKey, String(nextWidth));
      } catch {
        // The rail remains resizable when browser storage is unavailable.
      }
    }
    return nextWidth;
  }, []);

  React.useLayoutEffect(() => {
    let storedWidth = projectOutputDrawerDefaultWidth;
    try {
      storedWidth = Number(window.localStorage.getItem(projectOutputDrawerWidthStorageKey)) || storedWidth;
    } catch {
      // Use the default width when browser storage is unavailable.
    }
    setDrawerWidth(applyDrawerWidth(storedWidth));
  }, [applyDrawerWidth]);

  React.useEffect(() => () => {
    if (resizeFrameRef.current) window.cancelAnimationFrame(resizeFrameRef.current);
    resizeDragRef.current?.workspace?.classList.remove("output-drawer-resizing");
  }, []);

  function scheduleDrawerWidth(width) {
    const drag = resizeDragRef.current;
    if (!drag) return;
    drag.pendingWidth = clampedProjectOutputDrawerWidth(width, drag.workspace);
    if (resizeFrameRef.current) return;
    resizeFrameRef.current = window.requestAnimationFrame(() => {
      resizeFrameRef.current = null;
      const activeDrag = resizeDragRef.current;
      if (activeDrag) applyDrawerWidth(activeDrag.pendingWidth);
    });
  }

  function startDrawerResize(event) {
    if (event.button !== 0) return;
    const workspace = drawerRef.current?.closest(".node-workspace");
    if (!workspace) return;
    event.preventDefault();
    event.stopPropagation();
    const startWidth = drawerRef.current.getBoundingClientRect().width;
    resizeDragRef.current = {
      pointerId: event.pointerId,
      handle: event.currentTarget,
      workspace,
      startX: event.clientX,
      startWidth,
      pendingWidth: startWidth
    };
    workspace.classList.add("output-drawer-resizing");
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveDrawerResize(event) {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    scheduleDrawerWidth(drag.startWidth + drag.startX - event.clientX);
  }

  function finishDrawerResize(event) {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    if (resizeFrameRef.current) {
      window.cancelAnimationFrame(resizeFrameRef.current);
      resizeFrameRef.current = null;
    }
    const nextWidth = applyDrawerWidth(drag.pendingWidth, true);
    resizeDragRef.current = null;
    drag.workspace.classList.remove("output-drawer-resizing");
    setDrawerWidth(nextWidth);
    if (drag.handle.hasPointerCapture?.(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  }

  function resizeDrawerWithKeyboard(event) {
    let nextWidth = drawerWidth;
    if (event.key === "ArrowLeft") nextWidth += 24;
    else if (event.key === "ArrowRight") nextWidth -= 24;
    else if (event.key === "Home") nextWidth = projectOutputDrawerDefaultWidth;
    else return;
    event.preventDefault();
    event.stopPropagation();
    setDrawerWidth(applyDrawerWidth(nextWidth, true));
  }

  const startDrag = React.useCallback((event, item) => {
    setOutputItemDragData(event.dataTransfer, item, outputDragMime);
  }, [outputDragMime]);

  return (
    <aside ref={drawerRef} className="project-output-drawer">
      <div
        className="output-drawer-resize-handle"
        role="separator"
        aria-label="Resize project output previews"
        aria-orientation="vertical"
        aria-valuemin={projectOutputDrawerMinWidth}
        aria-valuemax={projectOutputDrawerMaxWidth}
        aria-valuenow={drawerWidth}
        tabIndex={0}
        title="Drag left to enlarge project output previews"
        onPointerDown={startDrawerResize}
        onPointerMove={moveDrawerResize}
        onPointerUp={finishDrawerResize}
        onPointerCancel={finishDrawerResize}
        onLostPointerCapture={finishDrawerResize}
        onKeyDown={resizeDrawerWithKeyboard}
      >
        <GripVertical size={12} aria-hidden="true" />
      </div>
      <div className="output-drawer-header">
        <small className="project-output-count" title="Project outputs">{Math.max(total, items.length).toLocaleString()}</small>
        <div className="output-drawer-actions">
          <button onClick={onOpenFolder} disabled={!onOpenFolder || openFolderBusy} title="Open output folder" aria-label="Open output folder">
            <FolderOpen size={14} />
          </button>
          <button onClick={onRefresh} title="Refresh outputs" aria-label="Refresh outputs">
            <RefreshCw size={14} />
          </button>
          <button onClick={onClose} title="Hide project outputs" aria-label="Hide project outputs">
            <PanelRightClose size={16} />
          </button>
        </div>
        {onAssetScopeChange && <label className="canvas-asset-scope">Assets
          <select aria-label="Asset scope" value={assetScope} onChange={event => onAssetScopeChange(event.target.value)}>
            <option value="project">Project</option><option value="canvas">Canvas</option>
          </select>
        </label>}
      </div>
      <div className="project-output-list" aria-busy={loading}>
        {items.length ? (
          items.map((item) => (
            <ProjectOutputThumb
              key={item.id}
              item={item}
              onDragStart={startDrag}
              onDragEnd={(item, event) => finishOutputItemDragData(item, event)}
              onPreviewOpen={onPreviewOpen}
            />
          ))
        ) : (
          <div className="project-output-empty">
            <ImagePlus size={22} />
          </div>
        )}
        {error && <button type="button" className="project-output-more" title={error} aria-label={error} onClick={onRefresh}><RefreshCw size={16} /></button>}
        {hasMore && <button ref={moreRef} type="button" className="project-output-more" title="Load more project outputs" aria-label="Load more project outputs" disabled={loading} onClick={onLoadMore}><Plus size={16} /></button>}
      </div>
    </aside>
  );
});

const ProjectOutputThumb = React.memo(function ProjectOutputThumb({ item, onDragStart, onDragEnd, onPreviewOpen }) {
  const thumbRef = React.useRef(null);
  const posterUrl = videoPosterUrl(item);
  const mediaSrc = useLazyRailMediaSrc(thumbRef, displayMediaUrl(item.type === "image" ? previewImageUrl(item) : item.type === "video" ? posterUrl : item.thumbnailUrl || ""));
  const [failedPoster, setFailedPoster] = React.useState("");
  const KindIcon = item.type === "video" ? Film : item.type === "audio" ? FileAudio : item.type === "model3d" ? Box : FileImage;

  return (
    <div
      ref={thumbRef}
      className={`project-output-thumb ${item.type}`}
      draggable
      onDragStart={(event) => onDragStart(event, item)}
      onDragEnd={(event) => onDragEnd(item, event)}
      onDoubleClick={() => onPreviewOpen?.(item)}
      title={`${item.label || item.fileName || "Output"}\nDrag to canvas or double-click to preview`}
    >
      {item.type === "image" && mediaSrc && <img {...fullResolutionImageProps(item)} src={mediaSrc} alt={item.label || item.fileName || "Generated output"} draggable={false} loading="lazy" decoding="async" onError={useNewtNodeImageFallback} />}
      {item.type === "video" && mediaSrc && failedPoster !== mediaSrc && <img src={mediaSrc} alt={item.label || "Video output"} draggable={false} loading="lazy" decoding="async" onError={() => setFailedPoster(mediaSrc)} />}
      {(item.type === "model3d" || item.type === "audio" || !mediaSrc || failedPoster === mediaSrc) && (
        <div className="project-output-placeholder">
          <KindIcon size={22} />
        </div>
      )}
      <span className="project-output-kind">
        <KindIcon size={12} />
      </span>
    </div>
  );
});

function useLazyRailMediaSrc(ref, url) {
  const [loadedUrl, setLoadedUrl] = React.useState("");

  React.useEffect(() => {
    if (!url) {
      setLoadedUrl("");
      return undefined;
    }
    if (loadedUrl === url) return undefined;
    const element = ref.current;
    if (!element || typeof window === "undefined" || !("IntersectionObserver" in window)) {
      setLoadedUrl(url);
      return undefined;
    }

    const observer = new window.IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setLoadedUrl(url);
        observer.disconnect();
      },
      { rootMargin: "180px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, loadedUrl, url]);

  return loadedUrl === url ? url : "";
}

export function OutputPreviewLightbox({ item, navigationKey = "", allowVideoNavigation = false, onNavigate, onClose, onRenderImageEdit, onAcceptAiEdit, workflowContext, imageEditProvider = "", imageEditorModel, imageEditFalAvailable, imageEditKreaAvailable, imageEditAtlasAvailable, imageEditGoogleAvailable, nanoBanana3Provider, showApiCosts = false }) {

  const label = item.label || item.fileName || capitalizeMediaType(item.type);
  const KindIcon = item.type === "video" ? Film : item.type === "audio" ? FileAudio : Box;
  React.useEffect(() => {
    if (item.type === "image") return;
    function keyDown(event) {
      if (event.key === "Escape") onClose();
      else if (allowVideoNavigation && item.type === "video" && onNavigate && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
        event.preventDefault(); onNavigate(event.key === "ArrowLeft" ? -1 : 1);
      }
    }
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, [item.type, allowVideoNavigation, onNavigate, onClose]);
  if (item.type === "image") {
    return (
      <div className="output-lightbox-backdrop ies-backdrop" role="presentation" onPointerDown={(event) => event.stopPropagation()}>
        <React.Suspense fallback={<div className="image-edit-loading" role="status">Loading image editor...</div>}>
          <LazyImageEditStudio
            key={navigationKey + imageLayerDraftKey(imageEditDraftScope(workflowContext, item.editContext), item.url)}
            item={item}
            workflowContext={workflowContext}
            provider={imageEditProvider}
            model={imageEditorModel}
            falAvailable={imageEditFalAvailable ?? imageEditProvider === "fal"}
            nanoBanana3Provider={nanoBanana3Provider}
            googleAvailable={imageEditGoogleAvailable}
            kreaAvailable={imageEditKreaAvailable}
            atlasAvailable={imageEditAtlasAvailable ?? imageEditProvider === "atlas"}
            showApiCosts={showApiCosts}
            canApply={["previewLayout", "storyboardFrame", "nodeResult"].includes(item.editContext?.type)}
            onRenderImageEdit={onRenderImageEdit} onNavigate={onNavigate}
            onAccept={onAcceptAiEdit}
            onClose={onClose}
          />
        </React.Suspense>
      </div>
    );
  }

  return (
    <div className="output-lightbox-backdrop" role="presentation" onPointerDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className={`output-lightbox ${item.type}`} role="dialog" aria-modal="true" aria-label={label} onPointerDown={(event) => event.stopPropagation()}>
        <header>
          <span>
            <KindIcon size={15} />
            {label}
          </span>
          <div className="output-lightbox-header-actions">
            <button type="button" onClick={onClose} title="Close preview" aria-label="Close preview">
              <X size={15} />
            </button>
          </div>
        </header>
        <div className="output-lightbox-stage">
          {item.type === "video" && <video src={displayMediaUrl(item.url)} controls loop playsInline onLoadedMetadata={useNewtNodeVideoReady} onError={useNewtNodeVideoFallback} />}
          {item.type === "model3d" && <Model3DViewer url={item.url} assets={item.assets} label={label} />}
          {item.type === "audio" && (
            <div className="output-lightbox-audio">
              <FileAudio size={34} />
              <audio src={displayMediaUrl(item.url)} controls />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export function ResultPane({ label, resultUrl, resultItems = [], selectedIndex = 0, type, status, error, onSelectResult, onPreviewOpen, editContext, sourceNodeId = "", sourcePort = "", videoPreview }) {
  const items = normalizedResultItems(resultItems, resultUrl, type);
  const activeIndex = resultPreviewIndex(items, selectedIndex);
  const activeItem = items[activeIndex];
  const canDragActiveItem = activeItem?.type === "image" || activeItem?.type === "video" || activeItem?.type === "audio";
  const activeDragTitle = activeItem?.type === "video"
    ? "Drag video to the canvas to create another Video node, or add it to Timeline."
    : canDragActiveItem ? "Drag result into another node" : undefined;

  function selectOffset(offset) {
    if (!items.length) return;
    const nextIndex = (activeIndex + offset + items.length) % items.length;
    onSelectResult?.(nextIndex, items[nextIndex]);
  }

  function downloadActiveItem() {
    if (!activeItem?.url || activeItem.type === "wanSegment") return;
    const link = document.createElement("a");
    link.href = activeItem.url;
    link.download = resultDownloadFileName(activeItem);
    link.click();
  }

  function startResultDrag(event, stopPropagation = false) {
    if (!canDragActiveItem || !activeItem?.url) {
      event.preventDefault();
      return;
    }
    if (stopPropagation) event.stopPropagation();

    const dragItem = {
      id: activeItem.id || `${activeItem.type || type}:${activeItem.url}`,
      url: activeItem.url,
      type: activeItem.type || type,
      label: activeItem.label || activeItem.fileName || `Generated ${activeItem.type}`,
      fileName: activeItem.fileName || resultDownloadFileName(activeItem),
      mimeType: activeItem.mimeType || "",
      sourceNodeId,
      sourcePort
    };
    setOutputItemDragData(event.dataTransfer, dragItem, defaultOutputDragMime);
  }

  return (
    <div className={`result-pane ${items.length ? "has-result aspect-safe-media-frame" : ""} ${items.length > 1 ? "multi-result" : ""}`}>
      {activeItem && (
        <div
          className="result-carousel"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div
            className="result-item"
            draggable={canDragActiveItem}
            onDragStart={startResultDrag}
            onDragEnd={(event) => finishOutputItemDragData(activeItem, event)}
            onDoubleClick={(event) => {
              if (activeItem.type !== "image") return;
              event.preventDefault();
              event.stopPropagation();
              onPreviewOpen?.({
                ...activeItem,
                fileName: activeItem.fileName || resultDownloadFileName(activeItem),
                mimeType: activeItem.mimeType || "",
                editContext: editContext ? { ...editContext, itemIndex: activeIndex } : undefined
              });
            }}
            title={activeItem.type === "image" ? `Drag result to canvas or double-click to ${editContext ? "edit" : "preview"}` : activeDragTitle}
          >
            {activeItem.type === "image" && (
              <StableResultImage
                item={activeItem}
                src={displayMediaUrl(previewImageUrl(activeItem))}
                alt={activeItem.label || `Generated image ${activeIndex + 1}`}
              />
            )}
            {activeItem.type === "video" && (videoPreview ? <ComparisonVideo key={activeItem.originResultUrl || activeItem.url} preview={videoPreview} src={displayMediaUrl(videoPreview.url)} onReady={useNewtNodeVideoReady} onError={useNewtNodeVideoFallback} /> : <CanvasVideo key={activeItem.url} item={activeItem} src={displayMediaUrl(activeItem.url)} controls loop playsInline preload="metadata" draggable={false} onLoadedMetadata={useNewtNodeVideoReady} onError={useNewtNodeVideoFallback} />)}
            {activeItem.type === "video" && (
              <button
                type="button"
                className="video-output-drag-handle"
                draggable
                title="Drag video to the canvas or Timeline media bin"
                aria-label="Drag video output"
                onPointerDown={(event) => event.stopPropagation()}
                onDragStart={(event) => startResultDrag(event, true)}
                onDragEnd={(event) => {
                  event.stopPropagation();
                  finishOutputItemDragData(activeItem, event);
                }}
              >
                <GripVertical size={14} />
              </button>
            )}
            {activeItem.type === "audio" && <div className="result-audio"><FileAudio size={30} /><audio src={displayMediaUrl(activeItem.url)} controls preload="metadata" /></div>}
            {activeItem.type === "model3d" && <Model3DViewer url={activeItem.url} assets={activeItem.assets} label={activeItem.label || `3D model ${activeIndex + 1}`} />}
            {activeItem.type === "wanSegment" && (
              <div className="wansegment-result">
                <Film size={18} />
                <span>{activeItem.label || "WanSegment"}</span>
              </div>
            )}
          </div>
          {activeItem.type !== "wanSegment" && (
            <button type="button" className="result-download-button" onClick={downloadActiveItem} title={`Download ${activeItem.type === "model3d" ? "3D model" : "result"}`} aria-label="Download result">
              <Download size={14} />
            </button>
          )}
          {items.length > 1 && (
            <div className="result-cycle-controls" onPointerDown={(event) => event.stopPropagation()}>
              <button type="button" onClick={() => selectOffset(-1)} title="Previous generation">
                <ChevronLeft size={15} />
              </button>
              <span>{activeIndex + 1}/{items.length}</span>
              <button type="button" onClick={() => selectOffset(1)} title="Next generation">
                <ChevronRight size={15} />
              </button>
            </div>
          )}
        </div>
      )}
      {!items.length && <span>{status === "running" ? "Running..." : label}</span>}
      {error && <small>{error}</small>}
    </div>
  );
}

function StableResultImage({ item, src, alt }) {
  const [displaySrc, setDisplaySrc] = React.useState(src);

  React.useEffect(() => {
    if (!src || src === displaySrc) return undefined;
    if (typeof window === "undefined" || typeof window.Image !== "function") {
      setDisplaySrc(src);
      return undefined;
    }

    let cancelled = false;
    const nextImage = new window.Image();
    const reveal = () => {
      if (!cancelled) setDisplaySrc(src);
    };
    nextImage.onload = reveal;
    nextImage.onerror = reveal;
    nextImage.src = src;
    if (nextImage.complete) reveal();

    return () => {
      cancelled = true;
      nextImage.onload = null;
      nextImage.onerror = null;
    };
  }, [src, displaySrc]);

  return (
    <img
      {...fullResolutionImageProps(item)}
      src={displaySrc || src}
      alt={alt}
      draggable={false}
      loading="eager"
      decoding="async"
      onError={useNewtNodeImageFallback}
    />
  );
}

export function useNewtNodeImageFallback(event) {
  const image = event.currentTarget;
  if (image.src.endsWith("/newtnode-logo.png")) {
    const retryUrl = displayMediaUrl(image.getAttribute("data-full-resolution-url") || "");
    if (!retryUrl) return;
    image.classList.remove("newtnode-logo-fallback");
    image.src = retryUrl;
    return;
  }
  const fullResolutionUrl = displayMediaUrl(image.getAttribute("data-full-resolution-url") || "");
  const fallbackUrl = nextFullResolutionImageFallback(
    image.getAttribute("src") || image.currentSrc || image.src,
    fullResolutionUrl,
    image.getAttribute(fullResolutionFallbackAttemptAttribute) || ""
  );
  if (fallbackUrl) {
    image.setAttribute(fullResolutionFallbackAttemptAttribute, fallbackUrl);
    image.classList.remove("newtnode-logo-fallback");
    image.addEventListener("load", clearNewtNodeImageFallback, { once: true });
    image.src = fallbackUrl;
    return;
  }
  image.classList.add("newtnode-logo-fallback");
  image.src = "/newtnode-logo.png";
}

function clearNewtNodeImageFallback(event) {
  const image = event.currentTarget;
  image.classList.remove("newtnode-logo-fallback");
  image.removeAttribute(fullResolutionFallbackAttemptAttribute);
}

export function retryNewtNodeImageFallback(image) {
  const fullResolutionUrl = displayMediaUrl(image?.getAttribute?.("data-full-resolution-url") || "");
  if (!image || !fullResolutionUrl) return false;
  image.removeAttribute(fullResolutionFallbackAttemptAttribute);
  image.classList.remove("newtnode-logo-fallback");
  image.addEventListener("load", clearNewtNodeImageFallback, { once: true });
  image.src = fullResolutionUrl;
  return true;
}

export function useNewtNodeVideoFallback(event) {
  const video = event.currentTarget;
  if (!video.getAttribute("src") && video.poster.endsWith("/newtnode-logo.png")) return;
  video.classList.add("newtnode-logo-fallback", "newtnode-video-fallback");
  video.poster = "/newtnode-logo.png";
  video.removeAttribute("src");
  video.load();
}

export function useNewtNodeVideoReady(event) {
  const video = event.currentTarget;
  video.classList.remove("newtnode-logo-fallback", "newtnode-video-fallback");
  if (video.poster.endsWith("/newtnode-logo.png")) video.removeAttribute("poster");
}

export function Model3DViewer({ url, label, assets }) {
  return (
    <React.Suspense fallback={<Model3DViewerFallback label={label} />}>
      <LazyModel3DViewer url={url} assets={assets} label={label} />
    </React.Suspense>
  );
}

function Model3DViewerFallback({ label }) {
  return (
    <div className="model-3d-viewer loading" aria-label={label || "3D model viewer"} onPointerDown={(event) => event.stopPropagation()}>
      <div className="model-3d-canvas-host" />
      <span>Loading 3D...</span>
    </div>
  );
}
