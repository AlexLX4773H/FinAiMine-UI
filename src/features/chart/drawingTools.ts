// The drawing tools (design 9.2): their names, icons and shortcuts, and the choices the style bar offers.
import {
  AlignJustify,
  ArrowRight,
  ArrowUpRight,
  Equal,
  Minus,
  MoveUpRight,
  Ruler,
  SeparatorVertical,
  Slash,
  Square,
  TrendingUp,
  Type,
  type LucideProps,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { DrawingLine, DrawingTool } from './engine';
import { MEASURE_OVERLAY, RECT_OVERLAY, TEXT_OVERLAY } from './overlays/names';

export interface ToolSpec {
  tool: DrawingTool;
  label: string;
  shortcut?: 'Alt+T' | 'Alt+H' | 'Alt+F';
  /** The library's name for what it draws. */
  overlay: string;
  icon: ComponentType<LucideProps>;
}

export const TOOLS: readonly ToolSpec[] = [
  { tool: 'trend', label: 'Trend line', shortcut: 'Alt+T', overlay: 'segment', icon: TrendingUp },
  { tool: 'ray', label: 'Ray', overlay: 'rayLine', icon: MoveUpRight },
  { tool: 'extended', label: 'Extended line', overlay: 'straightLine', icon: Slash },
  { tool: 'hline', label: 'Horizontal line', shortcut: 'Alt+H', overlay: 'horizontalStraightLine', icon: Minus },
  { tool: 'hray', label: 'Horizontal ray', overlay: 'horizontalRayLine', icon: ArrowRight },
  { tool: 'vline', label: 'Vertical line', overlay: 'verticalStraightLine', icon: SeparatorVertical },
  { tool: 'channel', label: 'Parallel channel', overlay: 'parallelStraightLine', icon: Equal },
  { tool: 'fib', label: 'Fibonacci retracement', shortcut: 'Alt+F', overlay: 'fibonacciLine', icon: AlignJustify },
  { tool: 'rect', label: 'Rectangle', overlay: RECT_OVERLAY, icon: Square },
  { tool: 'text', label: 'Text note', overlay: TEXT_OVERLAY, icon: Type },
  { tool: 'measure', label: 'Price range measure', overlay: MEASURE_OVERLAY, icon: Ruler },
];

const BY_TOOL = new Map(TOOLS.map((t) => [t.tool, t]));
const BY_OVERLAY = new Map(TOOLS.map((t) => [t.overlay, t]));

export function toolSpec(tool: DrawingTool): ToolSpec {
  const spec = BY_TOOL.get(tool);
  if (!spec) throw new Error(`Unknown drawing tool: ${tool}`);
  return spec;
}

export function overlayForTool(tool: DrawingTool): string {
  return toolSpec(tool).overlay;
}

export function toolForOverlay(name: string): DrawingTool | null {
  return BY_OVERLAY.get(name)?.tool ?? null;
}

/** "Alt+T" to the way it is said and shown: `Alt T`. */
export function shortcutText(shortcut: string): string {
  return shortcut.replace('+', ' ');
}

/** A tool's name with its shortcut, as a button's name and its tip. */
export function toolTitle(spec: ToolSpec): string {
  return spec.shortcut ? `${spec.label} (${shortcutText(spec.shortcut)})` : spec.label;
}

/** The physical key of each shortcut (`e.code`): on macOS Alt changes `e.key` (Alt T types a dagger), never the code. */
const SHORTCUT_TOOLS = new Map<string, DrawingTool>(
  TOOLS.flatMap((t) => (t.shortcut ? [[`Key${t.shortcut.slice(-1)}`, t.tool] as [string, DrawingTool]] : [])),
);

interface KeyLike {
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** The tool an Alt shortcut starts, or `null` when the key press is something else (Ctrl Alt T and Alt Shift T are not ours). */
export function toolForShortcut(e: KeyLike): DrawingTool | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  return SHORTCUT_TOOLS.get(e.code) ?? null;
}

// ---- Style ---------------------------------------------------------------------------------------------------------

export const WIDTHS = [1, 2, 3] as const;
export const LINES: ReadonlyArray<{ value: DrawingLine; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
];
