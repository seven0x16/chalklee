import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, Crop, Image as ImageIcon, LayoutTemplate, LoaderCircle, Sparkles, Trash2 } from "lucide-react";
import { createPortal } from "react-dom";
import { CHALKLEE_CROP_IMAGE_EVENT, CHALKLEE_REPLACE_IMAGE_EVENT, observeChalkLeeImageSlot } from "./imagePairs";
import { CHALKLEE_FULL_CROP, ChalkLeeImageCropFrame, chalkLeeTrimWhiteMargins, type ChalkLeeCropRect } from "./ChalkLeeImageCrop";
import { chalkLeeAlignAllImagesTransaction, chalkLeeAlignImageTransaction, chalkLeeImageAlignment, chalkLeeImageLayoutTransaction, chalkLeeImageRole, chalkLeePairCandidates, chalkLeePairImagesTransaction, type ChalkLeeImageAlign, type ChalkLeeImageLayout } from "./imageLayout";
import { imageBoxStyle } from "./imagePlacement";
import { useChalkLeeImageDrag } from "./imageDrag";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { chalkLeeGraphicPicture, type ChalkLeeImageRedraw } from "@chalklee/format";
import { AppSelect } from "../ui/AppSelect";
import { ChalkLeeCaption } from "./ChalkLeeCaption";
import { chalkLeeElementScale } from "./viewport";
import { chalkLeeClearOfLinesShift, chalkLeeTextLinesWithin } from "./floatingBarPlacement";
import { chalkLeeImageWidthPreset } from "./editing";
import { chalkLeeRecognizableImage, useChalkLeeImageAssistant } from "./questionAssistant";
import { chalkLeeImageSizeTransaction, constrainChalkLeeImageSize, resizeChalkLeeImage, type ChalkLeeImageResizeGeometry, type ChalkLeeImageResizeHandle, type ChalkLeeImageSize } from "./imageResize";
import { figureStatus, type FigureStep } from "../../../shared/redraw/figureHistory";
import { ChalkLeeFigureRedrawsContext } from "./figureRedraws";
import { ChalkLeeImageDisplayContext, ChalkLeeImagePictureEditingContext } from "./imageDisplayUrls";

const noSubscription = () => () => {};
const NO_STEPS: readonly FigureStep[] = [];

const handles = { nw: "左上角", ne: "右上角", sw: "左下角", se: "右下角" } as const;
const alignTitles = { left: "图片左对齐", center: "图片居中", right: "图片右对齐" } as const;
const alignIcons = { left: AlignLeft, center: AlignCenter, right: AlignRight } as const;

const imageLayouts = [
  { value: "block", label: "独占一行", title: "文字排在图片的上方和下方",
    lines: "M1 2h30M1 20h30", x: 9, y: 4, size: 14 },
  { value: "wrap", label: "文字绕排", title: "文字和选项可以排在图片旁边",
    lines: "M1 3h13M1 8h13M1 13h13M1 19h30", x: 17, y: 1, size: 14 },
  { value: "inline", label: "嵌入文字", title: "图片放在字间，随文字换行",
    lines: "M1 3h30M1 13h9M22 13h9M1 19h30", x: 11, y: 5, size: 10 }
] as const;

function imageLayoutPreview({ value }: { value: string }) {
  const preview = imageLayouts.find(item => item.value === value);
  if (!preview) return null;
  return <svg width="32" height="22" viewBox="0 0 32 22" aria-hidden="true">
    <path fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" d={preview.lines} />
    <ImageIcon x={preview.x} y={preview.y} size={preview.size} absoluteStrokeWidth strokeWidth={1.15} />
  </svg>;
}

export function ChalkLeeImageView({ editor, node, selected, getPos, updateAttributes, deleteNode }: NodeViewProps) {
  const inline = node.type.name === "imageInline";
  const layout: ChalkLeeImageLayout = inline ? "inline" : node.attrs.layout ?? "auto";
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [deletePreview, setDeletePreview] = useState(false);
  const slotRef = useRef<HTMLElement | null>(null);
  const [, refreshLayout] = useState(0);
  const drag = useChalkLeeImageDrag(editor, String(node.attrs.id));
  const toolsState = useRef<{ doc: typeof editor.state.doc; editable: boolean } | null>(null);
  toolsState.current = selected ? { doc: editor.state.doc, editable: editor.isEditable } : null;
  useEffect(() => observeChalkLeeImageSlot(editor.view.dom, String(node.attrs.id), target => {
    if (slotRef.current !== target) {
      slotRef.current = target;
      setSlot(target);
    }
    // Only the open toolbar needs fresh options when another picture or question changes.
    if (toolsState.current) {
      const doc = editor.state.doc, editable = editor.isEditable;
      if (toolsState.current.doc !== doc || toolsState.current.editable !== editable) {
        toolsState.current = { doc, editable };
        refreshLayout(value => value + 1);
      }
    }
  }), [editor, node.attrs.id, node.attrs.imagePairId]);
  const editable = selected && editor.isEditable;
  // Pairs across questions are not shown in columns, so columns offer none.
  const columns = editable ? Number(editor.view.dom.closest<HTMLElement>(".chalklee-paper")?.dataset.columnCount) || 1 : 0;
  const position = editable ? getPos() : undefined;
  const placed = typeof position === "number" && editor.state.doc.nodeAt(position)?.attrs.id === node.attrs.id;
  const role = placed ? chalkLeeImageRole(editor.state.doc, position) : inline ? "text" : "block";
  const candidates = columns === 1 && (role === "figure" || role === "block") ? chalkLeePairCandidates(editor.state.doc) : undefined;
  const owner = candidates?.find(i => i.node.attrs.id === node.attrs.id);
  const previous = owner && candidates?.find(i => i.index === owner.index - 1);
  const next = owner && candidates?.find(i => i.index === owner.index + 1);
  // A picture in a row of pictures has no alignment of its own.
  const placement = placed && !node.attrs.imagePairId && !slot ? chalkLeeImageAlignment(editor.state.doc, position) : null;
  // A shared row has no individual layout. Leaving all three choices available
  // lets the teacher take a picture out of the row with "独占一行".
  const currentLayout = slot || node.attrs.imagePairId ? "" : role === "figure" || layout === "auto" ? "block"
    : layout.startsWith("wrap-") ? "wrap" : layout;
  const applyLayout = (value: string) => {
    const mode = imageLayouts.find(item => item.value === value)?.value;
    if (!mode) return;
    // Wrapped pictures usually sit on the right; one the teacher aligned left stays on the left.
    const chosen = mode === "wrap" ? role === "block" && node.attrs.textAlign === "left" ? "wrap-left" : "wrap-right" : mode;
    const transaction = chalkLeeImageLayoutTransaction(editor.state, String(node.attrs.id), chosen);
    if (transaction) { editor.view.dispatch(transaction); editor.view.dispatch(closeHistory(editor.state.tr)); }
    editor.view.focus();
  };
  const align = (value: ChalkLeeImageAlign) => {
    const transaction = chalkLeeAlignImageTransaction(editor.state, String(node.attrs.id), value);
    if (transaction) { editor.view.dispatch(transaction); editor.view.dispatch(closeHistory(editor.state.tr)); }
    editor.view.focus();
  };
  const alignAll = (value: ChalkLeeImageAlign) => {
    const transaction = chalkLeeAlignAllImagesTransaction(editor.state, value);
    if (transaction) { editor.view.dispatch(transaction); editor.view.dispatch(closeHistory(editor.state.tr)); }
    editor.view.focus();
  };
  const pairWith = (id: string) => {
    const transaction = chalkLeePairImagesTransaction(editor.state, String(node.attrs.id), id);
    if (transaction) { editor.view.dispatch(transaction); editor.view.dispatch(closeHistory(editor.state.tr)); }
    editor.view.focus();
  };
  const [loaded, setLoaded] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const displayUrls = useContext(ChalkLeeImageDisplayContext);
  const picturesEditable = useContext(ChalkLeeImagePictureEditingContext);
  const source: string | null = node.attrs.src;
  const assetId: string | null = node.attrs.assetId;
  const redraw: ChalkLeeImageRedraw | null = node.attrs.redraw;
  const redrawn = useMemo(() => redraw ? chalkLeeGraphicPicture(redraw.svg) : null, [redraw?.svg]);
  const releaseMeasurement = useRef<(() => void) | undefined>();
  const attachImage = useCallback((image: HTMLImageElement | null) => {
    releaseMeasurement.current?.();
    releaseMeasurement.current = undefined;
    imageRef.current = image;
    if (!image) return;
    const measured = !redrawn && !source && assetId ? displayUrls?.measureAsset(editor, assetId, getPos) : undefined;
    releaseMeasurement.current = measured?.release;
    const url = measured?.url ?? redrawn ?? (source ? displayUrls?.get(source) ?? source : assetId ? displayUrls?.getAsset(assetId) : undefined);
    if (url) image.src = url;
    else image.removeAttribute("src");
  }, [editor, getPos, redrawn, source, assetId, displayUrls]);
  const toolsRef = useRef<HTMLDivElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const width = chalkLeeImageWidthPreset(node.attrs.widthPt);
  const alignment = inline ? "left" : layout === "wrap-left" ? "left" : layout === "wrap-right" ? "right" : node.attrs.textAlign === "right" ? "right" : node.attrs.textAlign === "left" ? "left" : "center";
  const redraws = useContext(ChalkLeeFigureRedrawsContext), imageId = String(node.attrs.id);
  const working = useSyncExternalStore(redraws?.subscribe ?? noSubscription, () => redraws?.state(imageId).running ?? null);
  const steps = useSyncExternalStore(redraws?.subscribe ?? noSubscription, () => redraws?.state(imageId).steps ?? NO_STEPS);
  const waiting = useSyncExternalStore(redraws?.subscribe ?? noSubscription, () => redraws?.state(imageId).waiting ?? false);
  const declined = useSyncExternalStore(redraws?.subscribe ?? noSubscription, () => redraws?.state(imageId).declined ?? null) === assetId;
  const drawnStatus = useMemo(() => figureStatus(steps.filter(step => step.assetId === assetId), redraw, working !== null), [steps, assetId, redraw, working]);
  useEffect(() => { if (editable && assetId) void redraws?.load(imageId); }, [editable, assetId, redraws, imageId]);
  const askImageAssistant = useChalkLeeImageAssistant();
  const recognizable = Boolean(askImageAssistant && editable && !inline && chalkLeeRecognizableImage(editor.state.doc, String(node.attrs.id)));
  const [crop, setCrop] = useState<ChalkLeeCropRect | null>(null);
  useEffect(() => { if (!editable) setCrop(null); }, [editable]);
  const applyCrop = (rect: ChalkLeeCropRect) => {
    setCrop(null);
    const whole = rect.x <= 0.001 && rect.y <= 0.001 && rect.width >= 0.999 && rect.height >= 0.999;
    if (!whole) editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_CROP_IMAGE_EVENT, { detail: { nodeId: String(node.attrs.id), rect } }));
  };
  const cropRef = useRef(crop);
  cropRef.current = crop;
  useEffect(() => {
    if (!crop) return;
    // While cropping, Enter applies and Esc cancels instead of reaching the paper.
    const keys = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === "Enter" && cropRef.current) applyCrop(cropRef.current); else setCrop(null);
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [crop !== null]);
  const changeImageLayout = (attributes: Record<string, unknown>) => {
    updateAttributes(attributes);
    editor.view.focus();
  };
  const dimensions = node.attrs;
  // Explicit dimensions retain their ratio when the paper/cell becomes narrower.
  const aspectRatio = dimensions.widthPt > 0 && dimensions.heightPt > 0 ? `${dimensions.widthPt} / ${dimensions.heightPt}` : undefined;

  const measure = (): ChalkLeeImageResizeGeometry | null => {
    const image = imageRef.current;
    const figure = image?.closest<HTMLElement>("[data-chalklee-image]");
    const container = inline ? figure?.closest<HTMLElement>("p, h1, h2, h3, h4, h5, h6") : figure?.parentElement;
    if (!image || !container) return null;
    const rect = image.getBoundingClientRect();
    const paper = image.closest<HTMLElement>(".chalklee-paper");
    const scale = chalkLeeElementScale(image);
    const containerStyle = getComputedStyle(container);
    const padding = (Number.parseFloat(containerStyle.paddingLeft) || 0) + (Number.parseFloat(containerStyle.paddingRight) || 0);
    const maxWidthPt = (container.clientWidth - padding) * .75 * (layout.startsWith("wrap-") ? .55 : 1);
    const pageHeight = Number.parseFloat(paper ? getComputedStyle(paper).getPropertyValue("--chalklee-page-content-height") : "");
    const captionHeight = (figure?.querySelector(".chalklee-image-caption")?.getBoundingClientRect().height ?? 0) / scale;
    if (rect.width <= 0 || rect.height <= 0 || maxWidthPt <= 0) return null;
    const widthPt = rect.width / scale * .75;
    // Avoid accumulating subpixel layout rounding in the saved aspect ratio.
    const ratio = node.attrs.widthPt > 0 && node.attrs.heightPt > 0
      ? node.attrs.widthPt / node.attrs.heightPt : image.naturalWidth / image.naturalHeight;
    return {
      widthPt, heightPt: Number.isFinite(ratio) && ratio > 0 ? widthPt / ratio : rect.height / scale * .75,
      scale, alignment, maxWidthPt,
      maxHeightPt: Number.isFinite(pageHeight) ? Math.max(24, (pageHeight - captionHeight - 12) * .75) : Infinity
    };
  };

  const commit = (size: ChalkLeeImageSize) => {
    if (editor.isDestroyed || !editor.isEditable) return;
    const position = getPos();
    if (typeof position !== "number" || editor.state.doc.nodeAt(position)?.attrs.id !== node.attrs.id) return;
    const transaction = chalkLeeImageSizeTransaction(editor.state, position, size);
    if (!transaction) return;
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
  };

  const startResize = (handle: ChalkLeeImageResizeHandle) => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !editor.isEditable || cleanupRef.current) return;
    const geometry = measure();
    if (!geometry) return;
    event.preventDefault();
    event.stopPropagation();
    editor.view.focus();
    const target = event.currentTarget;
    const figure = imageRef.current!.closest<HTMLElement>("[data-chalklee-image]")!;
    const pointerId = event.pointerId;
    const startX = event.clientX, startY = event.clientY;
    const controller = new AbortController();
    let next: ChalkLeeImageSize = geometry;
    let moved = false;
    let frame = 0;
    target.setPointerCapture(pointerId);
    figure.classList.add("is-resizing");
    // Preview on the picture's own layer. Its authored box keeps the following pages in place until release.
    const surface = imageRef.current!.parentElement!;
    surface.style.transformOrigin = `${alignment} top`;
    const hint = target.ownerDocument.createElement("output");
    hint.className = "chalklee-image-size-hint";
    const label = target.ownerDocument.createTextNode("");
    const cancelHint = target.ownerDocument.createElement("span");
    cancelHint.textContent = "Esc 取消";
    hint.append(label, cancelHint);
    target.parentElement!.append(hint);
    const draw = () => {
      frame = 0;
      surface.style.setProperty("--chalklee-image-preview-scale", String(next.widthPt / geometry.widthPt));
      label.data = `${(next.widthPt * 25.4 / 72).toFixed(1)} × ${(next.heightPt * 25.4 / 72).toFixed(1)} mm`;
    };
    draw();
    const cleanup = () => {
      controller.abort();
      cancelAnimationFrame(frame);
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      figure.classList.remove("is-resizing");
      surface.style.removeProperty("--chalklee-image-preview-scale");
      surface.style.removeProperty("transform-origin");
      hint.remove();
      cleanupRef.current = null;
    };
    cleanupRef.current = cleanup;
    const finish = (save: boolean) => {
      cleanup();
      if (save && moved && (Math.abs(next.widthPt - geometry.widthPt) > .05 || Math.abs(next.heightPt - geometry.heightPt) > .05)) commit(next);
    };
    const update = (e: globalThis.PointerEvent) => {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < 3 && !moved) return;
      moved = true;
      next = resizeChalkLeeImage(geometry, handle, e.clientX - startX, e.clientY - startY);
    };
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      if (!target.hasPointerCapture(pointerId)) { finish(false); return; }
      e.preventDefault();
      update(e);
      if (!frame) frame = requestAnimationFrame(draw);
    }, { signal: controller.signal, capture: true, passive: false });
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      e.preventDefault();
      update(e);
      finish(target.hasPointerCapture(pointerId));
    }, { signal: controller.signal, capture: true });
    window.addEventListener("pointercancel", e => { if (e.pointerId === pointerId) finish(false); }, { signal: controller.signal });
    target.addEventListener("lostpointercapture", () => finish(false), { signal: controller.signal });
    window.addEventListener("blur", () => finish(false), { signal: controller.signal });
    window.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
      // Finish before save/undo/print shortcuts so those actions see a stable document.
      else if (e.metaKey || e.ctrlKey) finish(true);
    }, { signal: controller.signal, capture: true });
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); editor.view.focus(); return;
    }
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const geometry = measure();
    if (!geometry) return;
    event.preventDefault(); event.stopPropagation();
    const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
    commit(constrainChalkLeeImageSize(geometry, geometry.widthPt + direction * (event.shiftKey ? 10 : 1)));
  };

  useEffect(() => () => cleanupRef.current?.(), []);
  useLayoutEffect(() => {
    if (editable) setLoaded(Boolean(imageRef.current?.complete && imageRef.current.naturalWidth));
  }, [editable, redrawn, source, assetId]);

  useLayoutEffect(() => {
    editor.view.dom.dispatchEvent(new Event("chalklee:image-layout-ready"));
  }, [editor, slot, layout]);

  // Keep the floating controls inside the visible editing area, including at high zoom.
  useLayoutEffect(() => {
    const toolbar = toolsRef.current;
    const figure = imageRef.current?.closest<HTMLElement>("[data-chalklee-image]");
    if (!editable || !toolbar || !figure) return;
    // On a library card the list is the area the card scrolls in.
    const scroller = figure.closest<HTMLElement>(".chalklee-editor-scroll, .question-library-list");
    const paper = figure.closest<HTMLElement>(".chalklee-paper");
    // The question's own whole-question bars sit at its edges in the same layer as this toolbar and are drawn over it.
    // One the toolbar lands on steps aside while the picture is selected.
    let covered: HTMLElement[] = [];
    const coverQuestionBars = () => {
      const area = toolbar.getBoundingClientRect();
      const next: HTMLElement[] = [];
      for (let question = figure.closest<HTMLElement>(".chalklee-question-object"); question;
        question = question.parentElement?.closest<HTMLElement>(".chalklee-question-object") ?? null) {
        for (const bar of question.querySelectorAll<HTMLElement>(":scope > .chalklee-question-object-head > :is(.chalklee-question-bar, .chalklee-question-add)")) {
          const rect = bar.getBoundingClientRect();
          if (rect.left < area.right && rect.right > area.left && rect.top < area.bottom && rect.bottom > area.top) next.push(bar);
        }
      }
      for (const bar of covered) if (!next.includes(bar)) delete bar.dataset.underImageTools;
      for (const bar of next) bar.dataset.underImageTools = "true";
      covered = next;
    };
    // Text lines the toolbar could land on, relative to the picture: scrolling moves both together.
    let nearby: { below: boolean; lines: Array<[number, number]> } | null = null;
    const clearOfLines = (figureTop: number, scale: number, scrolled: boolean, bounds: DOMRect | undefined) => {
      toolbar.style.setProperty("--chalklee-image-tools-nudge", "0px");
      const rect = toolbar.getBoundingClientRect();
      const below = toolbar.dataset.below === "true";
      if (!scrolled || nearby?.below !== below) {
        const area = { left: rect.left, right: rect.right, top: rect.top - IMAGE_TOOLS_LINE_REACH, bottom: rect.bottom + IMAGE_TOOLS_LINE_REACH };
        nearby = { below, lines: chalkLeeTextLinesWithin(editor.view.dom, area).map(([top, bottom]) => [top - figureTop, bottom - figureTop]) };
      }
      const lines = nearby.lines.map(([top, bottom]): [number, number] => [top + figureTop, bottom + figureTop]);
      // It only moves away from the picture, whose corner handles stand just outside it, and stays in view.
      const shift = below
        ? chalkLeeClearOfLinesShift(rect.top, rect.bottom, lines, 0, Math.max(0, Math.min(IMAGE_TOOLS_LINE_REACH, (bounds?.bottom ?? window.innerHeight) - rect.bottom)))
        : chalkLeeClearOfLinesShift(rect.top, rect.bottom, lines, Math.min(0, Math.max(-IMAGE_TOOLS_LINE_REACH, (bounds?.top ?? 0) - rect.top)), 0);
      toolbar.style.setProperty("--chalklee-image-tools-nudge", `${shift / scale}px`);
    };
    const refresh = (scrolled = false) => {
      if (figure.classList.contains("is-resizing")) return;
      const figureRect = figure.getBoundingClientRect();
      const scale = chalkLeeElementScale(figure);
      figure.style.setProperty("--chalklee-image-ui-scale", String(scale));
      const bounds = scroller?.getBoundingClientRect();
      const left = Math.max(8, (bounds?.left ?? 0) + 8);
      const right = Math.min(window.innerWidth - 8, (bounds?.right ?? window.innerWidth) - 8);
      // The toolbar undoes the paper's scale, so its own pixels are the screen's.
      fitChalkLeeImageTools(toolbar, right - left);
      const toolbarWidth = toolbar.getBoundingClientRect().width;
      const ideal = figureRect.left + figureRect.width / 2 - toolbarWidth / 2;
      const clamped = Math.max(left, Math.min(right - toolbarWidth, ideal));
      toolbar.style.setProperty("--chalklee-image-tools-shift", `${(clamped - ideal) / scale}px`);
      // Inside an option the bar goes below, so the option row being edited stays readable.
      const roomAbove = figureRect.top - toolbar.getBoundingClientRect().height - 10 >= (bounds?.top ?? 0);
      const roomBelow = figureRect.bottom + toolbar.getBoundingClientRect().height + 10 <= (bounds?.bottom ?? window.innerHeight);
      toolbar.dataset.below = String(!roomAbove || (Boolean(figure.closest("[data-chalklee-option]")) && roomBelow));
      clearOfLines(figureRect.top, scale, scrolled, bounds);
      coverQuestionBars();
    };
    const relayout = () => refresh();
    const scrolled = () => refresh(true);
    relayout();
    const observer = new ResizeObserver(relayout);
    observer.observe(figure);
    observer.observe(toolbar);
    if (scroller) observer.observe(scroller);
    window.addEventListener("resize", relayout);
    paper?.addEventListener("chalklee:viewport-change", relayout);
    scroller?.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      observer.disconnect(); window.removeEventListener("resize", relayout); paper?.removeEventListener("chalklee:viewport-change", relayout); scroller?.removeEventListener("scroll", scrolled);
      for (const bar of covered) delete bar.dataset.underImageTools;
    };
  }, [editable, crop !== null, node.attrs.textAlign, node.attrs.insetPt, node.attrs.offsetYPt, slot, layout]);

  const content = <>
      <span className="chalklee-image-surface" style={{ marginLeft: alignment === "left" ? undefined : "auto", marginRight: alignment === "right" ? undefined : "auto" }}>
        <img ref={attachImage} draggable={false} onDragStart={event => event.preventDefault()} onPointerDown={drag.onPointerDown} alt={node.attrs.alt ?? ""}
          onClick={event => {
            if (!editor.isEditable || drag.suppressClick.current) return;
            const position = getPos();
            if (typeof position !== "number") return;
            event.stopPropagation();
            editor.commands.setNodeSelection(position);
            editor.view.focus();
          }}
          onLoad={event => {
            if (editable) setLoaded(true);
            // Its own size is known now. The pages may have been measured with it already.
            event.currentTarget.dispatchEvent(new Event("chalklee:image-load", { bubbles: true }));
          }} onError={() => { if (editable) setLoaded(false); }}
          style={{ maxWidth: "100%", width: dimensions.widthPt == null ? "auto" : `${dimensions.widthPt}pt`,
            height: aspectRatio || dimensions.heightPt == null ? "auto" : `${dimensions.heightPt}pt`, aspectRatio }} />
        {working ? <span className="chalklee-image-working" data-phase="running" contentEditable={false} role="status">
          <LoaderCircle size={13} className="figure-redraw-spinner" />
          <span className="figure-redraw-status-text">{working === "redraw" ? "正在重画" : "正在修改"}</span>
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={event => { event.stopPropagation(); redraws?.stop(imageId); }}>停止</button>
        </span> : waiting ? <span className="chalklee-image-working" data-phase="waiting" contentEditable={false} role="status">等待重画</span>
          : drawnStatus === "review" && picturesEditable ? <span className="chalklee-image-working" data-phase="review" contentEditable={false}>
            <button type="button" title="对照原图，决定是否采用" onMouseDown={event => event.preventDefault()} onClick={event => { event.stopPropagation(); redraws?.open(imageId); }}>核对重画图</button>
          </span> : null}
        {editable && loaded && crop ? <ChalkLeeImageCropFrame image={imageRef.current} rect={crop} onChange={setCrop} /> : null}
        {editable && loaded && !crop ? <span className="chalklee-image-resize-controls" contentEditable={false}>
          {(Object.keys(handles) as ChalkLeeImageResizeHandle[]).map(handle => <button key={handle} type="button"
            className={`chalklee-image-resize-handle ${handle}`} aria-label={`${handles[handle]}缩放图片`}
            title="拖动等比缩放；方向键微调，Shift 加速；Esc 取消" onPointerDown={startResize(handle)} onKeyDown={resizeWithKeyboard}
            onClick={event => { event.preventDefault(); event.stopPropagation(); }} />)}
        </span> : null}
      </span>
      <ChalkLeeCaption as="span" caption={node.attrs.caption} editable={editable} onChange={caption => updateAttributes({ caption })} onDone={() => editor.view.focus()} />
      {editable && crop ? <span ref={toolsRef} className="chalklee-image-tools" role="toolbar" aria-label="裁剪图片" contentEditable={false}>
        <Crop size={14} strokeWidth={1.9} />
        <span className="chalklee-image-crop-hint">拖动边框选择保留的部分</span>
        <button type="button" title="自动去掉四周的空白" onClick={() => { const trimmed = imageRef.current ? chalkLeeTrimWhiteMargins(imageRef.current) : null; if (trimmed) setCrop(trimmed); }}>去白边</button>
        <button type="button" title="恢复整张图" onClick={() => setCrop(CHALKLEE_FULL_CROP)}>还原</button>
        <button type="button" title="取消（Esc）" onClick={() => setCrop(null)}>取消</button>
        <button type="button" className="primary" title="完成（Enter），可撤销" onClick={() => applyCrop(crop)}>完成</button>
      </span> : null}
      {editable && !crop ? <span ref={toolsRef} className="chalklee-image-tools" role="toolbar" aria-label="图片设置" contentEditable={false}>
        <AppSelect className="chalklee-image-layout" label="图片排版" title="图片排版" value={currentLayout}
          triggerIcon={<><LayoutTemplate size={14} strokeWidth={1.9} aria-hidden="true" /><span>排版</span><ChevronDown size={12} aria-hidden="true" /></>}
          options={imageLayouts} renderOptionIcon={imageLayoutPreview} menuWidth={148} onChange={applyLayout} />
        <AppSelect label="图片尺寸" value={width} onChange={value => {
          const widths = { auto: null, small: 180, medium: 300, large: 430 };
          const preset = value as keyof typeof widths | "custom";
          if (preset !== "custom") changeImageLayout({ widthPt: widths[preset], heightPt: null });
        }} options={[
          { value: "auto", label: "原始尺寸" }, { value: "small", label: "小图" }, { value: "medium", label: "中图" }, { value: "large", label: "大图" },
          ...(width === "custom" ? [{ value: "custom", label: `自定义 ${(Number(node.attrs.widthPt) * 25.4 / 72).toFixed(1)} mm`, disabled: true }] : [])
        ]} />
        {placement ? <span className="chalklee-image-tools-group">
          {(layout.startsWith("wrap-") && !inline ? ["left", "right"] as const : ["left", "center", "right"] as const).map(value => {
            const Icon = alignIcons[value];
            const title = layout.startsWith("wrap-") && !inline ? value === "left" ? "图在左侧" : "图在右侧" : alignTitles[value];
            const active = !node.attrs.insetPt && placement === value;
            return <button key={value} type="button" className={active ? "icon active" : "icon"} title={title} aria-label={title} aria-pressed={active} onClick={() => align(value)}><Icon size={14} strokeWidth={1.9} /></button>;
          })}
        </span> : null}
        {node.attrs.imagePairId ? <button type="button" onClick={() => applyLayout("block")}>取消并排</button> : <>
          {previous ? <button type="button" onClick={() => pairWith(String(previous.node.attrs.id))}>与上一题图并排</button> : null}
          {next ? <button type="button" onClick={() => pairWith(String(next.node.attrs.id))}>与下一题图并排</button> : null}
        </>}
        {loaded && picturesEditable && !redraw ? <button type="button" title="裁剪图片，去掉多余的部分" onClick={() => setCrop(CHALKLEE_FULL_CROP)}><Crop size={14} strokeWidth={1.9} />裁剪</button> : null}
        {picturesEditable ? <button type="button" title="换一张图片，大小和排版不变；也可选中图片后直接粘贴" onClick={() => editor.view.dom.dispatchEvent(new CustomEvent(CHALKLEE_REPLACE_IMAGE_EVENT, { detail: { nodeId: String(node.attrs.id) } }))}>替换</button> : null}
        {loaded && assetId && picturesEditable ? redraws && redraw
          ? <button type="button" title="对照原图，说出要改的地方" onClick={() => redraws.open(imageId)}><Sparkles size={14} strokeWidth={1.9} />对照修改</button>
          : redraws && drawnStatus === "review" ? <button type="button" title="对照原图，决定是否采用" onClick={() => redraws.open(imageId)}><Sparkles size={14} strokeWidth={1.9} />核对重画图</button>
          : redraws && drawnStatus === "original" ? <button type="button" title="显示之前重画的图，不用重新画" onClick={() => void redraws.bringBack(imageId)}><Sparkles size={14} strokeWidth={1.9} />换回重画图</button>
          : redraws && !redraw ? <button type="button" disabled={working !== null || waiting} title={declined ? "这张图不容易画准，仍然照原图重画" : "用 ChalkLee AI 照原图重画成清晰的线条图，画好后对照原图决定是否采用"} onClick={() => {
            // The button is disabled while it draws; the paper keeps the focus, so the picture's tools stay, with "仍然重画" if the model would not draw it.
            editor.view.focus();
            void redraws.redraw(imageId);
          }}><Sparkles size={14} strokeWidth={1.9} />{declined ? "仍然重画" : "AI 重画"}</button> : null : null}
        {loaded && redraws?.batches && assetId && picturesEditable ? <button type="button" title="选择文档里要重画的图，画好后逐张核对" onClick={() => redraws.openList()}>全部重画</button> : null}
        {picturesEditable ? <button type="button" title="把整篇文档的图片都设为居左，可撤销" onClick={() => alignAll("left")}>全部居左</button> : null}
        {recognizable ? <button type="button" title="用 ChalkLee AI 把图中的题目转成可编辑的文字" onClick={() => askImageAssistant?.(String(node.attrs.id))}><Sparkles size={14} strokeWidth={1.9} />识别题目</button> : null}
        <i className="chalklee-image-tools-divider" aria-hidden="true" />
        <button type="button" className="icon danger" title="删除图片（可撤销）" aria-label="删除图片"
          onMouseEnter={() => setDeletePreview(true)} onMouseLeave={() => setDeletePreview(false)}
          onFocus={() => setDeletePreview(true)} onBlur={() => setDeletePreview(false)}
          onClick={() => { setDeletePreview(false); deleteNode(); }}><Trash2 size={14} strokeWidth={1.9} /></button>
      </span> : null}
  </>;
  const style = imageBoxStyle(node.attrs, layout, alignment);
  const className = `chalklee-image-node${editable ? " selected" : ""}${deletePreview ? " is-delete-preview" : ""}`;
  if (slot) return <>
    {/* Keep the same editability when portaling a figure. Changing it can force Chromium to lay out the paper once per image. */}
    <NodeViewWrapper as="figure" data-image-source={node.attrs.id} contentEditable={false} style={{ display: "none" }} />
    {createPortal(<figure className={className} data-chalklee-image="" data-node-id={node.attrs.id} data-asset-id={node.attrs.assetId} data-image-redrawn={redraw ? "" : undefined}
      data-image-layout="block" contentEditable={false} style={style}>{content}</figure>, slot)}
  </>;
  return <NodeViewWrapper as={inline ? "span" : "figure"} className={className}
    data-chalklee-image="" data-node-id={node.attrs.id} data-asset-id={node.attrs.assetId} data-image-redrawn={redraw ? "" : undefined} data-image-layout={layout} data-image-offset={!inline && node.attrs.offsetYPt ? "" : undefined} contentEditable={false}
    style={style}>{content}</NodeViewWrapper>;
}

/** How far, in screen pixels, the toolbar may move away from the picture to keep clear of cutting through text lines. */
const IMAGE_TOOLS_LINE_REACH = 32;

/** Keeps the toolbar within `room`; when it needs more than one row, its controls are shared out evenly over the rows,
 *  so the last one is never left alone below the rest. */
function fitChalkLeeImageTools(toolbar: HTMLElement, room: number) {
  toolbar.style.maxWidth = `${room}px`;
  toolbar.style.width = "";
  const style = getComputedStyle(toolbar);
  const edges = toolbar.offsetWidth - toolbar.clientWidth + (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const widths = Array.from(toolbar.children, child => {
    const item = getComputedStyle(child);
    return child.getBoundingClientRect().width + (parseFloat(item.marginLeft) || 0) + (parseFloat(item.marginRight) || 0);
  });
  const row = chalkLeeBalancedRowWidth(widths, parseFloat(style.columnGap) || 0, room - edges);
  if (row !== null) toolbar.style.width = `${row + edges}px`;
}

/** The narrowest row that holds the items in as few rows as `room` does, or null when they all fit on one row. */
function chalkLeeBalancedRowWidth(widths: number[], gap: number, room: number): number | null {
  const rowsWithin = (limit: number) => {
    let rows = 1;
    let line = -gap;
    for (const width of widths) {
      if (line > 0 && line + gap + width > limit) { rows += 1; line = width; } else line += gap + width;
    }
    return rows;
  };
  const rows = rowsWithin(room);
  if (rows === 1 || !widths.length) return null;
  let low = Math.max(...widths);
  let high = room;
  while (high - low > .5) {
    const middle = (low + high) / 2;
    if (rowsWithin(middle) <= rows) high = middle; else low = middle;
  }
  // A pixel to spare, so rounding never pushes a control onto another row.
  return Math.ceil(high) + 1;
}
