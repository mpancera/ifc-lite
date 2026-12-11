/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * UI state slice
 */

import type { StateCreator } from 'zustand';
import type { StandaloneArtifactLibraries } from '@/lib/storage/artifact-backup.js';
import { RIBBON_COLLAPSED_STORAGE_KEY, RIBBON_CONTEXTUAL_TABS_STORAGE_KEY, UI_DEFAULTS, type RibbonTabId } from '../constants.js';
import { createGeometryLoadSettings, geometryLoadSettingsInitialState, type GeometryLoadSettingsActions, type GeometryLoadSettingsState } from './geometryLoadSettings.js';
import type { ContactShadingQuality, SeparationLinesQuality } from '@ifc-lite/renderer';
import type { FederatedModel, PointerInput } from '../types.js';
import { hasRetainedShapeOnlyModel } from '../retainedGeometry.js';
import { hasUnboundedStreamingModel } from '../unboundedStreaming.js';
import { isToolAvailable } from '@/lib/features/tools.js';
import type { GeometryResult } from '@ifc-lite/geometry';
import type { CesiumPlacementDraft } from './cesiumSlice.js';
import { applyThemeClasses, hasLoadedModel, initialPointerInput, initialShowPerformanceStats, persistShowPerformanceStats } from './uiSlice.helpers.js';
import type { NavigationPreset } from '@/lib/navigation/presets.js';
import type { WheelZoomSensitivity } from '@/lib/navigation/wheel-input.js';
import { persistThemePreference, resolveTheme, systemPrefersDark, type ResolvedTheme, type ThemePreference } from '@/lib/theme-preference.js';
import { DESKTOP_FORM_FACTOR, type FormFactor } from '@/lib/layout/form-factor.js';
import type { SelectedDirectrixSegment } from '@/lib/analytic/segment-selection.js';
import { getInitialHierarchyMode, getInitialNavigationPreset, getInitialWheelZoomSensitivity, persistHierarchyMode, persistNavigationPreset, persistWheelZoomSensitivity } from './uiPreferences.js';

/** The resolved theme the chrome and the canvas paint in. */
export type ThemeMode = ResolvedTheme;
export type { GeometryReloadReason } from './geometryLoadSettings.js';

export type HierarchyMode = 'spatial' | 'type' | 'ifc-type' | 'material' | 'groups' | 'presentation-layers';

/**
 * One-shot target for "jump to a property and edit it" flows (issue #1107).
 * Armed when a property is added from the bSDD card, consumed by the
 * Properties panel once the user arrives on the Properties tab — it scrolls
 * the row into view, highlights it and enters edit mode, then clears itself.
 * Identified by the same (raw) modelId + expressId the selection carries, so
 * a stale focus left over from a different entity is simply never matched.
 */
export interface PropertyFocusTarget {
  modelId: string;
  entityId: number;
  psetName: string;
  propName: string;
}

/** Transient saved identities, resolved by the native editor at consumption (#7167). */
export type ArtifactEditorTarget =
  | { kind: 'lens'; id: string }
  | { kind: 'chart'; id: string; dashboardId: string };

/**
 * Tools that require edit mode to function. Entering one flips
 * `editEnabled` on; leaving edit mode forces these back to `'select'`.
 * Keep in sync between `setActiveTool` and `setEditEnabled` — duplicating
 * the check is how the two states drift in "enter edit, switch tool, exit".
 */
const AUTHORING_TOOLS: ReadonlySet<string> = new Set([
  'cesium-placement',
  'command',
  // Fork authoring tools.
  'addElement',
  'zonePaint',
  'wiring',
]);

/** The authoring session and collab gate, reached through the combined `get()`. */
interface WorkspaceCrossSlice {
  canCollabEdit?: () => boolean;
  workspaceMode?: 'view' | 'model';
  enterModelWorkspace?: () => boolean;
  exitModelWorkspace?: () => void;
}

/**
 * Cross-slice surface UISlice reaches into via the combined Zustand
 * `get()` to decide whether toggling a load-time setting needs a
 * reload (only meaningful while a model is in scope).
 */
export interface UICrossSliceState {
  models: Map<string, FederatedModel>;
  geometryResult: GeometryResult | null;
  /**
   * Cesium placement draft state owned by `CesiumSlice`. UISlice
   * reaches in to clear it when global edit mode flips off, so that
   * "exit edit" really exits everything (the placement editor, the
   * draft values, the active tool) in a single atomic update.
   */
  cesiumPlacementEditMode: boolean;
  cesiumPlacementDraftModelId: string | null;
  cesiumPlacementDraft: CesiumPlacementDraft | null;
}

export interface UISlice extends GeometryLoadSettingsState, GeometryLoadSettingsActions {
  // State
  /**
   * Bumped whenever something asks for the pending-changes review to open.
   *
   * A counter rather than a boolean: the review owns its own open/closed state
   * (it can be dismissed), and a flag would have to be reset by whoever raised
   * it — two owners for one truth. Each increment is one request, and a
   * request that arrives while the review is already open changes nothing.
   */
  changesReviewRequests: number;
  /** Ask the pending-changes review to open — see `changesReviewRequests`. */
  requestChangesReview: () => void;
  /**
   * "Bring this element into view in the plan", as a request rather than a
   * state.
   *
   * A counter and an id, the same shape as the review request above and for
   * the same reason: the plan owns its own transform, and a list on the side
   * can only ASK. Panning on every selection change instead would yank the
   * drawing whenever anything anywhere selected something.
   */
  planFocusRequest: {
    readonly globalId: number;
    readonly seq: number;
    /**
     * Where to centre, in drawing coordinates, when the caller knows.
     *
     * Without it the plan looks the element up in the DRAWING, which only
     * finds what the cut passed through. A caller that measured the element
     * itself — the space graph knows every door's centre — can say so and be
     * right for the ones the cut missed.
     */
    readonly point?: { readonly x: number; readonly y: number };
    /**
     * Fit the whole drawing to the window instead of centring on one element.
     *
     * Same request because it is the same thing to a reader — "put that where
     * I can see it" — and because two mechanisms racing for the same transform
     * is how a view ends up half panned and half fitted.
     */
    readonly fit?: boolean;
    /**
     * Multiply the plan's scale by this, about the middle of the window.
     *
     * A fit is idempotent — the plan already fits itself when a drawing
     * arrives — so "show me that closer" cannot be expressed as one. Same
     * request as the others because all three end in the same transform.
     */
    readonly zoom?: number;
  } | null;
  /** Centre the plan on this element, keeping the current zoom. */
  requestPlanFocus: (globalId: number, point?: { x: number; y: number }) => void;
  /** Fit the whole drawing to the plan window. */
  requestPlanFit: () => void;
  /** Multiply the plan's zoom by `factor`, about the middle of the window. */
  requestPlanZoom: (factor: number) => void;
  leftPanelCollapsed: boolean;
  rightPanelCollapsed: boolean;
  /** Runtime only: an explicit panel action lifted that side's empty-start-screen
   *  fold (`useEmptyStartFold.ts`) instead of writing the stored layout. */
  startFoldLifted: { left: boolean; right: boolean };
  /**
   * Height of the bottom strip in pixels — Lists, Graph, Gantt, Script.
   *
   * Here rather than in the layout component because the drag handle is not
   * the only thing that should be able to set it: a table of five rows and a
   * chain graph both need more than the default before they are readable, and
   * a screenflow that opens one has to be able to make room for it. The
   * component still clamps to its own minimum and maximum — this is a request,
   * not an override.
   */
  bottomPanelHeight: number;
  /**
   * Draw a small XYZ triad on the selected element.
   *
   * The highlight answers "which one" and stops there. Where the interesting
   * elements are 15 cm devices on a ceiling that is not enough — a highlighted
   * detector two rooms away and one behind a wall look the same, and neither
   * says which way it is turned.
   */
  showSelectionOrigin: boolean;
  /** Fork: the room whose outline is being dragged, as `modelId:expressId`. */
  roomShapeEditKey: string | null;
  /** Fork: bumped to ask the open outline editor to write what it has. */
  roomShapeCommitTick: number;
  /**
   * Bumped every time the plan re-frames itself — a fit, from the toolbar, a
   * request, or the automatic one after a regenerate.
   *
   * The transform itself deliberately does NOT live in the store: it changes
   * on every wheel tick and every drag frame, and only an overlay reads it.
   * But "the paper was re-framed" is a rare event, and it has to be a store
   * fact for anything to be able to WAIT for it — a watcher subscribes to the
   * store, so a change it cannot see is a change it never learns about.
   */
  planFitVersion: number;
  /**
   * Issue the plan as this format. Consumed once and cleared by the plan.
   *
   * The three writers live inside `useDrawingExport`, which is React and reads
   * a dozen pieces of the plan's own state — what is on screen IS the drawing,
   * and a second caller assembling that state elsewhere would export something
   * else. So the request goes in and the plan answers it.
   */
  planExportRequested: 'pdf' | 'svg' | 'dxf' | null;
  activeTool: string;
  /** The input the viewport saw last, which words the Measure hint (#8879). */
  pointerInput: PointerInput;
  /** Note the input the viewport saw; a no-op when it is unchanged. */
  setPointerInput: (input: PointerInput) => void;
  /**
   * Global edit mode. When `true`, all in-place editing affordances (inline
   * property/attribute editors, future geometry manipulators, georeference
   * placement, the Model workspace's draw tools) are unlocked; `false` (default) is
   * strictly read-only. One pill in the main toolbar, not per-panel toggles.
   */
  editEnabled: boolean;
  /** Active tab in the Properties panel. Controlled so in-app flows (e.g.
   *  adding a bSDD property) can jump back to "properties" — issue #1107. */
  propertiesActiveTab: 'properties' | 'quantities' | 'bsdd' | 'raw-step';
  /** Active grouping tab shared by the Hierarchy panel and Ribbon. */
  hierarchyMode: HierarchyMode;
  /** One-shot reveal of a presentation-layer header from the inspector (#9273). */
  pendingPresentationLayerReveal: { nodeId: string; modelId: string; selectionRevision: number } | null;
  /** One-shot "scroll to + highlight + edit this property" request, armed by
   *  the bSDD add flow and consumed by the Properties panel. Null when idle. */
  pendingPropertyFocus: PropertyFocusTarget | null;
  pendingArtifactEditor: ArtifactEditorTarget | null;
  /** Unfinished native backup imports belong to the tab, across panel remounts. */
  pendingStandaloneArtifactImport: StandaloneArtifactLibraries | null;
  contentStorageActionBusy: boolean;
  /** The stored setting: `system` follows the operating system. */
  themePreference: ThemePreference;
  /** Derived from `themePreference` (and the system theme for `system`). */
  theme: ThemeMode;
  /** Derived: `formFactor.mode !== 'desktop'`, written only by `setFormFactor`. */
  isMobile: boolean;
  /** The classified window (#9718), from `useMobileLayoutMode`. */
  formFactor: FormFactor;
  hoverTooltipsEnabled: boolean;
  showPerformanceStats: boolean;
  navigationPreset: NavigationPreset;
  wheelZoomSensitivity: WheelZoomSensitivity; // every view's wheel zoom, saved per browser (#9507)
  visualEnhancementsEnabled: boolean;
  /** Show exact authored swept-disk directrices for selected IFC products. */
  centrelineOverlayEnabled: boolean;
  selectedDirectrixSegment: SelectedDirectrixSegment | null;
  contactShadingQuality: ContactShadingQuality;
  contactShadingIntensity: number;
  contactShadingRadius: number;
  separationLinesEnabled: boolean;
  separationLinesQuality: SeparationLinesQuality;
  separationLinesIntensity: number;
  separationLinesRadius: number;
  /** Ribbon collapsed to its tab strip (Office-style double-click). */
  ribbonCollapsed: boolean;
  /**
   * Ribbon tab showing in the band. Lives in the store, not the component,
   * so non-React drivers (walkthrough, command palette) can open a tab;
   * deliberately NOT persisted, so every session still starts on Home.
   */
  ribbonTab: RibbonTabId;
  /**
   * Ribbon tabs follow the working context: a selection opens Elements,
   * edit mode opens Author, an empty scene opens File, and dropping the
   * context returns the user to the tab they came from. Persisted opt-out.
   */
  ribbonContextualTabs: boolean;

  // Actions
  setLeftPanelCollapsed: (collapsed: boolean) => void;
  setBottomPanelHeight: (height: number) => void;
  setShowSelectionOrigin: (show: boolean) => void;
  notePlanFitted: () => void;
  requestPlanExport: (format: 'pdf' | 'svg' | 'dxf' | null) => void;
  /** Enter the room-outline mode for one room. */
  beginRoomShapeEdit: (modelId: string, expressId: number) => void;
  /** Leave it — from the tick, from Enter, or when the selection moves on. */
  endRoomShapeEdit: () => void;
  /** Ask the open editor to commit. It ends the mode itself once written. */
  requestRoomShapeCommit: () => void;
  setRightPanelCollapsed: (collapsed: boolean) => void;
  setStartFoldLifted: (lifted: { left: boolean; right: boolean }) => void;
  setActiveTool: (tool: string, via?: import('@/lib/analytics-ui-events').ToolChangeVia) => void; // via: see withToolTelemetry (#5618)
  setEditEnabled: (enabled: boolean) => void;
  toggleEditEnabled: () => void;
  setPropertiesActiveTab: (tab: 'properties' | 'quantities' | 'bsdd' | 'raw-step') => void;
  setHierarchyMode: (mode: HierarchyMode) => void;
  /** Arm (or clear, with null) the one-shot property-focus request. */
  setPendingPropertyFocus: (focus: PropertyFocusTarget | null) => void;
  setPendingArtifactEditor: (target: ArtifactEditorTarget | null) => void;
  setTheme: (preference: ThemePreference) => void;
  toggleTheme: () => void;
  /** The system theme changed; re-resolve when the preference follows it. */
  syncSystemTheme: (prefersDark: boolean) => void;
  setFormFactor: (formFactor: FormFactor) => void;
  toggleHoverTooltips: () => void;
  setShowPerformanceStats: (enabled: boolean) => void;
  setNavigationPreset: (preset: NavigationPreset) => void;
  setWheelZoomSensitivity: (sensitivity: WheelZoomSensitivity) => void;
  setVisualEnhancementsEnabled: (enabled: boolean) => void;
  setCentrelineOverlayEnabled: (enabled: boolean) => void;
  setSelectedDirectrixSegment: (segment: SelectedDirectrixSegment | null) => void;
  setContactShadingQuality: (quality: ContactShadingQuality) => void;
  setContactShadingIntensity: (intensity: number) => void;
  setContactShadingRadius: (radius: number) => void;
  setSeparationLinesEnabled: (enabled: boolean) => void;
  setSeparationLinesQuality: (quality: SeparationLinesQuality) => void;
  setSeparationLinesIntensity: (intensity: number) => void;
  setSeparationLinesRadius: (radius: number) => void;
  /** Collapse/expand the ribbon band and persist the choice. */
  setRibbonCollapsed: (collapsed: boolean) => void;
  /** Open a ribbon tab (session-local). */
  setRibbonTab: (tab: RibbonTabId) => void;
  /** Turn contextual tab following on/off and persist the choice. */
  setRibbonContextualTabs: (enabled: boolean) => void;

  /**
   * When true, `AnonymizedExportDialog` should auto-open. Set by the entity
   * context menu ("Export anonymized…") and the Command Palette
   * (`export:anonymized`) — the two entry points that are not the export
   * toolbar dropdown itself. Consumed once then cleared by the dialog
   * (mirrors `flavorDialogRequested`, `extensionsSlice.ts`).
   */
  anonymizedExportRequested: boolean;
  setAnonymizedExportRequested: (requested: boolean) => void;
}

export const createUISlice: StateCreator<UISlice & UICrossSliceState, [], [], UISlice> = (set, get) => ({
  ...geometryLoadSettingsInitialState,
  ...createGeometryLoadSettings(set, get, () => hasLoadedModel(get())),
  // Initial state
  // Fork state.
  changesReviewRequests: 0,
  requestChangesReview: () => set((state) => ({
    changesReviewRequests: state.changesReviewRequests + 1,
  })),
  planFocusRequest: null,
  requestPlanFocus: (globalId, point) => set((state) => ({
    planFocusRequest: { globalId, point, seq: (state.planFocusRequest?.seq ?? 0) + 1 },
  })),
  requestPlanFit: () => set((state) => ({
    planFocusRequest: { globalId: 0, fit: true, seq: (state.planFocusRequest?.seq ?? 0) + 1 },
  })),
  requestPlanZoom: (zoom) => set((state) => ({
    planFocusRequest: { globalId: 0, zoom, seq: (state.planFocusRequest?.seq ?? 0) + 1 },
  })),
  bottomPanelHeight: 300,
  showSelectionOrigin: false,
  planFitVersion: 0,
  planExportRequested: null,
  roomShapeEditKey: null,
  roomShapeCommitTick: 0,
  leftPanelCollapsed: false,
  rightPanelCollapsed: false,
  startFoldLifted: { left: false, right: false },
  activeTool: UI_DEFAULTS.ACTIVE_TOOL,
  pointerInput: initialPointerInput(),
  setPointerInput: (input) => { if (get().pointerInput !== input) set({ pointerInput: input }); },
  editEnabled: false,
  propertiesActiveTab: 'properties',
  hierarchyMode: getInitialHierarchyMode(),
  pendingPresentationLayerReveal: null,
  pendingPropertyFocus: null,
  pendingArtifactEditor: null,
  pendingStandaloneArtifactImport: null,
  contentStorageActionBusy: false,
  themePreference: UI_DEFAULTS.THEME_PREFERENCE,
  theme: resolveTheme(UI_DEFAULTS.THEME_PREFERENCE, systemPrefersDark()),
  isMobile: false,
  formFactor: DESKTOP_FORM_FACTOR,
  hoverTooltipsEnabled: UI_DEFAULTS.HOVER_TOOLTIPS_ENABLED,
  showPerformanceStats: initialShowPerformanceStats(),
  navigationPreset: getInitialNavigationPreset(),
  wheelZoomSensitivity: getInitialWheelZoomSensitivity(),
  visualEnhancementsEnabled: UI_DEFAULTS.VISUAL_ENHANCEMENTS_ENABLED,
  centrelineOverlayEnabled: false,
  selectedDirectrixSegment: null,
  contactShadingQuality: UI_DEFAULTS.CONTACT_SHADING_QUALITY,
  contactShadingIntensity: UI_DEFAULTS.CONTACT_SHADING_INTENSITY,
  contactShadingRadius: UI_DEFAULTS.CONTACT_SHADING_RADIUS,
  separationLinesEnabled: UI_DEFAULTS.SEPARATION_LINES_ENABLED,
  separationLinesQuality: UI_DEFAULTS.SEPARATION_LINES_QUALITY,
  separationLinesIntensity: UI_DEFAULTS.SEPARATION_LINES_INTENSITY,
  separationLinesRadius: UI_DEFAULTS.SEPARATION_LINES_RADIUS,
  ribbonCollapsed: UI_DEFAULTS.RIBBON_COLLAPSED,
  ribbonTab: UI_DEFAULTS.RIBBON_TAB,
  ribbonContextualTabs: UI_DEFAULTS.RIBBON_CONTEXTUAL_TABS,
  anonymizedExportRequested: false,

  // Actions
  setLeftPanelCollapsed: (leftPanelCollapsed) => set({ leftPanelCollapsed }),
  setRightPanelCollapsed: (rightPanelCollapsed) => set({ rightPanelCollapsed }),
  setBottomPanelHeight: (bottomPanelHeight) => set({ bottomPanelHeight }),
  setShowSelectionOrigin: (showSelectionOrigin) => set({ showSelectionOrigin }),
  notePlanFitted: () => set((state) => ({ planFitVersion: state.planFitVersion + 1 })),
  requestPlanExport: (planExportRequested) => set({ planExportRequested }),
  beginRoomShapeEdit: (modelId, expressId) => set({
    roomShapeEditKey: `${modelId}:${expressId}`,
  }),
  endRoomShapeEdit: () => set({ roomShapeEditKey: null }),
  requestRoomShapeCommit: () => set((state) => ({
    roomShapeCommitTick: state.roomShapeCommitTick + 1,
  })),
  setStartFoldLifted: (startFoldLifted) => set({ startFoldLifted }),
  setActiveTool: (activeTool) => {
    // Authoring tools require edit mode; entering one flips the global
    // toggle on so the rest of the UI (Properties panel, future
    // manipulators) stays in sync — read-only tools leave it alone.
    //
    // Leaving 'measure' must discard any in-progress gesture — MeasureOverlay
    // only mounts while activeTool === 'measure' (ToolOverlays.tsx), so this
    // is the one place a stray drag/polyline sequence could be left stranded.
    // Entering it resets too, so a press begun in another tool places no
    // Measure point on release (#8786).
    // Routed through measurementSlice's resetMeasureGesture, the one place that knows
    // what "in-progress gesture" means (see measurementSlice.ts's measureMode doc).
    const crossingMeasure = (get().activeTool === 'measure') !== (activeTool === 'measure');
    // A host may switch a tool off (lib/features). Measuring snaps to meshes; a retained model's are shape-only (#7955 M2).
    const { models } = get();
    const unboundedReadOnly = Boolean(models && hasUnboundedStreamingModel(models));
    if (!isToolAvailable(activeTool) || (activeTool === 'measure' && (unboundedReadOnly || Boolean(models && hasRetainedShapeOnlyModel(models))))) return;
    if (AUTHORING_TOOLS.has(activeTool)) {
      if (unboundedReadOnly) return;
      // Collab role gate: in a shared session only editor/admin may
      // unlock authoring. Viewers/commenters can still pick read-only
      // tools, so we only block the authoring branch.
      const cross = get() as unknown as WorkspaceCrossSlice;
      if (cross.canCollabEdit && !cross.canCollabEdit()) return;
      if (crossingMeasure) (get() as unknown as { resetMeasureGesture?: () => void }).resetMeasureGesture?.();
      // Authoring happens in the Model workspace; no editable model, no tool.
      if (cross.workspaceMode !== 'model' && cross.enterModelWorkspace && !cross.enterModelWorkspace()) return;
      set({ activeTool, editEnabled: true });
      return;
    }
    if (crossingMeasure) (get() as unknown as { resetMeasureGesture?: () => void }).resetMeasureGesture?.();
    set({ activeTool });
  },
  setEditEnabled: (editEnabled) => {
    // Data edits no longer need this flag (#9296). Turning edit mode on is
    // for geometry and authoring, so it enters Model, which keeps the flag in
    // step; the bare flag is for a UISlice composed without the session slice.
    const cross = get() as unknown as WorkspaceCrossSlice;
    if (editEnabled) {
      const { models } = get();
      if ((models && hasUnboundedStreamingModel(models)) || (cross.canCollabEdit && !cross.canCollabEdit())) return;
      if (cross.enterModelWorkspace) cross.enterModelWorkspace();
      else set({ editEnabled: true });
      return;
    }
    if (cross.workspaceMode === 'model' && cross.exitModelWorkspace) {
      cross.exitModelWorkspace();
      return;
    }
    // Flipping edit mode off must clear every authoring sub-state that
    // depends on it — otherwise the viewer ends up "not in edit mode" but
    // still carrying a georef draft or a half-drawn slab polygon.
    set((s) => ({
      editEnabled: false,
      activeTool: AUTHORING_TOOLS.has(s.activeTool) ? 'select' : s.activeTool,
      cesiumPlacementEditMode: false,
      cesiumPlacementDraftModelId: null,
      cesiumPlacementDraft: null,
    }));
  },
  toggleEditEnabled: () => {
    const cross = get() as unknown as WorkspaceCrossSlice;
    if (cross.workspaceMode === 'model') cross.exitModelWorkspace?.();
    else if (cross.enterModelWorkspace) cross.enterModelWorkspace();
    else get().setEditEnabled(!get().editEnabled);
  },

  setPropertiesActiveTab: (propertiesActiveTab) => set({ propertiesActiveTab }),

  setHierarchyMode: (mode) => {
    set({ hierarchyMode: mode, ...(mode !== 'presentation-layers' ? { pendingPresentationLayerReveal: null } : {}) });
    persistHierarchyMode(mode);
  },

  setPendingPropertyFocus: (pendingPropertyFocus) => set({ pendingPropertyFocus }),
  setPendingArtifactEditor: (pendingArtifactEditor) => set({ pendingArtifactEditor }),

  setTheme: (themePreference) => {
    const theme = resolveTheme(themePreference);
    applyThemeClasses(theme);
    persistThemePreference(themePreference);
    set({ themePreference, theme });
  },

  toggleTheme: () => {
    get().setTheme(get().theme === 'dark' ? 'light' : 'dark');
  },

  syncSystemTheme: (prefersDark) => {
    if (get().themePreference !== 'system') return;
    const theme = resolveTheme('system', prefersDark);
    if (theme === get().theme) return;
    applyThemeClasses(theme);
    set({ theme });
  },

  setFormFactor: (formFactor) => set({ formFactor, isMobile: formFactor.mode !== 'desktop' }),
  toggleHoverTooltips: () => set((state) => ({ hoverTooltipsEnabled: !state.hoverTooltipsEnabled })),
  setShowPerformanceStats: (showPerformanceStats) => {
    persistShowPerformanceStats(showPerformanceStats);
    set({ showPerformanceStats });
  },
  setNavigationPreset: (navigationPreset) => {
    persistNavigationPreset(navigationPreset);
    set({ navigationPreset });
  },
  setWheelZoomSensitivity: (wheelZoomSensitivity) => {
    persistWheelZoomSensitivity(wheelZoomSensitivity);
    set({ wheelZoomSensitivity });
  },
  setVisualEnhancementsEnabled: (visualEnhancementsEnabled) => set({ visualEnhancementsEnabled }),
  setCentrelineOverlayEnabled: (centrelineOverlayEnabled) => set({ centrelineOverlayEnabled }),
  setSelectedDirectrixSegment: (selectedDirectrixSegment) => set({ selectedDirectrixSegment }),
  setContactShadingQuality: (contactShadingQuality) => set({ contactShadingQuality }),
  setContactShadingIntensity: (contactShadingIntensity) => set({ contactShadingIntensity }),
  setContactShadingRadius: (contactShadingRadius) => set({ contactShadingRadius }),
  setSeparationLinesEnabled: (separationLinesEnabled) => set({ separationLinesEnabled }),
  setSeparationLinesQuality: (separationLinesQuality) => set({ separationLinesQuality }),
  setSeparationLinesIntensity: (separationLinesIntensity) => set({ separationLinesIntensity }),
  setSeparationLinesRadius: (separationLinesRadius) => set({ separationLinesRadius }),

  setRibbonCollapsed: (ribbonCollapsed) => {
    try {
      localStorage.setItem(RIBBON_COLLAPSED_STORAGE_KEY, String(ribbonCollapsed));
    } catch (err) {
      console.warn('[ribbon-collapsed] persist failed; in-memory only', err);
    }
    set({ ribbonCollapsed });
  },

  setRibbonTab: (ribbonTab) => set({ ribbonTab }),

  setRibbonContextualTabs: (ribbonContextualTabs) => {
    try {
      localStorage.setItem(RIBBON_CONTEXTUAL_TABS_STORAGE_KEY, String(ribbonContextualTabs));
    } catch (err) {
      console.warn('[ribbon-contextual-tabs] persist failed; in-memory only', err);
    }
    set({ ribbonContextualTabs });
  },

  setAnonymizedExportRequested: (anonymizedExportRequested) => set({ anonymizedExportRequested: anonymizedExportRequested && !hasUnboundedStreamingModel(get().models) }),
});
