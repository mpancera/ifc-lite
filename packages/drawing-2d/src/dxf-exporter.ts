/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Writes a Drawing2D and its reference underlays as DXF R12 (AC1009).
 * Coordinates stay in drawing metres after the sheet flips, then pass
 * through the caller's coordinateTransform. R12 carries the units and
 * optional CRS in a 999 comment instead of an $INSUNITS header.
 */

import { styleCategoryOf, type Drawing2D, type DrawingLine, type DrawingPolygon, type LineCategory, type Point2D } from './types.js';
import { getLineStyle, getHatchPattern } from './styles.js';
import { dxfSheetFlips } from './svg-transform.js';
import { writeLevelMarkers } from './dxf-level-markers.js';
export { dxfPaperAxes } from './dxf/paper-axes.js';
import { applyDxfPlacement } from './dxf/types.js';
import { dxfTextLineOffset } from './dxf/text-layout.js';
import { DEFAULT_DXF_PLACEMENT, type DxfPlacement, type DxfUnderlay } from './dxf/types.js';
import { DxfWriter, type DxfLinetype } from './dxf/writer.js';
import { writeAnnotationFills, writeAnnotationTexts } from './dxf-annotations.js';
import { drawingDxfColor, type DrawingDxfColor } from './dxf/pens.js';
import { cutLineKeys, ringIsDrawn } from './dxf/coincident.js';
import { withoutSymbolizedBodies } from './symbols/symbolized-bodies.js';
import { cutOutlineRuns } from './cut-join-style.js';
import { writeGridSymbols } from './dxf-grid-symbols.js';

export interface DXFExportOptions {
  /** Use the ISO 128 pen colours for CTB plotting. Defaults to the drawing colours. */
  plotPenColors?: boolean;
  /** Include lines whose `visibility === 'hidden'` (default true, matching SVG). */
  showHiddenLines?: boolean;
  /** Include cut-polygon boundaries (hatch regions, represented as closed POLYLINE boundaries — see module docs). Default true. */
  showHatching?: boolean;
  /** DXF reference underlays composited alongside the drawing (issue #1782 parity). */
  underlays?: DXFUnderlayOptions[];
  /**
   * Applied to every emitted point (drawing geometry and underlays alike)
   * as the very last step before it reaches the writer. Identity by
   * default. The viewer uses this to re-derive true world/map coordinates
   * for a plan-view export — see `apps/viewer/src/hooks/dxfExportGeoref.ts`.
   */
  coordinateTransform?: (p: Point2D) => Point2D;
  /**
   * `999` comment written at the top of the file (R12 has no `$INSUNITS`
   * to state the unit instead — see `dxf/writer.ts`). Defaults to a
   * generic "units: metres" note; pass one naming the `IfcProjectedCRS`
   * for a georeferenced export.
   */
  metadataComment?: string;
  /**
   * Extra polyline layers drawn on top of the drawing, each on its own DXF
   * layer (e.g. the viewer's traced scan outline, #6871). Points are in
   * drawing space and go through `coordinateTransform` like everything else.
   */
  polylineLayers?: DXFPolylineLayer[];
  /**
   * Extra single-line TEXT layers drawn on top of everything else (e.g. the
   * viewer's dimension values). Positions are in drawing space and go
   * through `coordinateTransform`; see {@link DXFText} for the angle.
   */
  textLayers?: DXFTextLayer[];
  /** Shared dimension graphics in drawing metres; invalid graphics are omitted. */
  dimensions?: readonly {
    lines: readonly (readonly [Point2D, Point2D])[];
    ticks: readonly (readonly [Point2D, Point2D])[];
    text: { at: Point2D; angle: number; heightM: number; value: string };
    /** Write the text only, for a line the drawing already carries. */
    labelOnly?: boolean;
  }[];
  /**
   * The plan overlays: room and door text, opening symbols, device marks,
   * room outlines.
   *
   * The SVG export has carried these since #50; DXF did not, so a plan handed
   * on as DXF arrived with walls and no writing on them. They are an option
   * rather than read off the drawing because they are DERIVED — the viewer
   * computes them per storey, and the drawing itself knows nothing about them.
   */
  plan?: DXFPlanOverlays;
}

/** Shared by every dimension writer and omission preflight. */
export function isDxfDimensionExportable(dimension: NonNullable<DXFExportOptions['dimensions']>[number]): boolean {
  const baseline = dimension.lines[0];
  if (!baseline) return false;
  const length = Math.hypot(baseline[1].x - baseline[0].x, baseline[1].y - baseline[0].y);
  return Number.isFinite(length) && length > 0
    && Number.isFinite(dimension.text.heightM) && dimension.text.heightM > 0
    && Number.isFinite(dimension.text.angle)
    && [dimension.text.at, ...dimension.lines.flat(), ...dimension.ticks.flat()]
      .every(p => Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** One single-line TEXT entity of a {@link DXFTextLayer}. */
export interface DXFText {
  /** Alignment point, in drawing space. */
  position: Point2D;
  text: string;
  /** Text height in output units (metres). */
  height: number;
  /**
   * Baseline direction in drawing space (default +x). The written angle is
   * measured after `coordinateTransform`, so text keeps its direction
   * through a flip or rotation of the output frame.
   */
  direction?: Point2D;
  /** Turn the text half a turn when it would otherwise read upside down in the output frame (y up). Default false. */
  keepUpright?: boolean;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'baseline' | 'bottom' | 'middle' | 'top';
  /** CSS colour of this entity when it differs from its layer's. */
  color?: string;
}

/** One named layer of TEXT entities to embed. */
export interface DXFTextLayer {
  /** DXF layer name (R12: letters, digits, `-`, `_`, `$`). */
  name: string;
  /** CSS colour mapped to the nearest ACI colour by the writer. */
  color: string;
  texts: readonly DXFText[];
}

/** One named layer of polylines to embed. */
export interface DXFPolylineLayer {
  /** DXF layer name (R12: letters, digits, `-`, `_`, `$`). */
  name: string;
  /** CSS colour mapped to the nearest ACI colour by the writer. */
  color: string;
  polylines: readonly (readonly Point2D[])[];
  /** Close every polyline back to its first point. Default true. */
  closed?: boolean;
  /** Per-polyline CSS colour (by index) overriding the layer's. */
  colors?: readonly (string | undefined)[];
  dashed?: boolean; // DASHED layer linetype, default CONTINUOUS
}

/** A room outline, with the two facts a plan reader wants about it. */
export interface DXFRoomPolygon {
  readonly outline: readonly Point2D[];
  /** Room number — `Name` on the IfcSpace. */
  readonly number?: string;
  /** Room designation — `LongName` on the IfcSpace. */
  readonly name?: string;
}

/** One line of plan text, already positioned in drawing coordinates. */
export interface DXFPlanText {
  readonly position: Point2D;
  readonly text: string;
  /** Cap height in drawing units. */
  readonly height: number;
}

/**
 * One placed device: a symbol CAD can count, not a shape that looks like one.
 *
 * Written as a BLOCK defined once per family and an INSERT per occurrence,
 * carrying its number and class as attributes. That is what makes a
 * fire-detection plan workable on the other side: a schedule can count the
 * smoke detectors, a replacement can be swapped in every placement at once,
 * and the number on the drawing is the number in the model. The same shapes as
 * loose segments are a picture of a plan.
 */
export interface DXFDeviceSymbol {
  readonly position: Point2D;
  /**
   * The symbol family — one block is defined per distinct value.
   *
   * Not per occurrence: two smoke detectors are the same symbol, and a file
   * with one block per device defeats the point of having blocks.
   */
  readonly family: string;
  /** Unit-square geometry, scaled and placed by the writer. */
  readonly paths: readonly (readonly Point2D[])[];
  /** Half the drawn size in drawing units — a mark is sized in paper mm. */
  readonly half: number;
  /** Its IFC class, for a schedule to group by. */
  readonly ifcType?: string;
  /**
   * What the device carries ON THE DRAWING, printed beside the symbol.
   *
   * The short one — a Meldergruppe's own designation. Absent until one is
   * given, and then nothing is drawn: a blank field beside every symbol reads
   * as data that went missing.
   */
  readonly tag?: string;
  /**
   * The full assigned identifier, carried and not drawn.
   *
   * Unique and long — a path rather than a number. Exactly what a schedule
   * wants to join on, and exactly what would bury a plan if printed beside
   * every symbol, which is why it is a separate field from `tag`.
   */
  readonly assetIdentifier?: string;
  /** What the model calls it. */
  readonly name?: string;
}

export interface DXFPlanOverlays {
  /** Room and door labels, one entry per LINE of text. */
  readonly labels?: readonly DXFPlanText[];
  /** Opening symbols, as loose segments — they belong to the wall, not to a
   *  countable thing, so a block would claim more than is true. */
  readonly symbolLines?: readonly { readonly start: Point2D; readonly end: Point2D }[];
  /** Room outlines, carrying number and name as XDATA. */
  readonly rooms?: readonly DXFRoomPolygon[];
  /** Placed devices, as blocks with attributes. */
  readonly devices?: readonly DXFDeviceSymbol[];
}

/** One DXF reference underlay to embed (mirrors `SVGUnderlayOptions`). */
export interface DXFUnderlayOptions {
  underlay: DxfUnderlay;
  /** Placement in drawing space; identity when omitted. */
  placement?: DxfPlacement;
  /** Per-layer visibility override; falls back to the DXF layer's own state. */
  layerVisibility?: Record<string, boolean>;
}

const CATEGORY_LAYER: Record<LineCategory, string> = {
  cut: 'IFC-CUT',
  projection: 'IFC-PROJECTION',
  hidden: 'IFC-HIDDEN',
  silhouette: 'IFC-SILHOUETTE',
  crease: 'IFC-CREASE',
  boundary: 'IFC-BOUNDARY',
  annotation: 'IFC-ANNOTATION',
};
const FILL_LAYER = 'IFC-FILL';

/** Builds a DXF document from a `Drawing2D`, mirroring `SVGExporter`. */
/** Layer + APPID names for the plan overlays. */
const ROOM_LAYER = 'IFCLITE-RAUM';
const ROOM_COLOR = '#00A0A0';
const SYMBOL_LAYER = 'IFCLITE-SYMBOL';
const SYMBOL_COLOR = '#404040';
const LABEL_LAYER = 'IFCLITE-TEXT';
const LABEL_COLOR = '#000000';
/**
 * The application name the room XDATA hangs under.
 *
 * One name for the tool rather than one per field: a reader looking for
 * "who wrote this" wants the producer, and the two strings are positional
 * (number, then designation) under it.
 */
const ROOM_APPID = 'IFCLITE';
/** Devices get their own layer: it is the first thing an installer turns on. */
const DEVICE_LAYER = 'BM-GERAETE';
const DEVICE_COLOR = '#e11d48';
/** Registered application for the device XDATA — see DXFDeviceSymbol. */
const DEVICE_APPID = 'IFCLITE_DEVICE';

export class DXFExporter {
  export(source: Drawing2D, options: DXFExportOptions = {}): string {
    const drawing = withoutSymbolizedBodies(source); // a door symbol stands in for its body
    const {
      plotPenColors = false,
      showHiddenLines = true,
      showHatching = true,
      underlays = [],
      coordinateTransform = (p: Point2D) => p,
      metadataComment,
      plan,
      polylineLayers = [],
      textLayers = [],
      dimensions = [],
    } = options;

    const color = drawingDxfColor(plotPenColors);
    const writer = new DxfWriter({ headerComment: metadataComment });
    // Written the way `exportToSVG` reads (#12563): `x` sections from +X, plans
    // north-up (drawing Y is render z, IFC south; DXF is Y-up). The flip runs
    // first, so `coordinateTransform` gets flipped points and must not flip again.
    const { flipX, flipY } = dxfSheetFlips(drawing.config.plane);
    const map = (p: Point2D): Point2D => coordinateTransform(flipX || flipY ? { x: flipX ? -p.x : p.x, y: flipY ? -p.y : p.y } : p);

    // Layer per line category, DASHED linetype for the hidden layer only —
    // matches how SVGExporter groups its <g> layers. Lines whose
    // `visibility` is 'hidden' are routed onto the hidden layer regardless
    // of category — see writeLine.
    const categoryLayers = new Map<LineCategory, string>();
    for (const [category, name] of Object.entries(CATEGORY_LAYER) as [LineCategory, string][]) {
      const linetype: DxfLinetype = category === 'hidden' ? 'DASHED' : 'CONTINUOUS';
      const style = getLineStyle(category);
      categoryLayers.set(category, writer.layer(name, color(style.color, style.weight), linetype));
    }
    const fillLayer = writer.layer(FILL_LAYER, color('#666666', getHatchPattern('default').lineWeight));
    // Skip hatch boundaries already drawn by IFC-CUT lines (#12666).
    if (showHatching && drawing.cutPolygons.length > 0) {
      const cutEdges = cutLineKeys(drawing.lines, map);
      for (const polygon of drawing.cutPolygons) {
        this.writePolygonBoundary(writer, polygon, fillLayer, map, cutEdges, color);
      }
    }

    writeAnnotationFills(writer, drawing.annotationFills, map);
    // Underlays beneath the drawing lines (SVGExporter renders them first too).
    for (const underlayOptions of underlays) {
      this.writeUnderlay(writer, underlayOptions, map);
    }

    for (const line of drawing.lines) {
      if (!showHiddenLines && line.visibility === 'hidden') continue;
      this.writeLine(writer, line, categoryLayers, map, color);
    }

    // Door swings and window symbols that stand in for cut bodies (#10932), and stair arrows (#12694).
    if (drawing.planSymbols?.length) {
      const symbolLayer = writer.layer('IFC-SYMBOLS', color('#000000', getLineStyle('projection').weight));
      for (const symbol of drawing.planSymbols) {
        for (const { start, end } of symbol.lines) writer.addLine(map(start), map(end), symbolLayer);
      }
    }

    writeAnnotationTexts(writer, drawing.annotationTexts, map, writeText);
    writeGridSymbols(writer, drawing.gridSymbols ?? [], map, color('#000000', getLineStyle('projection').weight));

    writeLevelMarkers(writer, drawing.levelMarkers, map, (text, layer) => writeText(writer, text, layer, map));
    for (const extra of polylineLayers) {
      const layer = writer.layer(extra.name, extra.color, extra.dashed ? 'DASHED' : 'CONTINUOUS');
      extra.polylines.forEach((polyline, i) => writer.addPolyline(polyline.map(map), layer, extra.closed ?? true, extra.colors?.[i]));
    }

    for (const extra of textLayers) {
      const layer = writer.layer(extra.name, extra.color);
      for (const text of extra.texts) writeText(writer, text, layer, map);
    }

    for (const dimension of dimensions) {
      if (!isDxfDimensionExportable(dimension)) continue;
      const layer = writer.layer('IFC-DIMENSIONS', color('#000000', getLineStyle('annotation').weight));
      if (!dimension.labelOnly) for (const [a, b] of [...dimension.lines, ...dimension.ticks]) writer.addLine(map(a), map(b), layer);
      const text = dimension.text;
      writeText(writer, {
        position: text.at, text: text.value, height: text.heightM,
        direction: { x: Math.cos(text.angle), y: Math.sin(text.angle) },
        keepUpright: true, hAlign: 'center', vAlign: 'middle',
      }, layer, map);
    }

    if (plan) this.writePlanOverlays(writer, plan, map);

    return writer.toString();
  }

  /**
   * The plan overlays, each on its own layer.
   *
   * Separate layers because that is the one thing every CAD user does with a
   * received drawing: turn parts of it off. Room outlines, writing and
   * symbols are three different decisions.
   */
  private writePlanOverlays(
    writer: DxfWriter,
    plan: DXFPlanOverlays,
    map: (p: Point2D) => Point2D,
  ): void {
    const rooms = plan.rooms ?? [];
    if (rooms.length > 0) {
      const layer = writer.layer(ROOM_LAYER, ROOM_COLOR);
      for (const room of rooms) {
        if (room.outline.length < 3) continue;
        const number = (room.number ?? '').trim();
        const name = (room.name ?? '').trim();
        // XDATA only where there is something to say. An APPID declared for
        // a file whose rooms are all nameless would be a table entry that
        // points at nothing.
        const xdata = number || name
          ? { appId: ROOM_APPID, strings: [number, name] }
          : undefined;
        writer.addPolyline(room.outline.map(map), layer, true, undefined, xdata);
      }
    }

    const symbolLines = plan.symbolLines ?? [];
    if (symbolLines.length > 0) {
      const layer = writer.layer(SYMBOL_LAYER, SYMBOL_COLOR);
      for (const line of symbolLines) {
        writer.addLine(map(line.start), map(line.end), layer);
      }
    }

    const devices = plan.devices ?? [];
    if (devices.length > 0) {
      const layer = writer.layer(DEVICE_LAYER, DEVICE_COLOR);
      for (const device of devices) {
        // One block per family, defined on first sight. `defineBlock` keeps
        // the first definition, so this needs no bookkeeping here.
        const blockName = writer.defineBlock(`BM-${device.family}`, {
          lines: [],
          // The mark's own unit shape, scaled to the drawn size. The INSERT
          // then places it at scale 1 rather than carrying the size, so a
          // reader that ignores INSERT scaling still gets the right symbol.
          polylines: device.paths
            .filter((path) => path.length >= 2)
            .map((path) => path.map((p) => ({
              x: p.x * device.half * 2,
              y: p.y * device.half * 2,
            }))),
          // The number is the one thing printed: an installer reads it off the
          // plan, calls it out and signs against it. Name and class are carried
          // invisibly — a schedule reads an attribute either way, and a plan
          // with every device's full name beside it is one nobody can read.
          attributes: [
            { tag: 'NUMMER', offset: { x: device.half * 1.4, y: device.half * 0.6 }, height: device.half * 1.2 },
            { tag: 'KENNUNG', offset: { x: 0, y: 0 }, height: device.half, invisible: true },
            { tag: 'NAME', offset: { x: 0, y: 0 }, height: device.half, invisible: true },
            { tag: 'IFCTYP', offset: { x: 0, y: 0 }, height: device.half, invisible: true },
          ],
        });
        writer.addInsert(blockName, device.position, layer, {
          values: {
            NUMMER: device.tag ?? '',
            KENNUNG: device.assetIdentifier ?? '',
            NAME: device.name ?? '',
            IFCTYP: device.ifcType ?? '',
          },
          // XDATA as well as attributes: attributes are what a CAD schedule
          // reads, XDATA is what survives a round trip through a reader that
          // drops attributes it was not expecting. Cheap, and they disagree
          // about nothing.
          // Number first: it is what a reader looks for, and XDATA is an
          // ordered list rather than named fields.
          // Identifier first: it is the field a reader joins on, and XDATA is
          // an ordered list rather than named fields.
          xdata: device.assetIdentifier || device.tag || device.ifcType
            ? {
              appId: DEVICE_APPID,
              strings: [
                device.assetIdentifier ?? '', device.tag ?? '',
                device.name ?? '', device.ifcType ?? '',
              ],
            }
            : undefined,
        });
      }
    }

    const labels = plan.labels ?? [];
    if (labels.length > 0) {
      const layer = writer.layer(LABEL_LAYER, LABEL_COLOR);
      for (const label of labels) {
        // Centred, matching where the viewer anchors a room stamp.
        writer.addText(map(label.position), label.text, label.height, layer, {
          hAlign: 'center', vAlign: 'middle',
        });
      }
    }
  }

  private writeLine(
    writer: DxfWriter,
    line: DrawingLine,
    categoryLayers: Map<LineCategory, string>,
    map: (p: Point2D) => Point2D,
    color: DrawingDxfColor,
  ): void {
    // Visibility wins so occluded projection edges use the dashed layer (#1871).
    const styleCategory = styleCategoryOf(line);
    const layer = categoryLayers.get(styleCategory);
    if (!layer) return;
    const start = map(line.line.start);
    const end = map(line.line.end);
    const style = getLineStyle(styleCategory, line.ifcType);
    writer.addLine(start, end, layer, color(style.color, style.weight));
  }

  private writePolygonBoundary(
    writer: DxfWriter,
    polygon: DrawingPolygon,
    layer: string,
    map: (p: Point2D) => Point2D,
    cutEdges: ReadonlySet<string>,
    color: DrawingDxfColor,
  ): void {
    const pattern = getHatchPattern(polygon.ifcType);
    if (pattern.type === 'none') return;
    const stroke = color(pattern.strokeColor, pattern.lineWeight);
    // A polygon joined with a like cut (`cutOutlineRuns`) is bounded only where it outlines the joined region.
    for (const { points, closed } of cutOutlineRuns(polygon)) {
      const mapped = points.map(map);
      if (ringIsDrawn(mapped, cutEdges, closed)) writer.notePoints(mapped);
      else writer.addPolyline(mapped, layer, closed, stroke);
    }
  }

  private writeUnderlay(
    writer: DxfWriter,
    options: DXFUnderlayOptions,
    map: (p: Point2D) => Point2D,
  ): void {
    const { underlay, placement = DEFAULT_DXF_PLACEMENT, layerVisibility = {} } = options;
    // Underlay points are in world plan coordinates (metres, +Y north), the
    // frame `exportToSVG` reads them in: `applyDxfPlacement` is defined in
    // DRAWING space (+Y down — see `DxfPlacement`'s docs: "Offset in metres
    // (drawing space)", "counter-clockwise as seen on a plan view"), so the
    // point is negated into drawing space and placed exactly as
    // `svg-exporter.ts` and `dxfUnderlayMath.ts`'s `worldToDrawing` do. From
    // there it takes the same `map` as the drawing's own lines, sheet flips
    // included, so an underlay stays on the geometry it was traced from: on
    // a plan both come out north-up (#12563). Negating Y back here as well
    // would leave the underlay mirrored against the plan it belongs to.
    const mapPoint = (p: Point2D): Point2D => map(applyDxfPlacement({ x: p.x, y: -p.y }, placement));
    const underlayPrefix = `DXF_${underlay.name}`;

    for (const dxfLayer of underlay.layers) {
      const visible = layerVisibility[dxfLayer.name] ?? dxfLayer.visible;
      if (!visible) continue;
      const layer = writer.layer(`${underlayPrefix}_${dxfLayer.name}`, dxfLayer.color);

      for (const fill of dxfLayer.fills) {
        const outer = fill.polygon.outer.map(mapPoint);
        writer.addPolyline(outer, layer, true, fill.color);
        for (const hole of fill.polygon.holes) {
          writer.addPolyline(hole.map(mapPoint), layer, true, fill.color);
        }
      }

      for (const path of dxfLayer.paths) {
        if (path.points.length < 2) continue;
        writer.addPolyline(path.points.map(mapPoint), layer, path.closed, path.color);
      }

      for (const text of dxfLayer.texts) {
        if (!text.text.trim()) continue;
        const anchor = mapPoint(text.position);
        const tip = mapPoint({ x: text.position.x + text.dirX, y: text.position.y + text.dirY });
        const angle = (Math.atan2(tip.y - anchor.y, tip.x - anchor.x) * 180) / Math.PI;
        // Placement scales the geometry through mapPoint; the glyph height
        // must follow or labels detach from their linework (same rule as
        // SVGExporter's underlay text).
        const height = text.height * placement.scale;
        const lines = text.text.split('\n');
        const dirLength = Math.hypot(text.dirX, text.dirY) || 1;
        // Aligned stays uniform only while the output map keeps the text's aspect; a stretched
        // axis re-emits it as Fit so CAD does not scale the height with the span.
        // Across the baseline the way the lines stack (clockwise, world Y up); only |area| is used.
        const normal = mapPoint({ x: text.position.x + text.dirY, y: text.position.y - text.dirX });
        const along = Math.hypot(tip.x - anchor.x, tip.y - anchor.y) / dirLength;
        const area = Math.abs((tip.x - anchor.x) * (normal.y - anchor.y) - (tip.y - anchor.y) * (normal.x - anchor.x)) / dirLength ** 2;
        const keepsAspect = along <= 1e-12 || Math.abs(along * along - area) <= 1e-9 * Math.max(1, area);
        // Aligned/fit text: re-emit as Fit (72=5) with its second point so the CAD
        // reader (which measures real glyphs) spans the two points exactly.
        const fitTo = lines.length === 1 && text.align === 'left' && text.valign === 'baseline'
          && text.fitWidth !== undefined && Number.isFinite(text.fitWidth) && text.fitWidth > 0
          ? mapPoint({ x: text.position.x + (text.dirX / dirLength) * text.fitWidth,
            y: text.position.y + (text.dirY / dirLength) * text.fitWidth }) : undefined;
        for (let i = 0; i < lines.length; i++) {
          // Stack subsequent lines by offsetting in LOCAL space, then map:
          // the stacking direction must rotate with the text when
          // placement.rotationDeg is non-zero or coordinateTransform itself
          // rotates (georeferenced rotated grid) — exactly like
          // SVGExporter's rotate() wrapper around its tspan stack. An
          // output-space `anchor.y - offset` would shift lines straight
          // down regardless of the text's actual direction (PR #1871
          // review). "Down" across the baseline is the text direction turned
          // clockwise (local Y up), and the block offset honours the
          // vertical attachment like every other renderer.
          const offset = dxfTextLineOffset(i, lines.length, text.valign, text.height, text.lineSpacingFactor);
          const lineAnchor = offset === 0
            ? anchor
            : mapPoint({ x: text.position.x + (text.dirY / dirLength) * offset,
              y: text.position.y - (text.dirX / dirLength) * offset });
          writer.addText(
            lineAnchor,
            lines[i],
            along > 1e-12 ? text.height * area / along : height, // mapped glyph height (placement and output scale)
            layer,
            { rotationDeg: angle, hAlign: text.align, vAlign: text.valign, colorOverride: text.color,
              widthScale: keepsAspect || area <= 0 ? text.widthScale : (text.widthScale ?? 1) * along * along / area,
              fitTo, fitUniform: text.fitUniform && keepsAspect },
          );
        }
      }
    }
  }
}

function writeText(writer: DxfWriter, text: DXFText, layer: ReturnType<DxfWriter['layer']>, map: (p: Point2D) => Point2D): void {
  writer.addText(map(text.position), text.text, text.height, layer, {
    rotationDeg: outputTextAngle(text, map), hAlign: text.hAlign, vAlign: text.vAlign, colorOverride: text.color,
  });
}

/** The TEXT rotation in degrees for `text` once its baseline has gone through `map`. */
function outputTextAngle(text: DXFText, map: (p: Point2D) => Point2D): number {
  const { position: p, direction: d = { x: 1, y: 0 } } = text;
  const anchor = map(p);
  const tip = map({ x: p.x + d.x, y: p.y + d.y });
  let dx = tip.x - anchor.x;
  let dy = tip.y - anchor.y;
  // Upright in a y-up frame: reading rightwards, or bottom to top when vertical.
  if (text.keepUpright && (dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0))) {
    dx = -dx;
    dy = -dy;
  }
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  // atan2 of a vanishing vector is 0; keep -0 out of the file.
  return deg + 0;
}

/** Export a `Drawing2D` to an ASCII DXF string. */
export function exportToDXF(drawing: Drawing2D, options?: DXFExportOptions): string {
  return new DXFExporter().export(drawing, options);
}
