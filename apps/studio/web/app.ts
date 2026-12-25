import { initializeShell } from "./shell.js";
import { NarrationPlayback } from "./audio.js";
import {
  LAYER_TAG,
  SceneLayer,
  type SceneCue,
  type SceneObject,
} from "./scenes.js";
import { ItemEditor } from "./item-editor.js";
import { effectiveElementEdit, elementKey, layerName, type ElementEdit } from "../element-edit-core.js";
import { hasPoses, poseAt } from "../motion-edit.js";
import { MotionEditor } from "./motion-editor.js";
import {
  ElementEditor,
  sceneEntry,
  type Editable,
} from "./element-editor.js";
import { ElementOverrides } from "./element-overrides.js";
import { MotionAudio } from "./motion-audio.js";
import { snapshotElement, type Snapshot } from "./snapshot.js";
import { projectUrl } from "./transport.js";
import { AgentFeedback } from "./feedback.js";
import { audioIsCurrent, clipDuration, narrationStart, outputToSource, totalDuration, sourceToOutput, clipStart, sampleAnimation, sceneAt, cameraPose } from "../timeline-math.js";
import type { ReplayBundle, Target } from "../model.js";
import type { Replayer, eventWithTime } from "rrweb";
import { TranscriptEditor, type ScriptPatch } from "./transcript.js";
import { AgentWorkbench, toast, type WorkspaceData } from "./workbench.js";
import { AgentChat, standaloneAgents } from "./agent-chat.js";
import { parseReference } from "../links.js";
import { Timeline, clockMs } from "./timeline.js";
import { resizablePanel } from "./panel-resize.js";
import type { HistoryItem } from "./agent.js";
import type { AgentActivity } from "../contract.js";
import type { SpeechKeysStatus } from "../speech-keys.js";
import { describeSpeechKey, openSpeechKeys, speechKeysStatus } from "./speech-keys.js";

declare global {
  interface Window {
    rrweb: { Replayer: typeof Replayer };
    __replayLab?: {
      seek: (ms: number) => void;
      select: (ref: string, ms?: number) => void;
      state: () => unknown;
      scenesReady: () => Promise<void>;
      scenesSettled: () => Promise<void>;
      sceneCues: () => SceneCue[];
      sceneObjects: () => SceneObject[];
      snapshot: (target: Target) => Snapshot | undefined;
    };
  }
}
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
/** Write text only when it changed: idle frames and polls must not touch the
 * DOM (a rewrite drops text selections and restarts screen-reader output). */
function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
function setHidden(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}
let bundle: ReplayBundle,
  events: eventWithTime[],
  replayer: Replayer | undefined;
let position = 0,
  playing = false,
  lastTick = 0;
let interactionMode: "select" | "comment" = "select";
const sceneLayer = new SceneLayer($("#scene-layer"), () => ({
  elements: elementEditor?.edits() ?? bundle?.edits.elements ?? [],
  moves: (bundle?.edits.animations ?? []).flatMap((effect) => {
    const now = effect.target.scene && sampleAnimation(effect, position);
    return now ? [{ target: effect.target, ...now }] : [];
  }),
}));
const motionAudio = new MotionAudio();
const elementOverrides = new ElementOverrides();
let elementEditor: ElementEditor | undefined;
let itemEditor: ItemEditor | undefined;
let motionEditor: MotionEditor | undefined;
/** Lengths of sound files, read from their headers once. */
const soundLengths = new Map<string, number | undefined>();
function soundLength(src: string): number | undefined {
  const key = `${src}?v=${bundle.assetStamps?.[src] ?? ""}`;
  if (soundLengths.has(key)) return soundLengths.get(key);
  soundLengths.set(key, undefined);
  if (renderMode) return undefined;
  const audio = new Audio();
  audio.preload = "metadata";
  audio.onloadedmetadata = () => {
    if (!Number.isFinite(audio.duration)) return;
    soundLengths.set(key, audio.duration * 1000);
    clearTimeout(soundsKnown);
    soundsKnown = setTimeout(() => timeline?.render(workbench.agentMarks()), 100);
  };
  audio.src = projectUrl(`/files/${key}`);
}
let soundsKnown: ReturnType<typeof setTimeout> | undefined;
initializeShell();
if (
  "demohunterDesktop" in window ||
  "__TAURI__" in window ||
  "__TAURI_INTERNALS__" in window
)
  document.body.classList.add("desktop");
// In the library the logo and "Demos" go back to the repo's demo list.
{
  const back = $<HTMLAnchorElement>(".library-back");
  const inLibrary = back.getAttribute("href") === "/";
  if (!inLibrary) {
    back.hidden = false;
    back.removeAttribute("href");
    back.removeAttribute("title");
    back.setAttribute("aria-label", "DemoHunter Studio");
  }
  for (const node of document.querySelectorAll<HTMLElement>(
    "[data-library-only]",
  ))
    node.hidden = !inLibrary;
  if (inLibrary) $<HTMLAnchorElement>(".crumb-link").href = "/";
}
let statusHistory: HistoryItem[] = [];
let selection:
  | {
      nodeId: number;
      documentId: number;
      tag: string;
      selector: string;
      text: string;
      attributes: Record<string, string>;
      elementRef?: string;
    }
  | undefined;
let lastSource = -1,
  baseScale = 1,
  cameraScale = 1,
  cameraX = 0,
  cameraY = 0,
  reloading = false;
let reloadRun: Promise<void> | undefined,
  reloadFollowUp: Promise<void> | undefined;
let manualError = "",
  fileError = "",
  jobError = "",
  dismissedError = "";
const narrationPlayback = new NarrationPlayback(report);
let audioNeedsSeek = true;
let workspaceData: WorkspaceData, workbench: AgentWorkbench;
let timeline: Timeline | undefined;
let agentChat: AgentChat | undefined;
/** What the current replayer was built from; see runReload. */
let builtReplay = "";
let hoverRef: string | undefined,
  firstSnapshotMs = 0,
  lastCommand = "";
/** Captured elements by ref and by document+node, for per-frame lookups. */
type ElementRecord = WorkspaceData["index"]["elements"][number];
let recordsByRef = new Map<string, ElementRecord>(),
  recordsByNode = new Map<string, ElementRecord>();
/** Timestamps of the recording's full snapshots (one per document). */
let snapshotTimes: number[] = [];
const recordOf = (ref: string | undefined) =>
  ref === undefined ? undefined : recordsByRef.get(ref);
const recordAt = (nodeId: number | null | undefined, documentId: number) =>
  nodeId == null ? undefined : recordsByNode.get(`${documentId}:${nodeId}`);
const feedback = new AgentFeedback((ref) => boxOf({ ref }), selectRef);
$("#export-open").onclick = () => {
  renderExportReadiness(true);
  $<HTMLDialogElement>("#export-dialog").showModal();
};
$("#export-close").onclick = () =>
  $<HTMLDialogElement>("#export-dialog").close();
$("#export-cancel").onclick = () =>
  $<HTMLDialogElement>("#export-dialog").close();
$("#export-start").onclick = () =>
  void transcript
    .flushAll()
    .then(() => elementEditor?.flushAll())
    .then(() => api("/api/export", { revision: bundle.revision }))
    .then(() => {
      setText($("#export-status"), "Preparing saved replay…");
      $("#export-progress").hidden = false;
    })
    .catch((error) => {
      // Idle polls leave this alone until the export itself changes state.
      setText(
        $("#export-status"),
        error instanceof Error ? error.message : String(error),
      );
    });
for (const [id, file] of [
  ["export-video", "video.mp4"],
  ["export-captions", "captions.vtt"],
  ["export-manifest", "manifest.json"],
])
  $<HTMLAnchorElement>(`#${id}`).href = projectUrl(
    `/api/export/download/${file}`,
  );
/** In the desktop app exports open in place instead of downloading. */
const desktopFiles = (
  window as {
    demohunterDesktop?: {
      openFile(file: string): Promise<unknown>;
      showFile(file: string): Promise<unknown>;
    };
  }
).demohunterDesktop;
let exportDirectory: string | undefined;
if (desktopFiles?.openFile) {
  $("#export-video").textContent = "Open video";
  for (const [id, file] of [
    ["export-video", "video.mp4"],
    ["export-captions", "captions.vtt"],
    ["export-manifest", "manifest.json"],
  ] as const)
    $(`#${id}`).onclick = (event) => {
      if (!exportDirectory) return;
      event.preventDefault();
      void desktopFiles.openFile(`${exportDirectory}/${file}`);
    };
  const reveal = document.createElement("a");
  reveal.className = "quiet small-text";
  reveal.href = "#";
  reveal.textContent = "Show in Finder";
  reveal.onclick = (event) => {
    event.preventDefault();
    if (exportDirectory)
      void desktopFiles.showFile(`${exportDirectory}/video.mp4`);
  };
  $("#export-downloads").append(reveal);
}
type DesktopTrust = { trust?: () => unknown };
const desktopTrust = () =>
  (window as { demohunterDesktop?: DesktopTrust }).demohunterDesktop;
/** Untrusted folders load scene pages without scripts; say so, quietly. */
function renderTrustNotice(): void {
  setHidden($("#scene-trust"), workspaceData?.trusted !== false);
  setHidden($("#trust-folder"), typeof desktopTrust()?.trust !== "function");
}
$("#trust-folder").onclick = () => {
  const desktop = desktopTrust();
  if (typeof desktop?.trust !== "function") return;
  void Promise.resolve(desktop.trust())
    .then(async () => {
      workspaceData.trusted = (
        await api<WorkspaceData>("/api/workspace")
      ).trusted;
      renderTrustNotice();
      await reload();
    })
    .catch(report);
};
const renderMode = new URLSearchParams(location.search).get("render") === "1";
// Leaving a demo marks it as looked at, so agent changes made while it was
// open don't show up as "Updated" in the library.
const libraryDemo = /^\/projects\/([a-f0-9]{16})\//.exec(
  location.pathname,
)?.[1];
if (libraryDemo && !renderMode)
  addEventListener("pagehide", () =>
    navigator.sendBeacon("/api/seen", JSON.stringify({ id: libraryDemo })),
  );
let saveQueue = Promise.resolve();
function queued<T>(work: () => Promise<T>): Promise<T> {
  const result = saveQueue.catch(() => {}).then(work);
  saveQueue = result.then(
    () => {},
    () => {},
  );
  return result;
}
const transcript = new TranscriptEditor($("#narration-list"), {
  save: (id, patch, base, force) =>
    queued(async () => {
      const latest = await api<ReplayBundle>("/api/project");
      const current = latest.narration.segments.find((s) => s.id === id);
      if (!current)
        throw new Error(
          "This segment was removed elsewhere. Copy your text before discarding it.",
        );
      for (const key of Object.keys(patch) as (keyof ScriptPatch)[])
        if (!force && current[key] !== base[key] && current[key] !== patch[key])
          throw new Error(
            "This segment changed in the file or another editor. Your draft is preserved; choose which version to keep.",
          );
      Object.assign(current, patch);
      await api("/api/save", {
        file: "narration.json",
        value: latest.narration,
        revision: latest.revision,
      });
      await reload();
      return current;
    }),
  regenerate: async (ids) => {
    setPlaying(false);
    await api("/api/narrate", { segmentIds: ids });
    toast("Narration generation started");
  },
  remove: (id) =>
    queued(async () => {
      const latest = await api<ReplayBundle>("/api/project");
      latest.narration.segments = latest.narration.segments.filter(
        (s) => s.id !== id,
      );
      await api("/api/save", {
        file: "narration.json",
        value: latest.narration,
        revision: latest.revision,
      });
      await reload();
    }),
  dirty: () => updateSaveIndicator(),
  error: report,
});

function updateSaveIndicator(): void {
  const count = transcript.dirtyCount + (elementEditor?.dirtyCount ?? 0);
  setText(
    $("#save-indicator"),
    count ? `${count} unsaved change${count === 1 ? "" : "s"}` : "",
  );
  setHidden($("#save-indicator"), !count);
}

function replaySource(): number {
  return Math.max(firstSnapshotMs + 1, outputToSource(bundle.edits, position));
}

/** Background writes that say nothing about whether the user's last action
 * worked, so they never clear a shown error. */
const quietWrites = new Set(["/api/preview-state", "/api/selection"]);
async function api<T>(url: string, data?: unknown): Promise<T> {
  const body = data === undefined ? undefined : JSON.stringify(data);
  const response = await fetch(
    projectUrl(url),
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          // Small saves started while the page closes still reach the server.
          // Chromium caps keepalive bodies (bytes, shared across requests).
          keepalive: new TextEncoder().encode(body).length < 30_000,
        },
  );
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error ?? `Request failed: ${response.status}`);
  // A later successful action means the old message no longer applies.
  if (body !== undefined && manualError && !quietWrites.has(url)) {
    manualError = "";
    showErrors();
  }
  return result;
}
function showErrors(): void {
  const text = [manualError, fileError, jobError].filter(Boolean).join("\n");
  if (!text) dismissedError = "";
  const shown = text === dismissedError ? "" : text;
  setText($("#error-text"), shown);
  setHidden($("#error"), !shown);
}
function report(error: unknown): void {
  manualError = error instanceof Error ? error.message : String(error);
  dismissedError = "";
  showErrors();
}
$("#error-dismiss").onclick = () => {
  dismissedError = [manualError, fileError, jobError]
    .filter(Boolean)
    .join("\n");
  showErrors();
};
function pauseAudio(): void {
  narrationPlayback.pause();
  motionAudio.pause();
}
/** `seekNext`: a seek follows at once, so pausing does not seek the
 * replay to the old position (and run update()) first. */
function setPlaying(value: boolean, options: { seekNext?: boolean } = {}): void {
  if (!bundle) return;
  if (value && position >= totalDuration(bundle.edits) - 1) position = 0;
  playing = value;
  audioNeedsSeek = true;
  $("#select-layer").hidden = playing;
  lastTick = performance.now();
  wake();
  $("#play")
    .querySelector("use")!
    .setAttribute("href", playing ? "#i-pause" : "#i-play");
  $("#play").setAttribute("aria-label", playing ? "Pause" : "Play");
  lastSource = -1;
  if (!playing) {
    if (!options.seekNext) replayer?.pause(replaySource());
    pauseAudio();
  }
  if (!options.seekNext) update();
}
/** Pause and go to `ms`: one replay seek, one update. */
function pauseAndSeek(ms: number): void {
  setPlaying(false, { seekNext: true });
  seek(ms);
}
/** Timeline scrubs: pointer moves come faster than frames, and a backward
 * seek can rebuild the whole recording, so seek once per animation frame,
 * to the latest position. */
let scrubTarget: number | undefined;
function scrub(ms: number): void {
  const scheduled = scrubTarget !== undefined;
  scrubTarget = ms;
  if (scheduled) return;
  requestAnimationFrame(() => {
    const target = scrubTarget;
    scrubTarget = undefined;
    if (target !== undefined) pauseAndSeek(target);
  });
}
function seek(ms: number): void {
  position = Math.max(0, Math.min(totalDuration(bundle.edits), ms));
  lastTick = performance.now();
  lastSource = -1;
  audioNeedsSeek = true;
  replayer?.pause(replaySource());
  update();
}

function findTargets(target: Target): Element[] {
  if (target.scene) {
    try {
      return sceneLayer
        .documents(false)
        .filter((layer) => layer.src === target.scene)
        .flatMap((layer) => [
          ...layer.document.querySelectorAll(target.selector!),
        ])
        .slice(0, 100);
    } catch {
      return [];
    }
  }
  if (target.ref) {
    const record = recordOf(target.ref);
    if (!record) return [];
    target = { nodeId: record.nodeId, documentId: record.documentId };
  }
  const doc = replayer?.iframe.contentDocument;
  if (
    !doc ||
    !replayer ||
    (target.documentId !== undefined &&
      target.documentId !== currentDocumentId())
  )
    return [];
  if (target.nodeId !== undefined) {
    const node = replayer.getMirror().getNode(target.nodeId);
    return node?.nodeType === 1 ? [node as Element] : [];
  }
  try {
    return [...doc.querySelectorAll(target.selector!)].slice(0, 100);
  } catch {
    return [];
  }
}
/** Recorded elements on screen in the current frame — in view, with a size,
 * not hidden — in page order, for the agent's context (Studio checks them
 * against the index and describes them itself). */
function visibleRefs(limit = 400): string[] {
  const doc = replayer?.iframe.contentDocument;
  const view = doc?.defaultView;
  if (!doc || !view || !replayer || sceneAt(bundle.edits, position)) return [];
  const mirror = replayer.getMirror();
  const documentId = currentDocumentId();
  const refs: string[] = [];
  const seen = new Set<Element>();
  const shown = (node: Element) => {
    const rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || rect.bottom <= 0 || rect.right <= 0 || rect.top >= view.innerHeight || rect.left >= view.innerWidth)
      return false;
    const style = view.getComputedStyle(node);
    return style.visibility !== "hidden" && Number(style.opacity) !== 0;
  };
  const walk = (root: Element) => {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.currentNode as Element | null; node && refs.length < limit; node = walker.nextNode() as Element | null) {
      if (seen.has(node)) continue;
      seen.add(node);
      if (!shown(node)) continue;
      const record = recordAt(mirror.getId(node), documentId);
      if (record) refs.push(record.ref);
    }
  };
  // An open dialog is what the person is looking at: its contents first.
  for (const dialog of doc.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]'))
    if (shown(dialog)) walk(dialog);
  walk(doc.body ?? doc.documentElement);
  return refs;
}
function currentDocumentId(): number {
  if (!events || !bundle) return 1;
  const timestamp =
    events[0]!.timestamp + outputToSource(bundle.edits, position);
  // How many full snapshots started by now (binary search over sorted times).
  let low = 0,
    high = snapshotTimes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (snapshotTimes[mid]! <= timestamp) low = mid + 1;
    else high = mid;
  }
  return Math.max(1, low);
}
function selectionTarget(): Target {
  return selection!.elementRef
    ? { ref: selection!.elementRef }
    : { nodeId: selection!.nodeId, documentId: selection!.documentId };
}
function boxOf(target: Target): DOMRect | undefined {
  return findTargets(target)[0]?.getBoundingClientRect();
}
function applyOverrides(): void {
  if (!bundle || !replayer) return;
  const doc = replayer.iframe.contentDocument;
  if (!doc?.head) return;
  let style = doc.getElementById("__dhReplayOverrides");
  if (!style) {
    style = doc.createElement("style");
    style.id = "__dhReplayOverrides";
    doc.head.append(style);
  }
  if (style.textContent !== bundle.css) style.textContent = bundle.css;
  elementOverrides.restore();
  const edits = elementEditor?.edits() ?? bundle.edits.elements;
  elementOverrides.apply([...edits, ...posedElements(edits)], findTargets);
}
/** Poses made by hand on page elements, as their place at this moment. (The
 * stage gives its layers theirs: web/scenes.ts.) */
function posedElements(edits: ElementEdit[]): ElementEdit[] {
  return withPoses(edits).flatMap(({ edit, at }) => {
    const { transform, style, motion } = edit,
      pose = poseAt(motion, at),
      keys = motion!.keys!,
      node = findTargets(edit.target)[0];
    // The page's own turn stays under a pose, as a hand's does.
    const turned = () =>
      inDegrees(style?.rotate ?? node?.ownerDocument.defaultView!.getComputedStyle(node).rotate);
    const placed = !!(keys.x || keys.y || keys.scaleX || keys.scaleY || transform),
      // Moved along the page, not along the page's own turn of the element.
      angle = turned();
    return [
      {
        id: "pose",
        target: edit.target,
        ...(placed && { transform: {
          x: (transform?.x ?? 0) + pose.x,
          y: (transform?.y ?? 0) + pose.y,
          scaleX: (transform?.scaleX ?? 1) * pose.scaleX,
          scaleY: (transform?.scaleY ?? 1) * pose.scaleY,
        } }),
        ...((keys.rotation || angle) && { style: { rotate: `${angle + pose.rotation}deg` } }),
      },
    ];
  });
}
/** The page elements that have poses, each once: a file can have several
 * entries for one element, which count together. */
function withPoses(edits: ElementEdit[]): { edit: ElementEdit; at: number }[] {
  const targets = new Map(edits.filter((e) => e.motion && layerName(e.target.selector) === undefined).map((e) => [elementKey(e.target), e.target]));
  return [...targets.values()].flatMap((target) => {
    const edit = effectiveElementEdit(edits, target)!,
      at = hasPoses(edit.motion) ? localTimeOf(target) : undefined;
    return at === undefined ? [] : [{ edit, at }];
  });
}
/** The time of a target's page: the one on screen, when it is in several. */
function localTimeOf(target: Target): number | undefined {
  const nodes = findTargets(target),
    seen = sceneLayer.documents();
  const node = nodes.find((n) => seen.some((l) => l.document === n.ownerDocument)) ?? nodes[0];
  return node && sceneLayer.localTime(node);
}
function inDegrees(angle: string | undefined): number {
  const found = /^\s*(-?[\d.]+)(deg|rad|grad|turn)\s*$/i.exec(angle ?? "");
  return found ? Number(found[1]) * { deg: 1, rad: 180 / Math.PI, grad: 0.9, turn: 360 }[found[2]!.toLowerCase() as "deg"] : 0;
}
function drawEffects(): void {
  if (!bundle) return;
  feedback.draw();
  // Read every box first, then write: a style write between two reads
  // forces another layout.
  const viewport = bundle.project.viewport;
  const camera = cameraPose(bundle.edits.camera, position, (effect) => {
    const box = effect.target ? boxOf(effect.target) : undefined;
    return {
      x: box ? box.x + box.width / 2 : (effect.x ?? viewport.width / 2),
      y: box ? box.y + box.height / 2 : (effect.y ?? viewport.height / 2),
    };
  });
  const rings: { box: DOMRect; padding: number; color: string }[] = [];
  for (const highlight of bundle.edits.highlights) {
    if (position < highlight.startMs || position >= highlight.endMs) continue;
    const box = boxOf(highlight.target);
    if (box) rings.push({ box, ...highlight });
  }
  const box = selection ? boxOf(selectionTarget()) : undefined;
  const hoverBox = hoverRef ? boxOf({ ref: hoverRef }) : undefined;
  const pins: {
    thread: ReplayBundle["comments"]["threads"][number];
    i: number;
    target: DOMRect;
  }[] = [];
  if (!renderMode)
    for (const [i, thread] of bundle.comments.threads.entries()) {
      if (
        thread.status !== "open" ||
        !(thread.elementRef || thread.target) ||
        Math.abs(position - thread.timeMs) > 3000
      )
        continue;
      if (thread.target) {
        const target = sceneBox(thread.target);
        if (target) pins.push({ thread, i, target });
        continue;
      }
      const target = boxOf({ ref: thread.elementRef });
      if (target) pins.push({ thread, i, target });
    }
  cameraScale = 1;
  cameraX = 0;
  cameraY = 0;
  if (camera) {
    // Camera motion never changes layout inside the replay.
    cameraScale = camera.scale;
    cameraX = Math.max(
      viewport.width * (1 - cameraScale),
      Math.min(0, viewport.width / 2 - camera.x * cameraScale),
    );
    cameraY = Math.max(
      viewport.height * (1 - cameraScale),
      Math.min(0, viewport.height / 2 - camera.y * cameraScale),
    );
  }
  // Skip identical style writes: they still cost a style recalculation.
  const transform = `translate(${cameraX}px,${cameraY}px) scale(${cameraScale})`;
  if (transform !== drawn.camera) {
    drawn.camera = transform;
    $("#camera").style.transform = transform;
  }
  // Marks drawn inside the scaled recording keep a constant screen size.
  $("#scene-pins").style.setProperty(
    "--unscale",
    String(1 / Math.max(0.05, baseScale)),
  );
  const unscale = String(1 / Math.max(0.05, baseScale * cameraScale));
  if (unscale !== drawn.unscale) {
    drawn.unscale = unscale;
    $("#camera").style.setProperty("--unscale", unscale);
  }
  // Highlight rings are reused in place while the frame moves.
  const effects = $("#effects");
  while (effects.children.length > rings.length)
    effects.lastElementChild!.remove();
  rings.forEach(({ box, padding, color }, i) => {
    let ring = effects.children[i] as HTMLElement | undefined;
    if (!ring) {
      ring = document.createElement("div");
      ring.className = "highlight";
      effects.append(ring);
    }
    Object.assign(ring.style, {
      left: `${box.x - padding}px`,
      top: `${box.y - padding}px`,
      width: `${box.width + padding * 2}px`,
      height: `${box.height + padding * 2}px`,
      borderColor: color,
    });
  });
  setHidden(
    $("#selection-box"),
    !selection || !box || !$("#panel-edit").hidden,
  );
  if (box) {
    Object.assign($("#selection-box").style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    setText(
      $("#selection-box .selection-label"),
      `${selection!.tag} · ${selection!.elementRef ?? `node ${selection!.nodeId}`}`,
    );
  }
  placeHover(hoverBox);
  // Keep pin nodes between preview frames so pointer/keyboard clicks can finish.
  const pinContainer = $("#comment-pins"),
    scenePins = $("#scene-pins");
  const previousPins = new Map(
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        "#comment-pins .comment-pin, #scene-pins .comment-pin",
      ),
    ].map(
      (pin) => [pin.dataset.threadId!, pin] as const,
    ),
  );
  for (const { thread, i, target } of pins) {
    let pin = previousPins.get(thread.id);
    previousPins.delete(thread.id);
    if (!pin) {
      pin = document.createElement("button");
      pin.dataset.threadId = thread.id;
      pin.onclick = () => workbench.openThread(thread.id);
      (thread.target ? scenePins : pinContainer).append(pin);
    }
    pin.className = `comment-pin${(thread.target ? sceneSelected(thread.target) : thread.elementRef === selection?.elementRef) ? " active" : ""}`;
    pin.textContent = String(i + 1);
    pin.title = thread.body;
    pin.setAttribute(
      "aria-label",
      `Note ${i + 1}: ${thread.body.slice(0, 100)}`,
    );
    // Pins sit at the element's top-right; near the top edge they hang below.
    const below =
      (thread.target
        ? target.y
        : cameraY + target.y * cameraScale) *
        baseScale <
      28;
    pin.classList.toggle("below", below);
    Object.assign(pin.style, {
      left: `${target.x + target.width + 2}px`,
      top: `${below ? target.y + target.height - 6 : target.y + 6}px`,
    });
  }
  for (const pin of previousPins.values()) pin.remove();
  // The editor and the toolbar measure what was just written.
  drawEditor();
  placeToolbar(
    (!!box || !!elementEditor?.rect()) &&
      !playing &&
      !renderMode &&
      !elementEditor?.editingText,
  );
}
function drawEditor(): void {
  const idle = !playing && !renderMode;
  elementEditor?.draw(
    !$("#panel-edit").hidden && idle,
    idle && (!$("#panel-edit").hidden || interactionMode === "comment" || !$("#panel-comments").hidden),
  );
  if (!renderMode) motionEditor?.update(playing);
}
/** A scene page's element on screen now, cut to the frame, in film pixels. */
function sceneBox(target: Target): DOMRect | undefined {
  const node = findTargets(target).find((found) =>
    sceneLayer.documents().some((l) => l.document === found.ownerDocument),
  );
  const box = node?.getBoundingClientRect(),
    { width, height } = bundle.project.viewport;
  if (!box?.width || !box.height || box.right < 0 || box.bottom < 0 || box.left > width || box.top > height)
    return undefined;
  const left = Math.max(0, box.left),
    top = Math.max(0, box.top);
  return new DOMRect(
    left,
    top,
    Math.min(width - 30 / baseScale, box.right) - left,
    Math.min(height, box.bottom) - top,
  );
}
const sceneSelected = (target: Target) =>
  !!elementEditor?.selected?.target.scene &&
  elementKey(elementEditor.selected.target) === elementKey(target);
function placeHover(box: DOMRect | undefined): void {
  setHidden($("#hover-box"), !box);
  if (box)
    Object.assign($("#hover-box").style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
}
/** The pointer moved over a paused frame: move the hover box (and the
 * editor's pointer marks), nothing else. */
function drawHover(): void {
  placeHover(hoverRef ? boxOf({ ref: hoverRef }) : undefined);
  if (elementEditor?.hover || elementEditor?.pointer || !$("#panel-edit").hidden)
    drawEditor();
  drawnKeys.hover = hoverKey();
}
/** What drawEffects last wrote, to skip identical writes. */
const drawn = { camera: "", unscale: "" };
/** The selection toolbar floats under (or above) the selected element, inside
 * the canvas, without covering the element itself. */
function placeToolbar(visible: boolean): void {
  const toolbar = $("#selection-toolbar");
  if (!visible || (playing && !renderMode)) {
    toolbar.hidden = true;
    return;
  }
  toolbar.hidden = false;
  const wrap = $("#canvas-wrap").getBoundingClientRect();
  const stage = $("#stage").getBoundingClientRect();
  const target =
    elementEditor?.rect()?.box ?? $("#selection-box").getBoundingClientRect();
  const width = toolbar.offsetWidth,
    height = toolbar.offsetHeight;
  let left = target.right - wrap.left - width;
  left = Math.max(
    stage.left - wrap.left + 4,
    Math.min(left, stage.right - wrap.left - width - 4),
  );
  let top = target.bottom - wrap.top + 8;
  if (top + height > stage.bottom - wrap.top - 4)
    top = target.top - wrap.top - height - 30;
  top = Math.max(stage.top - wrap.top + 4, top);
  toolbar.style.left = `${Math.round(left)}px`;
  toolbar.style.top = `${Math.round(top)}px`;
}
const animated = new Map<
  HTMLElement,
  {
    transform: string;
    opacity: string;
    transformPriority: string;
    opacityPriority: string;
    lastTransform: string;
    lastOpacity: string;
  }
>();
function restoreAnimations(): void {
  for (const [node, original] of animated) {
    if (!node.isConnected) {
      animated.delete(node);
      continue;
    }
    if (node.style.transform === original.lastTransform)
      node.style.setProperty(
        "transform",
        original.transform,
        original.transformPriority,
      );
    else original.transform = node.style.transform;
    if (node.style.opacity === original.lastOpacity)
      node.style.setProperty(
        "opacity",
        original.opacity,
        original.opacityPriority,
      );
    else original.opacity = node.style.opacity;
  }
  animated.clear();
}
function applyAnimations(): void {
  // Read every computed style first, then write.
  const work: {
    node: HTMLElement;
    sampled: NonNullable<ReturnType<typeof sampleAnimation>>;
    transform: string;
    opacity: number;
  }[] = [];
  for (const effect of bundle.edits.animations ?? []) {
    const sampled = sampleAnimation(effect, position);
    if (!sampled) continue;
    for (const element of findTargets(effect.target)) {
      // The stage moves its layers itself (sceneLayer).
      if (element.localName === LAYER_TAG) continue;
      const node = element as HTMLElement;
      const computed = node.ownerDocument.defaultView!.getComputedStyle(node);
      work.push({
        node,
        sampled,
        transform: computed.transform,
        opacity: Number(computed.opacity),
      });
    }
  }
  // A pose can also change how much of an element is seen.
  const edits = elementEditor?.edits() ?? bundle.edits.elements;
  for (const { edit, at } of withPoses(edits)) {
    if (!edit.motion?.keys?.opacity) continue;
    const { opacity: by } = poseAt(edit.motion, at);
    for (const element of findTargets(edit.target)) {
      const node = element as HTMLElement,
        computed = node.ownerDocument.defaultView!.getComputedStyle(node);
      work.push({
        node,
        sampled: { x: 0, y: 0, scale: 1, rotate: 0, opacity: by },
        transform: computed.transform,
        opacity: Number(computed.opacity),
      });
    }
  }
  const written = new Set<HTMLElement>();
  for (let { node, sampled, transform, opacity } of work) {
    // Two effects on one node compose: the second reads the first's write.
    if (written.has(node)) {
      const computed = node.ownerDocument.defaultView!.getComputedStyle(node);
      transform = computed.transform;
      opacity = Number(computed.opacity);
    }
    written.add(node);
    let original = animated.get(node);
    if (!original) {
      original = {
        transform: node.style.transform,
        opacity: node.style.opacity,
        transformPriority: node.style.getPropertyPriority("transform"),
        opacityPriority: node.style.getPropertyPriority("opacity"),
        lastTransform: "",
        lastOpacity: "",
      };
      animated.set(node, original);
    }
    node.style.setProperty(
      "transform",
      `${transform === "none" ? "" : transform} translate(${sampled.x}px, ${sampled.y}px) scale(${sampled.scale}) rotate(${sampled.rotate}deg)`,
      "important",
    );
    node.style.setProperty(
      "opacity",
      String(sampled.opacity * opacity),
      "important",
    );
    original.lastTransform = node.style.transform;
    original.lastOpacity = node.style.opacity;
  }
}
function syncAudio(): void {
  narrationPlayback.sync(bundle, position, playing, audioNeedsSeek);
  motionAudio.sync(
    bundle,
    position,
    playing,
    audioNeedsSeek,
    sceneLayer.cues(),
  );
  audioNeedsSeek = false;
}
/** Paused frames are redrawn only when something they show has changed. */
let frameUpdates = 0,
  frameDirty = true,
  frameDrawnAt = 0;
/** What the last frame showed, by what each part depends on. */
const drawnKeys = { full: "", effects: "", hover: "", overrides: "" };
const markDirty = () => {
  frameDirty = true;
  wake();
};
/** Re-measure at least this often even when nothing reported a change:
 * images and fonts finishing inside the recording move boxes silently. */
const HEARTBEAT_MS = 250;
/** Longest step playback takes in one frame; a stalled tab must not jump. */
const MAX_FRAME_MS = 250;
/** Frames come at most at 60 Hz; faster displays skip every other frame. */
const MIN_FRAME_MS = 1000 / 60 - 2;
/** Time, files and layout: a change needs a full update(). */
function fullKey(): string {
  const stage = $("#stage");
  return [
    position,
    bundle.revision,
    sceneLayer.generation,
    stage.clientWidth,
    stage.clientHeight,
    baseScale,
    transcript.dirtyCount + (elementEditor?.dirtyCount ?? 0),
  ].join("|");
}
/** Selection and agent marks (and the timeline's agent stripes). */
function effectsKey(): string {
  const agent = feedback.current();
  return [
    selection?.elementRef ?? selection?.nodeId ?? "",
    agent?.id ?? "",
    agent?.status ?? "",
    elementEditor?.selected?.target.ref ??
      elementEditor?.selected?.target.selector ??
      "",
  ].join("|");
}
/** The pointer: a change moves the hover box only. */
function hoverKey(): string {
  const pointer = elementEditor?.pointer;
  return `${hoverRef ?? ""}|${elementEditor?.hover?.target.selector ?? ""}|${pointer ? `${pointer.x},${pointer.y}` : ""}`;
}
/** What the DOM overrides depend on, besides replay events (which re-apply
 * them in the event-cast handler). */
function overridesKey(): string {
  return `${bundle.revision}|${sceneLayer.generation}|${elementEditor?.dirtyCount ?? 0}`;
}
/**
 * Explicit callers (seek, edits, reload) get the full update. The frame loop
 * passes `overrides: false` while playing when nothing the overrides depend
 * on changed: rrweb's event-cast handler already re-applies them after each
 * replayed event.
 */
function update(options: { overrides?: boolean } = {}): void {
  if (!bundle || !replayer) return;
  const source = replaySource();
  if (playing) {
    const next = outputToSource(
      bundle.edits,
      Math.min(totalDuration(bundle.edits), position + 20),
    );
    const holding = Math.abs(next - source) < 0.01;
    if (holding) {
      if (lastSource !== source) replayer.pause(source);
    } else {
      const rate = (next - source) / 20;
      if (
        lastSource < 0 ||
        Math.abs(replayer.getCurrentTime() - source) > 180 ||
        Math.abs(source - lastSource) > 250
      ) {
        replayer.setConfig({ speed: Math.max(0.1, rate) });
        replayer.play(source);
      } else replayer.setConfig({ speed: Math.max(0.1, rate) });
    }
  }
  lastSource = source;
  restoreAnimations();
  let refresh =
    options.overrides !== false ||
    overridesKey() !== drawnKeys.overrides ||
    sceneTargets();
  if (refresh) elementOverrides.restore();
  sceneLayer.update(position, totalDuration(bundle.edits));
  if (!refresh && overridesKey() !== drawnKeys.overrides) {
    refresh = true;
    elementOverrides.restore();
  }
  if (refresh) {
    applyOverrides();
    drawnKeys.overrides = overridesKey();
  }
  applyAnimations();
  const backdrop = sceneLayer.backdrop(bundle, position);
  const filter =
    backdrop.blur || backdrop.dim
      ? `blur(${backdrop.blur.toFixed(2)}px) brightness(${(1 - backdrop.dim).toFixed(3)})`
      : "";
  if ($("#replay").style.filter !== filter) $("#replay").style.filter = filter;
  drawEffects();
  updateSaveIndicator();
  syncAudio();
  workbench?.updateTime();
  setText($("#time"), clockMs(position));
  timeline?.update(position, feedback.current(), sceneOfActivity);
  let offset = 0;
  for (const [i, clip] of bundle.edits.clips.entries()) {
    const end = offset + clipDuration(clip);
    if (position < end || i === bundle.edits.clips.length - 1) {
      transcript.setActive(
        bundle.narration.segments.find((s) => s.clipId === clip.id)?.id,
      );
      const label = String(i + 1).padStart(2, "0");
      const title = workbench?.sceneTitle(i) ?? "";
      setText($("#scene-number"), label);
      setText($("#scene-title"), title);
      break;
    }
    offset = end;
  }
  frameUpdates++;
  frameDirty = false;
  drawnKeys.full = fullKey();
  drawnKeys.effects = effectsKey();
  drawnKeys.hover = hoverKey();
  frameDrawnAt = performance.now();
}
/** Scene pages run their own scripts and can re-render the targets of
 * scene edits at any time, so those overrides are re-applied every frame. */
function sceneTargets(): boolean {
  return (elementEditor?.edits() ?? bundle.edits.elements).some(
    (edit) => edit.target.scene,
  );
}
/** Which scene an agent call is changing, for the timeline stripes. */
function sceneOfActivity(activity: AgentActivity): string | undefined {
  if (activity.segmentId)
    return bundle.narration.segments.find((s) => s.id === activity.segmentId)
      ?.clipId;
  const record = recordOf(activity.elementRef);
  if (!record) return undefined;
  const time = sourceToOutput(bundle.edits, record.firstSeenMs + 2);
  if (time === undefined) return undefined;
  let offset = 0;
  for (const clip of bundle.edits.clips) {
    offset += clipDuration(clip);
    if (time < offset) return clip.id;
  }
  return bundle.edits.clips.at(-1)?.id;
}
function resize(): void {
  if (!bundle) return;
  const stage = $("#stage");
  const { width, height } = bundle.project.viewport;
  baseScale = Math.min(stage.clientWidth / width, stage.clientHeight / height);
  Object.assign($("#viewport").style, {
    width: `${width}px`,
    height: `${height}px`,
    transform: `translate(-50%,-50%) scale(${baseScale})`,
  });
  markDirty();
}
/**
 * Reload the project. A call that arrives while a reload is running is not
 * dropped (its caller just saved and needs the newest files): one follow-up
 * reload runs afterwards and every such caller waits for it.
 */
function reload(): Promise<void> {
  if (!reloadRun) {
    reloadRun = runReload().finally(() => {
      reloadRun = undefined;
    });
    return reloadRun;
  }
  reloadFollowUp ??= reloadRun
    .catch(() => {})
    .then(() => {
      reloadFollowUp = undefined;
      return reload();
    });
  return reloadFollowUp;
}
async function runReload(): Promise<void> {
  reloading = true;
  try {
    const next = await api<ReplayBundle>("/api/project");
    if (!workspaceData) {
      workspaceData = await api<WorkspaceData>("/api/workspace");
      recordsByRef = new Map(
        workspaceData.index.elements.map((e) => [e.ref, e]),
      );
      recordsByNode = new Map(
        workspaceData.index.elements.map((e) => [
          `${e.documentId}:${e.nodeId}`,
          e,
        ]),
      );
      renderTrustNotice();
    }
    if (!events) {
      events = await api<eventWithTime[]>("/api/events");
      firstSnapshotMs =
        (events.find((event) => event.type === 2)?.timestamp ??
          events[0]!.timestamp) - events[0]!.timestamp;
      snapshotTimes = events
        .filter((event) => event.type === 4)
        .map((event) => event.timestamp)
        .sort((a, b) => a - b);
    }
    // Only what the replayer itself is built from forces a rebuild. Element
    // edits, clips, camera, overlays and the rest are applied on every frame,
    // so saving an edit must not tear the recording down.
    const replayKey = JSON.stringify([
      next.project.viewport,
      next.css,
      workspaceData.index.captureId,
    ]);
    restoreAnimations();
    elementOverrides.restore();
    bundle = next;
    sceneLayer.load(bundle, workspaceData.trusted !== false);
    // Sounds declared inside scene pages are known once the pages load.
    void sceneLayer
      .ready()
      .then(() => timeline?.render(workbench?.agentMarks() ?? []));
    position = Math.min(position, totalDuration(bundle.edits));
    if (replayKey !== builtReplay || !replayer) {
      builtReplay = replayKey;
      pauseAudio();
      replayer?.destroy();
      $("#replay").replaceChildren();
      replayer = new window.rrweb.Replayer(structuredClone(events), {
        root: $("#replay"),
        skipInactive: false,
        showWarning: false,
        mouseTail: false,
        pauseAnimation: true,
        // A virtual DOM makes backward seeks about 2x faster, but rrweb then
        // replays focus and hover against nodes that the final diff replaces:
        // seeked frames lose focus rings and hover states that a recording
        // shows. Keep it off.
        useVirtualDom: false,
      });
      replayer.on("event-cast", () => {
        restoreAnimations();
        applyOverrides();
      });
      replayer.on("fullsnapshot-rebuilded", () => {
        applyOverrides();
        resize();
      });
      replayer.pause(replaySource());
      lastSource = -1;
    } else if (!playing) {
      // Clip edits can map the same output time to another source moment;
      // a paused canvas must show it without waiting for a seek.
      replayer.pause(replaySource());
      lastSource = -1;
    }
    lastTick = performance.now();
    setText($("#project-title"), bundle.project.title);
    document.title = `${bundle.project.title} · DemoHunter Studio (alpha)`;
    setText($("#file-revision"), bundle.revision.slice(0, 8));
    renderSaveState();
    $("#stage-loading").hidden = true;
    if (!workbench)
      workbench = new AgentWorkbench({
        data: () => workspaceData,
        bundle: () => bundle,
        time: () => position,
        selection: () => selection?.elementRef,
        select: selectRef,
        sceneSelection: () =>
          elementEditor?.selected?.target.scene
            ? elementEditor.selected
            : undefined,
        noteRange: () => motionEditor?.noteRange,
        selectScene: (target, time) => {
          pauseAndSeek(time);
          const node = findTargets(target)[0];
          selectEditable(
            (node && editableOf(node)) ?? {
              target,
              label: layerName(target.selector) ?? target.selector ?? "",
            },
          );
          drawEffects();
        },
        seek,
        hover: (ref) => {
          hoverRef = ref;
          drawEffects();
        },
        api,
        reload,
        error: report,
        showElement,
        sendToAgent: (id) =>
          void agentChat
            ?.sendNotes([id])
            .then(() => tab("agent"))
            .catch(report),
        noteAdded: (id) => {
          if (!agentChat?.settings?.autoSendNotes) return;
          void agentChat
            .sendNotes([id])
            .then(() => toast("Sent to your agent"))
            .catch(report);
        },
      });
    // In-Studio agents (library service only; not in headless renders).
    if (!agentChat && libraryDemo && !renderMode)
      agentChat = new AgentChat({
        project: () => libraryDemo,
        time: () => position,
        playing: () => playing,
        visible: () => visibleRefs(),
        selection: () =>
          selection?.elementRef
            ? {
                ref: selection.elementRef,
                label: `${selection.tag} · ${selection.text.slice(0, 40)}`.trim(),
              }
            : elementEditor?.selected?.target.scene
              ? {
                  target: elementEditor.selected.target,
                  label: elementEditor.selected.label.slice(0, 60),
                }
              : undefined,
        error: report,
        toast,
        changesSeen: () => workbench.renderAgent(),
        receipt: (actor, from, to) =>
          workbench.receipt(actor, from, to, () => agentChat?.showView("changes")),
        status: (status) => {
          const dot = $("#agent-dot");
          dot.hidden = status !== "working" && status !== "waiting";
          dot.classList.toggle("waiting", status === "waiting");
        },
      });
    else if (!agentChat && !document.body.classList.contains("no-agent-chat")) standaloneAgents();
    workbench.onReview = () => {
      timeline?.render(workbench.agentMarks());
      agentChat?.refreshReceipts();
    };
    timeline ??= new Timeline({
      bundle: () => bundle,
      seek: scrub,
      openThread: (id) => workbench.openThread(id),
      frameUrl: (ms) =>
        renderMode
          ? undefined
          : projectUrl(`/api/frame?t=${Math.round(ms)}&r=${bundle.revision}`),
      waveform: (path) => transcript.waveform(path),
      sceneTitle: (i) => workbench.sceneTitle(i),
      sceneCues: () => sceneLayer.cues(),
      soundLength,
      edit: renderMode
        ? undefined
        : {
            selected: () => itemEditor?.selected,
            select: (item) => itemEditor?.select(item),
            save: (item, patch) =>
              itemEditor!.save(item, () => patch).catch(report),
          },
    });
    elementEditor ??= new ElementEditor($("#panel-edit"), {
      bundle: () => bundle,
      resolve: (target) => findTargets(target)[0],
      frame: (node) =>
        node.ownerDocument === replayer?.iframe.contentDocument
          ? replayer.iframe
          : sceneLayer
              .documents(false)
              .find((layer) => layer.document === node.ownerDocument)?.iframe,
      entries: editableEntries,
      context: () =>
        sceneLayer
          .documents()
          .map((layer) => layer.src)
          .join("|"),
      select: (entry) => {
        selectEditable(entry);
        chosenBehind = elementKey(entry.target);
      },
      api,
      reload,
      update,
      pause: () => setPlaying(false),
      editableOf,
      textLayers,
      pose: () => motionEditor?.pose(),
    });
    if (!renderMode)
      motionEditor ??= new MotionEditor({
        editor: () => elementEditor!,
        bundle: () => bundle,
        resolve: (target) =>
          findTargets(target).find((node) =>
            sceneLayer.documents().some((layer) => layer.document === node.ownerDocument),
          ),
        sample: (node, target) =>
          sceneLayer.motionOf(node, target, (read) => {
            restoreAnimations();
            elementOverrides.restore();
            try {
              read();
            } finally {
              applyOverrides();
              applyAnimations();
            }
          }),
        generation: () => sceneLayer.generation,
        position: () => position,
        seek: pauseAndSeek,
        toWindow: (node, [x, y]) => {
          const page = sceneLayer.documents().find((layer) => layer.document === node.ownerDocument)?.iframe;
          if (!page) return;
          const box = page.getBoundingClientRect();
          return [box.left + (x * box.width) / page.clientWidth, box.top + (y * box.height) / page.clientHeight];
        },
        moveSounds: async (moves) => {
          for (const { id, atMs } of moves)
            await itemEditor!.save({ kind: "sfx", id }, () => ({ atMs })).catch(report);
        },
        redraw: markDirty,
        toast,
      });
    itemEditor ??= new ItemEditor($("#panel-edit"), {
      bundle: () => bundle,
      api,
      alongside: (save) => elementEditor!.alongside(save),
      error: report,
      toast,
      open: () => {
        chooseTool("select");
        // One thing at a time: an agent must not take the old element for "this".
        if (elementEditor?.selected || selection)
          void api("/api/selection", { clear: true }).catch(report);
        selection = undefined;
        elementEditor?.select(undefined);
        workbench.selectionChanged();
        tab("edit");
      },
      changed: () => timeline?.showSelected(),
    });
    itemEditor.render();
    renderPanels();
    resize();
    update();
    fileError = "";
    showErrors();
  } finally {
    reloading = false;
  }
}
function renderPanels(): void {
  transcript.render(bundle);
  workbench.render();
  timeline?.render(workbench.agentMarks());
  renderScriptStatus();
}
function tab(name: string): void {
  $(".workspace").classList.remove("focus-mode");
  $("#focus-preview").setAttribute("aria-pressed", "false");
  for (const el of document.querySelectorAll<HTMLElement>("[data-tab]")) {
    el.classList.toggle("active", el.dataset.tab === name);
    if (el.getAttribute("role") === "tab")
      el.setAttribute("aria-selected", String(el.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll<HTMLElement>(".panel"))
    panel.hidden = panel.id !== `panel-${name}`;
  markDirty();
  drawEffects();
}
function chooseTool(mode: "select" | "comment"): void {
  interactionMode = mode;
  setPlaying(false);
  document.body.dataset.tool = mode;
  $("#select-layer").hidden = false;
  $("#inspect-toggle").setAttribute("aria-pressed", String(mode === "select"));
  $("#tool-comment").setAttribute("aria-pressed", String(mode === "comment"));
  if (mode === "comment") tab("comments");
  markDirty();
  drawEffects();
}
function clearSelection(): void {
  itemEditor?.select(undefined);
  selection = undefined;
  elementEditor?.select(undefined);
  hoverRef = undefined;
  chooseTool("select");
  workbench?.selectionChanged();
  drawEffects();
  void api("/api/selection", { clear: true })
    .then(() => publishPreview())
    .catch(report);
}

$("#play").onclick = () => setPlaying(!playing);
$("#inspect-toggle").onclick = () => chooseTool("select");
$("#tool-comment").onclick = () => chooseTool("comment");
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-tab]"))
  button.onclick = () => tab(button.dataset.tab!);
function pickNode(event: MouseEvent): Element | null {
  if (!replayer) return null;
  const rect = replayer.iframe.getBoundingClientRect();
  let node = replayer.iframe.contentDocument?.elementFromPoint(
    (event.clientX - rect.left) / (baseScale * cameraScale),
    (event.clientY - rect.top) / (baseScale * cameraScale),
  );
  while (node && replayer.getMirror().getId(node) <= 0)
    node = node.parentElement;
  return node && !["HTML", "BODY"].includes(node.tagName) ? node : null;
}
function persistSelection(): void {
  if (!selection || renderMode) return;
  void api("/api/selection", {
    ...selection,
    sourceMs: outputToSource(bundle.edits, position),
    outputMs: position,
  }).catch(report);
}
function selectRef(ref: string, time?: number): void {
  itemEditor?.select(undefined);
  const record = recordOf(ref);
  if (!record) {
    report(new Error("This element is not part of this capture."));
    return;
  }
  if (time !== undefined) pauseAndSeek(time);
  else {
    setPlaying(false);
    if (!findTargets({ ref }).length)
      seek(sourceToOutput(bundle.edits, record.firstSeenMs + 2) ?? 0);
  }
  const node = findTargets({ ref })[0];
  selection = {
    nodeId: record.nodeId,
    documentId: record.documentId,
    elementRef: ref,
    tag: record.tag,
    selector: record.selector,
    text: (node?.textContent ?? record.text).trim().slice(0, 4000),
    attributes: record.attributes,
  };
  elementEditor?.select({
    target: { ref },
    label: `${record.tag} · ${record.text.slice(0, 70) || record.selector}`,
  });
  workbench.selectionChanged();
  drawEffects();
  persistSelection();
}
function editableEntries(): Editable[] {
  const entries: Editable[] = (workspaceData?.index.elements ?? []).map(
    (e) => ({
      target: { ref: e.ref },
      label: `${e.tag} · ${e.text.slice(0, 70) || e.selector}`,
    }),
  );
  for (const layer of sceneLayer.documents()) {
    for (const node of layer.document.querySelectorAll("body, body *")) {
      if (
        ["SCRIPT", "STYLE", "LINK", "META", "BR", "STAGE-LAYERS", "DEMOHUNTER-TEXT-EDITOR"].includes(node.tagName) ||
        // The stage's canvas is its layers.
        (node.tagName === "CANVAS" && node.nextElementSibling?.localName === "stage-layers")
        // A page that is only a stage has nothing of its own to edit.
        || (node.tagName === "BODY" && [...node.children].every((c) => ["SCRIPT", "STYLE", "CANVAS", "STAGE-LAYERS"].includes(c.tagName)) && node.querySelector("stage-layers"))
      )
        continue;
      entries.push(sceneEntry(layer.src, node));
    }
  }
  return entries;
}
function selectEditable(entry: Editable): void {
  itemEditor?.select(undefined);
  setPlaying(false);
  if (entry.target.ref) selectRef(entry.target.ref);
  else {
    selection = undefined;
    elementEditor?.select(entry);
    workbench?.selectionChanged();
    if (!renderMode)
      void api("/api/selection", {
        target: entry.target,
        label: entry.label.slice(0, 300),
        outputMs: position,
      }).catch(report);
  }
  if (interactionMode === "select") tab("edit");
  drawEffects();
}
/** The editable target for a node in the recording or a scene page. */
function editableOf(node: Element): Editable | undefined {
  if (["HTML", "BODY"].includes(node.tagName)) return undefined;
  const layer = sceneLayer
    .documents(false)
    .find((l) => l.document === node.ownerDocument);
  if (layer) return sceneEntry(layer.src, node);
  if (!replayer || node.ownerDocument !== replayer.iframe.contentDocument)
    return undefined;
  const record = recordAt(
    replayer.getMirror().getId(node),
    currentDocumentId(),
  );
  return record
    ? {
        target: { ref: record.ref },
        label: `${record.tag} · ${record.text.slice(0, 70) || record.selector}`,
      }
    : undefined;
}
/** Documents visible on the current frame, top-most first. */
function textLayers(): Document[] {
  const docs: Document[] = [];
  for (const layer of sceneLayer.documents()) {
    docs.push(layer.document);
    if (layer.iframe.classList.contains("scene")) return docs;
  }
  const doc = replayer?.iframe.contentDocument;
  return doc ? [...docs, doc] : docs;
}
type SceneHit = { src: string; node?: Element; x: number; y: number };
/** What is under the pointer in the scene pages, in the page's own pixels:
 * an element, or a layer that the page draws on its stage. `next`: what is
 * behind the selected layer. No node: the empty part of an opaque scene. */
function pickScene(event: MouseEvent, next = false): SceneHit | undefined {
  for (const layer of sceneLayer.documents()) {
    const rect = layer.iframe.getBoundingClientRect();
    const x =
        ((event.clientX - rect.left) * layer.iframe.clientWidth) / rect.width,
      y =
        ((event.clientY - rect.top) * layer.iframe.clientHeight) / rect.height;
    let node: Element | undefined =
      layer.document.elementFromPoint(x, y) ?? undefined;
    if (!node || node.tagName === "CANVAS" || ["HTML", "BODY"].includes(node.tagName)) {
      const drawn = sceneLayer.drawnAt(layer.document, x, y, next);
      if (drawn) {
        const at = next
          ? drawn.indexOf(findTargets(elementEditor?.selected?.target ?? { selector: "none" })[0]!)
          : -1;
        node = drawn[(at + 1) % Math.max(1, drawn.length)];
      }
    }
    if (node && !["HTML", "BODY"].includes(node.tagName))
      return { src: layer.src, node, x, y };
    // An opaque HTML scene covers the recording; an overlay can pass through.
    if (layer.iframe.classList.contains("scene"))
      return { src: layer.src, x, y };
  }
}
/** The deepest element under the pointer, in its own document's pixels. */
function pickText(
  event: MouseEvent,
): { node: Element; x: number; y: number } | undefined {
  const hit = pickScene(event);
  if (hit) return hit.node ? { node: hit.node, x: hit.x, y: hit.y } : undefined;
  const doc = replayer?.iframe.contentDocument;
  if (!doc) return undefined;
  const rect = replayer!.iframe.getBoundingClientRect(),
    x = (event.clientX - rect.left) / (baseScale * cameraScale),
    y = (event.clientY - rect.top) / (baseScale * cameraScale);
  const node = doc.elementFromPoint(x, y);
  return node && !["HTML", "BODY"].includes(node.tagName)
    ? { node, x, y }
    : undefined;
}
function pickEditable(event: MouseEvent): Editable | undefined {
  const hit = pickScene(event, event.altKey);
  // A copy of the scene kit from before layers could be edited.
  if (hit?.node?.matches("canvas#stage") && hit.node.nextElementSibling?.localName !== "stage-layers")
    toast("To edit the layers of this scene, update the film's kit: studio kit <project> --refresh-kit");
  if (hit)
    return hit.node
      ? sceneEntry(hit.src, hit.node)
      : {
          target: { scene: hit.src, selector: "body" },
          label: "Scene background",
        };
  const node = pickNode(event);
  const record =
    node && recordAt(replayer?.getMirror().getId(node), currentDocumentId());
  return record
    ? {
        target: { ref: record.ref },
        label: `${record.tag} · ${record.text.slice(0, 70) || record.selector}`,
      }
    : undefined;
}
$("#select-layer").addEventListener("pointerdown", (event) => {
  if (interactionMode !== "select" || $("#panel-edit").hidden) return;
  // A layer that was chosen behind others can be dragged there; a click
  // without a drag selects the one on top again.
  const held = elementEditor?.selected?.target;
  if (held && !event.altKey && elementKey(held) === chosenBehind && layersAt(event, held).length) {
    elementEditor!.begin(event);
    return;
  }
  const entry = pickEditable(event);
  if (!entry) return;
  const again =
    !!elementEditor?.selected &&
    elementKey(elementEditor.selected.target) === elementKey(entry.target);
  selectEditable(entry);
  chosenBehind = event.altKey ? elementKey(entry.target) : "";
  // A picture that fills the frame moves only when it was selected before.
  if (again || !fillsFrame(entry.target)) elementEditor?.begin(event);
});
/** The layer that Option-click or the element list selected. */
let chosenBehind = "";
/** The nodes of a layer target that are drawn under the pointer. */
function layersAt(event: MouseEvent, target: Target): Element[] {
  const node = findTargets(target)[0];
  const page = sceneLayer
    .documents()
    .find((layer) => layer.document === node?.ownerDocument);
  if (!node || node.localName !== LAYER_TAG || !page) return [];
  const rect = page.iframe.getBoundingClientRect();
  return (
    sceneLayer.drawnAt(
      page.document,
      ((event.clientX - rect.left) * page.iframe.clientWidth) / rect.width,
      ((event.clientY - rect.top) * page.iframe.clientHeight) / rect.height,
      true,
    ) ?? []
  ).filter((found) => found === node);
}
function fillsFrame(target: Target): boolean {
  const node = findTargets(target)[0];
  if (node?.localName !== LAYER_TAG) return false;
  const box = node.getBoundingClientRect(),
    view = bundle.project.viewport;
  return box.left <= 1 && box.top <= 1 && box.right >= view.width - 1 && box.bottom >= view.height - 1;
}
$("#select-layer").onclick = (event: MouseEvent) => {
  if (elementEditor?.consumeClick()) return;
  // Option-click went one layer deeper on pointerdown already.
  if (event.altKey && interactionMode === "select" && !$("#panel-edit").hidden) return;
  const entry = pickEditable(event);
  if (!entry) return;
  chosenBehind = "";
  if (entry.target.ref) selectRef(entry.target.ref, position);
  else selectEditable(entry);
  if (interactionMode === "comment") {
    tab("comments");
    $<HTMLTextAreaElement>("#new-comment").focus();
  }
};
$("#select-layer").ondblclick = (event: MouseEvent) => {
  if (interactionMode !== "select" || renderMode) return;
  // Rewrite the double-clicked text in place; otherwise focus the panel.
  const hit = pickText(event);
  if (hit && elementEditor?.editText(hit.node, hit)) return;
  const entry = pickEditable(event);
  if (entry) {
    selectEditable(entry);
    $("#element-text").focus();
  }
};
$("#select-layer").onmousemove = (event: MouseEvent) => {
  if (elementEditor)
    elementEditor.pointer = { x: event.clientX, y: event.clientY };
  if (sceneLayer.covering || sceneLayer.documents().length) {
    hoverRef = undefined;
    hoverAt = event;
    // Asking the stage what it drew is work: once per frame is enough.
    if (!hoverAsked) {
      hoverAsked = true;
      requestAnimationFrame(() => {
        hoverAsked = false;
        if (!hoverAt || !elementEditor || playing) return;
        const hit = pickScene(hoverAt);
        elementEditor.hover = hit?.node && sceneEntry(hit.src, hit.node);
        if (!hit) hoverRecording(hoverAt);
        wake();
      });
    }
    return;
  }
  hoverRecording(event);
};
let hoverAt: MouseEvent | undefined,
  hoverAsked = false;
function hoverRecording(event: MouseEvent): void {
  const node = pickNode(event);
  hoverRef = recordAt(
    node && replayer?.getMirror().getId(node),
    currentDocumentId(),
  )?.ref;
}
$("#select-layer").onmouseleave = () => {
  hoverRef = undefined;
  hoverAt = undefined;
  if (elementEditor) elementEditor.pointer = elementEditor.hover = undefined;
};
/** Bring an element into view without selecting it (Show on canvas). */
function showElement(ref: string): void {
  const record = recordOf(ref);
  if (!record) return;
  if (!findTargets({ ref }).length) {
    pauseAndSeek(sourceToOutput(bundle.edits, record.firstSeenMs + 2) ?? position);
  }
  hoverRef = ref;
  drawEffects();
  setTimeout(() => {
    if (hoverRef === ref) hoverRef = undefined;
    wake();
  }, 1600);
}
// Selection toolbar ---------------------------------------------------------
$("#toolbar-edit").onclick = () => {
  chooseTool("select");
  tab("edit");
};
$("#toolbar-note").onclick = () => workbench.focusComposer();
$("#toolbar-copy").onclick = () => {
  const entry = elementEditor?.selected;
  if (!entry?.target.scene) {
    void workbench.copyReference().catch(report);
    return;
  }
  const node = findTargets(entry.target)[0];
  void navigator.clipboard
    .writeText(
      JSON.stringify(
        {
          projectDir: workspaceData.projectDir,
          revision: bundle.revision,
          outputMs: position,
          target: entry.target,
          html: node?.outerHTML.slice(0, 16000),
          instruction:
            "Use apply_element_edit with this target and the latest expectedRevision.",
        },
        null,
        2,
      ),
    )
    .then(() => toast("Element context copied"))
    .catch(report);
};
// Speech key for this demo's provider ------------------------------------------
let speechKeys: SpeechKeysStatus | undefined,
  segmentsNeedingAudio = 0;
function renderSpeechKey(): void {
  const state = speechKeys?.providers.find((p) => p.id === bundle?.project.tts.provider);
  setHidden($("#speech-key-line"), !state);
  if (!state) return;
  // A missing key is a problem only when some speech still has to be made.
  $("#speech-key-line").classList.toggle("none", state.active === "none" && segmentsNeedingAudio > 0);
  $("#speech-key-text").textContent = `${state.label}: ${describeSpeechKey(state)}`;
  $("#speech-key-text").title = $("#speech-key-text").textContent;
  $("#speech-key-open").textContent = state.active === "none" ? "Add key" : "Speech keys";
}
async function refreshSpeechKeys(): Promise<void> {
  speechKeys = await speechKeysStatus();
  renderSpeechKey();
}
$("#speech-key-open").onclick = () =>
  void openSpeechKeys((status) => {
    speechKeys = status;
    renderSpeechKey();
  });
// Script audio status ----------------------------------------------------------
function renderScriptStatus(): void {
  const segments = bundle.narration.segments.filter(
    (s) => s.text.trim() && narrationStart(bundle.edits, s) !== undefined,
  );
  const stale = segments.filter(
    (s) => s.audio && !audioIsCurrent(bundle.project, s),
  );
  const draft = segments.filter((s) => !s.audio);
  const missing = stale.length + draft.length;
  segmentsNeedingAudio = missing;
  renderSpeechKey();
  $("#script-dot").hidden = !missing;
  $("#audio-status").hidden = !segments.length;
  $("#audio-status").classList.toggle("ok", !missing);
  $("#audio-status-title").textContent = missing
    ? `${missing} segment${missing === 1 ? "" : "s"} need${missing === 1 ? "s" : ""} audio`
    : "All audio is current";
  $("#audio-status-detail").textContent = [
    stale.length ? `${stale.length} stale` : "",
    draft.length ? `${draft.length} draft` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  $("#regenerate").textContent = missing
    ? `Regenerate ${missing}`
    : "Regenerate all";
  $("#regenerate").className =
    `button small ${missing ? "primary" : "secondary"}`;
}
// Export readiness -------------------------------------------------------------
let readinessShown = "";
function renderExportReadiness(force = false): void {
  const duration = totalDuration(bundle.edits);
  setText($("#export-revision"), `rev ${bundle.revision.slice(0, 8)}`);
  setText(
    $("#export-output"),
    `${workspaceData.projectDir.replace(/^.*\/(\.demohunter\/)/, "$1")}/exports/export-…`,
  );
  const rows: {
    mark: string;
    title: string;
    detail?: string;
    action?: [string, () => void];
  }[] = [
    {
      mark: "ok",
      title: `${bundle.edits.clips.length} scenes · ${(duration / 1000).toFixed(1)} s · ${bundle.project.viewport.width} × ${bundle.project.viewport.height}`,
    },
  ];
  const segments = bundle.narration.segments.filter(
    (s) => s.text.trim() && narrationStart(bundle.edits, s) !== undefined,
  );
  const missing = segments.filter(
    (s) => !audioIsCurrent(bundle.project, s),
  ).length;
  rows.push(
    missing
      ? {
          mark: "bad",
          title: `${missing} of ${segments.length} segments have no current audio`,
          detail:
            "They are left silent. Captions still use the current script.",
          action: [
            "Regenerate",
            () => {
              $<HTMLDialogElement>("#export-dialog").close();
              tab("narration");
            },
          ],
        }
      : { mark: "ok", title: "All narration audio is current" },
  );
  // Restricted folders export what the editor shows: scenes without scripts.
  const scripted =
    bundle.edits.clips.some((c) => c.kind === "scene") ||
    !!bundle.edits.overlays?.length;
  if (workspaceData.trusted === false && scripted) {
    const trust = (window as { demohunterDesktop?: { trust?: () => unknown } })
      .demohunterDesktop?.trust;
    rows.push({
      mark: "bad",
      title: "Scene scripts are off for this folder",
      detail: "Animated scenes and overlays export as static pages.",
      ...(typeof trust === "function"
        ? {
            action: [
              "Trust folder…",
              () => {
                $<HTMLDialogElement>("#export-dialog").close();
                void trust();
              },
            ] as [string, () => void],
          }
        : {}),
    });
  }
  const open = bundle.comments.threads.filter(
    (t) => t.status === "open",
  ).length;
  if (open)
    rows.push({
      mark: "note",
      title: `${open} open note${open === 1 ? "" : "s"}`,
    });
  const running = feedback.activity().find((a) => a.status === "running");
  if (running)
    rows.push({
      mark: "agent",
      title: `${running.actor} is still editing`,
      detail: "If the files change while rendering, the export stops.",
    });
  // Polls re-run this while the dialog is open; rebuild only on a change.
  const signature = JSON.stringify(
    rows.map(({ mark, title, detail, action }) => [
      mark,
      title,
      detail,
      action?.[0],
    ]),
  );
  if (!force && signature === readinessShown) return;
  readinessShown = signature;
  const list = $("#export-readiness");
  list.replaceChildren(
    ...rows.map((row) => {
      const li = document.createElement("li");
      const mark = document.createElement("span");
      mark.className = "mark";
      if (row.mark === "ok") {
        mark.innerHTML =
          '<svg class="icon" aria-hidden="true"><use href="#i-check"/></svg>';
      } else if (row.mark === "note") {
        const pin = document.createElement("span");
        pin.className = "pin";
        mark.append(pin);
      } else {
        const dot = document.createElement("i");
        dot.className = row.mark;
        mark.append(dot);
      }
      const text = document.createElement("div");
      text.className = "text";
      const strong = document.createElement("strong");
      strong.style.fontWeight = "400";
      strong.textContent = row.title;
      text.append(strong);
      if (row.detail) {
        const detail = document.createElement("span");
        detail.textContent = row.detail;
        text.append(detail);
      }
      li.append(mark, text);
      if (row.action) {
        const button = document.createElement("button");
        button.className = "quiet";
        button.textContent = row.action[0];
        button.onclick = row.action[1];
        li.append(button);
      }
      return li;
    }),
  );
}
// Header save state ---------------------------------------------------------------
function renderSaveState(error?: string): void {
  const status = $("#live-status");
  status.dataset.state = error ? "error" : "saved";
  status.textContent = error ?? "Saved";
}
async function saveScript(): Promise<void> {
  await transcript.flushAll();
}
$("#save-narration").onclick = () => void saveScript().catch(report);
$("#regenerate").onclick = () => {
  setPlaying(false);
  manualError = "";
  void saveScript()
    .then(() => api("/api/narrate", {}))
    .catch(report);
};
$("#add-segment").onclick = () =>
  void queued(async () => {
    const latest = await api<ReplayBundle>("/api/project");
    const clip =
      latest.edits.clips.find((c) => {
        const start = clipStart(latest.edits, c.id)!;
        return position >= start && position < start + clipDuration(c);
      }) ?? latest.edits.clips[0]!;
    latest.narration.segments.push({
      id: `narration-${Date.now()}`,
      title: "New narration",
      clipId: clip.id,
      offsetMs: Math.max(0, position - clipStart(latest.edits, clip.id)!),
      text: "",
    });
    await api("/api/save", {
      file: "narration.json",
      value: latest.narration,
      revision: latest.revision,
    });
    await reload();
    toast("Narration segment added");
  }).catch(report);
document.addEventListener("keydown", (event) => {
  if (
    (event.target as HTMLElement).closest(
      "input,textarea,select,[contenteditable=true]",
    ) ||
    document.querySelector("dialog[open]")
  )
    return;
  if (
    event.code === "Space" &&
    (event.target as HTMLElement).closest("button,summary,a")
  )
    return;
  if (event.code === "Space") {
    event.preventDefault();
    // Holding the key must not flip play/pause on every repeat.
    if (!event.repeat) setPlaying(!playing);
  }
  // Cmd/Ctrl/Alt + arrows belong to the browser and the OS.
  if (!event.metaKey && !event.ctrlKey && !event.altKey) {
    if (event.code === "ArrowRight") seek(position + 1000);
    if (event.code === "ArrowLeft") seek(position - 1000);
  }
  if (
    (event.metaKey || event.ctrlKey) &&
    event.shiftKey &&
    event.code === "KeyC"
  ) {
    event.preventDefault();
    void workbench.copyReference().catch(report);
    return;
  }
  if (
    document.querySelector("dialog[open]") ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey
  )
    return;
  if (event.code === "KeyV") {
    event.preventDefault();
    chooseTool("select");
  }
  if (event.code === "KeyC") {
    event.preventDefault();
    chooseTool("comment");
  }
  if (event.code === "KeyK" && motionEditor?.key()) event.preventDefault();
  if (event.code === "KeyS") {
    event.preventDefault();
    tab("narration");
  }
  if (event.code === "Escape" && !$("#scene-drawer").matches(":popover-open"))
    clearSelection();
});
new ResizeObserver(resize).observe($("#stage"));
// The side panel's width is the person's (headless renders keep the default).
if (!renderMode) resizablePanel($(".inspector"));
/**
 * The frame loop. It runs every frame while playing, reloading or rendering;
 * a paused, clean editor sleeps and wakes on input, on markDirty() and on
 * the heartbeat.
 */
let frameRequested = false,
  lastFrameAt = -Infinity,
  heartbeat: ReturnType<typeof setTimeout> | undefined;
function wake(): void {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(tick);
}
function tick(now: number): void {
  frameRequested = false;
  if (now - lastFrameAt < MIN_FRAME_MS) {
    wake();
    return;
  }
  lastFrameAt = now;
  if (playing && bundle && !reloading && !narrationPlayback.buffering) {
    position += Math.max(0, Math.min(now - lastTick, MAX_FRAME_MS));
    if (position >= totalDuration(bundle.edits)) {
      position = totalDuration(bundle.edits);
      setPlaying(false);
    }
  }
  lastTick = now;
  if (!reloading && bundle) {
    if (
      playing ||
      frameDirty ||
      fullKey() !== drawnKeys.full ||
      effectsKey() !== drawnKeys.effects
    )
      update({ overrides: false });
    else if (now - frameDrawnAt > HEARTBEAT_MS) redraw();
    else if (hoverKey() !== drawnKeys.hover) drawHover();
  }
  clearTimeout(heartbeat);
  if (playing || reloading || renderMode || !bundle) wake();
  else heartbeat = setTimeout(wake, HEARTBEAT_MS);
}
/** Marks only: the frame itself did not change. */
function redraw(): void {
  drawEffects();
  drawnKeys.effects = effectsKey();
  drawnKeys.hover = hoverKey();
  frameDrawnAt = performance.now();
}
for (const type of [
  "pointermove",
  "pointerdown",
  "pointerup",
  "pointerleave",
  "keydown",
  "keyup",
  "wheel",
  "input",
  "focusin",
])
  document.addEventListener(type, wake, { capture: true, passive: true });
let lastExportState = "";
/** The last status body this page applied, by its ETag: an unchanged
 * state comes back as a bodiless 304 and nothing is redrawn. */
let statusTag = "";
let pollTimer: ReturnType<typeof setTimeout> | undefined,
  pollRunning = false;
/** A hidden page polls only to stay present for agents (the service drops
 * a viewer after 90 s); showing it polls at once. */
const POLL_MS = 800,
  HIDDEN_POLL_MS = 15_000;
async function poll(): Promise<void> {
  clearTimeout(pollTimer);
  if (pollRunning) return;
  pollRunning = true;
  try {
    const response = await fetch(
      projectUrl(`/api/status?focused=${document.hasFocus() ? 1 : 0}`),
      statusTag ? { headers: { "If-None-Match": statusTag } } : undefined,
    );
    if (response.status === 304) return;
    if (!response.ok) throw new Error(`Status ${response.status}`);
    const tag = response.headers.get("ETag") ?? "";
    const status = (await response.json()) as {
      revision?: string;
      error?: string;
      narrating: boolean;
      narrationMessage: string;
      narrationError: string;
      command?: { id: string; elementRef?: string; outputMs: number };
      historyCount: number;
      history?: HistoryItem[];
      activity?: AgentActivity[];
      export?: {
        running: boolean;
        message: string;
        error?: string;
        directory?: string;
      };
    };
    fileError = status.error
      ? `Project files need attention; showing the last valid version. ${status.error}`
      : "";
    jobError = status.narrationError;
    statusHistory = status.history ?? [];
    renderSaveState(status.error ? "Waiting for valid files" : undefined);
    $<HTMLButtonElement>("#regenerate").disabled = status.narrating;
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      ".segment-generate",
    ))
      button.disabled = status.narrating;
    $<HTMLButtonElement>("#undo").disabled = status.historyCount === 0;
    setText($("#narration-job"), status.narrationMessage);
    if (status.export) {
      $<HTMLButtonElement>("#export-start").disabled = status.export.running;
      // Only a change of the export's own state replaces the status line, so
      // an error from starting it stays until something new happens.
      const exportState = JSON.stringify([
        status.export.running,
        status.export.error,
        status.export.message,
      ]);
      if (exportState !== lastExportState) {
        lastExportState = exportState;
        setText(
          $("#export-status"),
          status.export.error ?? status.export.message,
        );
      }
      setHidden($("#export-downloads"), !status.export.directory);
      exportDirectory = status.export.directory;
      const progress = /Rendering (\d+)s \/ (\d+)s/.exec(status.export.message);
      setHidden($("#export-progress"), !status.export.running);
      $("#export-progress").style.setProperty(
        "--progress",
        progress
          ? `${(Number(progress[1]) / Math.max(1, Number(progress[2]))) * 100}%`
          : "4%",
      );
    }
    feedback.update(status.activity ?? []);
    markDirty();
    workbench?.live(status.activity ?? [], statusHistory);
    if ($<HTMLDialogElement>("#export-dialog").open && !status.export?.running)
      renderExportReadiness();
    if (status.revision && status.revision !== bundle?.revision) await reload();
    if (status.command && status.command.id !== lastCommand) {
      if (!initialLink) {
        if (status.command.elementRef)
          selectRef(status.command.elementRef, status.command.outputMs);
        else seek(status.command.outputMs);
      }
      lastCommand = status.command.id;
      sessionStorage.setItem(
        `demohunter-command-${workspaceData.index.captureId}`,
        lastCommand,
      );
    }
    initialLink = false;
    showErrors();
    // Only a fully applied state may be skipped next time.
    statusTag = tag;
  } catch (error) {
    statusTag = "";
    fileError = `Preview disconnected: ${error instanceof Error ? error.message : String(error)}`;
    renderSaveState("Disconnected");
    showErrors();
  } finally {
    pollRunning = false;
    pollTimer = setTimeout(
      () => void poll(),
      document.hidden ? HIDDEN_POLL_MS : POLL_MS,
    );
  }
}
if (!renderMode)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && bundle) void poll();
  });
let initialLink = !!location.hash;
function applyLocation(): void {
  if (!location.hash || !workspaceData) return;
  try {
    const params = new URLSearchParams(location.hash.slice(1));
    // From the New demo page: the agent that made the demo, in its panel.
    if (params.has("agent")) tab("agent");
    if (params.has("comment") || params.has("element")) {
      const reference = parseReference(location.href);
      if (reference.captureId !== workspaceData.index.captureId)
        throw new Error(
          "This link belongs to a different capture. Open that project to follow it.",
        );
      if (reference.commentId !== undefined)
        workbench.openThread(reference.commentId);
      else selectRef(reference.elementRef, reference.timeMs);
    } else if (params.has("t")) {
      const time = Number(params.get("t"));
      if (Number.isFinite(time) && time >= 0) seek(time);
    }
  } catch (error) {
    report(error);
  }
}
window.addEventListener("hashchange", applyLocation);
let publishing = false,
  publishedKey = "",
  publishedAt = 0;
/** Agents treat a preview as connected if it reported within 8 s. */
const PUBLISH_REFRESH_MS = 5000;
async function publishPreview(): Promise<void> {
  if (publishing || !bundle || reloading || renderMode) return;
  // A hidden window (behind the agent's terminal) still sends the periodic
  // heartbeat, so agents keep seeing the preview as connected.
  if (document.hidden && Date.now() - publishedAt < PUBLISH_REFRESH_MS) return;
  const key = [
    position,
    playing,
    bundle.revision,
    selection?.elementRef ?? selection?.nodeId ?? "",
    lastCommand,
    baseScale,
    cameraX,
    cameraY,
    cameraScale,
  ].join("|");
  // Nothing moved: only a periodic refresh keeps the preview "connected".
  if (key === publishedKey && Date.now() - publishedAt < PUBLISH_REFRESH_MS)
    return;
  publishing = true;
  try {
    const node = selection && findTargets(selectionTarget())[0];
    const rect = node?.getBoundingClientRect();
    const styles: Record<string, string> = {};
    if (node) {
      const computed = node.ownerDocument.defaultView!.getComputedStyle(node);
      for (const name of [
        "color",
        "background-color",
        "font-family",
        "font-size",
        "font-weight",
        "line-height",
        "display",
        "visibility",
        "opacity",
        "transform",
        "border-radius",
        "padding",
      ])
        styles[name] = computed.getPropertyValue(name);
    }
    await api("/api/preview-state", {
      outputMs: position,
      sourceMs: outputToSource(bundle.edits, position),
      playing,
      elementRef: selection?.elementRef,
      html: node?.outerHTML.slice(0, 30000),
      styles: node ? styles : undefined,
      bounds: rect
        ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        : undefined,
      acknowledgedCommand: lastCommand || undefined,
    });
    publishedKey = key;
    publishedAt = Date.now();
  } catch {
    /* Project status polling reports connection failures. */
  } finally {
    publishing = false;
  }
}
window.addEventListener("beforeunload", (event) => {
  if (hasDrafts())
    event.preventDefault();
});
/** Save every pending draft (script text and element edits). */
function flushDrafts(): Promise<void> {
  return transcript
    .flushAll()
    .then(() => elementEditor?.flushAll())
    .then(() => itemEditor?.flush());
}
const hasDrafts = () =>
  transcript.dirtyCount + (elementEditor?.dirtyCount ?? 0) > 0 ||
  !!itemEditor?.dirty;
// Leaving the page must not lose what was typed in the last second.
if (!renderMode) {
  // On pagehide there is no second round trip: start both flushes at once.
  addEventListener("pagehide", () => {
    void transcript.flushAll().catch(() => {});
    void elementEditor?.flushAll().catch(() => {});
    void itemEditor?.flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    // A hidden tab neither shows nor needs playback; stop instead of racing
    // ahead on the first frame back.
    if (playing) setPlaying(false);
    if (hasDrafts()) void flushDrafts().catch(() => {});
  });
  // In-app navigation (library, crumbs) saves first and stays put on failure.
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    const link = (event.target as Element).closest<HTMLAnchorElement>(
      "a[href]",
    );
    if (!link || link.target || link.hasAttribute("download") || !hasDrafts())
      return;
    const url = new URL(link.href, location.href);
    if (
      url.origin !== location.origin ||
      (url.pathname === location.pathname && url.search === location.search)
    )
      return;
    event.preventDefault();
    void flushDrafts()
      .then(() => location.assign(url.href))
      .catch(report);
  });
}
window.__replayLab = {
  seek,
  select: selectRef,
  state: () => ({
    position,
    sourceMs: bundle ? outputToSource(bundle.edits, position) : 0,
    playing,
    revision: bundle?.revision,
    selection,
    durationMs: bundle && totalDuration(bundle.edits),
    /** Full frame updates so far; paused, unchanged frames are skipped. */
    updates: frameUpdates,
    ready: !!bundle && !!replayer,
    captureId: workspaceData?.index.captureId,
  }),
  scenesReady: () => sceneLayer.ready(),
  scenesSettled: async () => {
    // A page that opened for this frame has to be drawn with it.
    for (let round = 0; round < 5; round++) {
      const before = sceneLayer.generation;
      await sceneLayer.settled();
      if (sceneLayer.generation === before) return;
      seek(position);
    }
  },
  sceneCues: () => sceneLayer.cues(),
  sceneObjects: () => sceneLayer.objects(),
  snapshot: (target) => {
    const element = findTargets(target)[0];
    return element ? snapshotElement(element) : undefined;
  },
};
void reload()
  .then(() => {
    lastCommand =
      sessionStorage.getItem(
        `demohunter-command-${workspaceData.index.captureId}`,
      ) ?? "";
    if (!renderMode) chooseTool("select");
    applyLocation();
    wake();
    if (!renderMode) {
      // The service's known status: no Keychain read (and no unlock prompt)
      // on page load. Changes in the dialog update it.
      void refreshSpeechKeys();
      void poll();
      void publishPreview();
      setInterval(() => void publishPreview(), 1200);
    }
  })
  .catch(report);
