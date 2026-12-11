import type { Line, PenColorName, PenName } from "rmscene-ts";

export type Point2D = readonly [number, number];
export type Stroke2D = readonly Point2D[];
export type CheckboxMarkKind = "filled" | "outline" | "x";
export type HighlightTone = "green" | "yellow";

export interface IRenderPageOptions {
  readonly format?: "markdown" | "diagram";
  readonly loadDiagram?: (path: string) => string;
}

export interface IGlyphDef {
  readonly advance: number;
  readonly strokes: readonly Stroke2D[];
}

export interface IHandStyle {
  readonly capHeight: number;
  readonly smallCapRatio: number;
  readonly lineHeight: number;
  readonly tracking: number;
  readonly wordSpace: number;
  readonly baseSlantDeg: number;
  readonly slantJitterDeg: number;
  readonly barTiltDeg: number;
  readonly scaleJitter: number;
  readonly bowAmount: number;
  readonly overshoot: number;
  readonly baselineDrift: number;
  readonly tool: PenName;
  readonly color: PenColorName;
  readonly thickness: number;
}

export interface IRenderTextOptions {
  readonly seed?: number;
  readonly isAllCaps?: boolean;
}

export interface IRenderTextResult {
  readonly lines: readonly Line[];
  readonly endY: number;
}

export interface ILineSketchOptions {
  readonly overshootPx?: number;
  readonly bowScale?: number;
  readonly hasDoublePass?: boolean;
}

export interface IBoxOptions {
  readonly sublabel?: string;
  readonly hasHatchShadow?: boolean;
  readonly hasDoublePass?: boolean;
}

export interface IArrowOptions {
  readonly isDashed?: boolean;
  readonly headSize?: number;
}

export interface ILayerSpec {
  readonly name: string;
  readonly lines: readonly Line[];
}

export interface IMergeLayerOptions {
  readonly layerName: string;
  readonly lines: readonly Line[];
  readonly authorUuid?: string;
}
