export type BreachSpot = 'hero-left' | 'hero-right' | 'bottom-left' | 'edge-left' | 'edge-right';

export type PixelPoint = readonly [number, number];

export type PixelShard = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fill: string;
  readonly pulse?: 1 | 2 | 3;
};

export type BreachGeometry = {
  readonly width: number;
  readonly height: number;
  readonly shadowDx: number;
  readonly shadowDy: number;
  readonly svgPath: string;
  readonly rimPath: string;
  readonly cssClipPath: string;
  readonly fracture: readonly PixelShard[];
  readonly debris: readonly PixelShard[];
};

const VOID_LEFT_POINTS: readonly PixelPoint[] = [
  [44, 8],
  [68, 8],
  [68, 12],
  [88, 12],
  [88, 20],
  [104, 20],
  [104, 12],
  [128, 12],
  [128, 16],
  [140, 16],
  [140, 24],
  [152, 24],
  [152, 36],
  [160, 36],
  [160, 52],
  [152, 52],
  [152, 64],
  [160, 64],
  [160, 76],
  [148, 76],
  [148, 88],
  [136, 88],
  [136, 96],
  [124, 96],
  [124, 104],
  [100, 104],
  [100, 96],
  [84, 96],
  [84, 104],
  [52, 104],
  [52, 96],
  [36, 96],
  [36, 88],
  [24, 88],
  [24, 80],
  [12, 80],
  [12, 68],
  [20, 68],
  [20, 56],
  [8, 56],
  [8, 40],
  [16, 40],
  [16, 28],
  [28, 28],
  [28, 20],
  [36, 20],
  [36, 12],
  [44, 12],
];

const VOID_LEFT_FRACTURE: readonly PixelShard[] = [
  { x: 44, y: 8, w: 12, h: 4, fill: '#00e4ac' },
  { x: 88, y: 12, w: 4, h: 8, fill: '#8bffdf' },
  { x: 100, y: 16, w: 8, h: 4, fill: '#00e4ac' },
  { x: 152, y: 32, w: 8, h: 4, fill: '#00e4ac' },
  { x: 152, y: 60, w: 8, h: 4, fill: '#8bffdf' },
  { x: 120, y: 100, w: 8, h: 4, fill: '#00e4ac' },
  { x: 84, y: 96, w: 16, h: 4, fill: '#00e4ac' },
  { x: 12, y: 52, w: 8, h: 4, fill: '#8bffdf' },
  { x: 8, y: 40, w: 4, h: 12, fill: '#00e4ac' },
  { x: 24, y: 24, w: 8, h: 4, fill: '#00e4ac' },
];

const VOID_LEFT_DEBRIS: readonly PixelShard[] = [
  { x: 92, y: 4, w: 4, h: 4, fill: '#58b947', pulse: 1 },
  { x: 116, y: 4, w: 4, h: 4, fill: '#00e4ac', pulse: 2 },
  { x: 20, y: 12, w: 4, h: 4, fill: '#9dffdf', pulse: 3 },
  { x: 156, y: 16, w: 4, h: 4, fill: '#58b947', pulse: 2 },
  { x: 164, y: 44, w: 4, h: 4, fill: '#00e4ac', pulse: 1 },
  { x: 160, y: 84, w: 4, h: 4, fill: '#9dffdf', pulse: 3 },
  { x: 140, y: 100, w: 4, h: 4, fill: '#58b947', pulse: 2 },
  { x: 88, y: 108, w: 4, h: 4, fill: '#00e4ac', pulse: 1 },
  { x: 28, y: 100, w: 4, h: 4, fill: '#9dffdf', pulse: 2 },
  { x: 0, y: 48, w: 4, h: 4, fill: '#58b947', pulse: 3 },
  { x: 4, y: 72, w: 4, h: 4, fill: '#00e4ac', pulse: 1 },
];

const CORNER_POINTS: readonly PixelPoint[] = [
  [0, 16],
  [20, 16],
  [20, 24],
  [36, 24],
  [36, 16],
  [56, 16],
  [56, 24],
  [76, 24],
  [76, 32],
  [96, 32],
  [96, 44],
  [108, 44],
  [108, 36],
  [120, 36],
  [120, 52],
  [132, 52],
  [132, 68],
  [140, 68],
  [140, 84],
  [148, 84],
  [148, 112],
  [0, 112],
];

const CORNER_FRACTURE: readonly PixelShard[] = [
  { x: 20, y: 16, w: 16, h: 4, fill: '#00e4ac' },
  { x: 56, y: 20, w: 8, h: 4, fill: '#8bffdf' },
  { x: 96, y: 36, w: 12, h: 4, fill: '#00e4ac' },
  { x: 120, y: 48, w: 8, h: 4, fill: '#8bffdf' },
  { x: 136, y: 68, w: 4, h: 12, fill: '#00e4ac' },
  { x: 144, y: 84, w: 4, h: 12, fill: '#8bffdf' },
];

const CORNER_DEBRIS: readonly PixelShard[] = [
  { x: 24, y: 8, w: 4, h: 4, fill: '#58b947', pulse: 1 },
  { x: 64, y: 12, w: 4, h: 4, fill: '#00e4ac', pulse: 2 },
  { x: 100, y: 24, w: 4, h: 4, fill: '#9dffdf', pulse: 3 },
  { x: 128, y: 36, w: 4, h: 4, fill: '#58b947', pulse: 2 },
  { x: 140, y: 56, w: 4, h: 4, fill: '#00e4ac', pulse: 1 },
  { x: 152, y: 76, w: 4, h: 4, fill: '#9dffdf', pulse: 3 },
  { x: 152, y: 96, w: 4, h: 4, fill: '#58b947', pulse: 1 },
];

const EDGE_LEFT_POINTS: readonly PixelPoint[] = [
  [0, 12],
  [28, 12],
  [28, 20],
  [48, 20],
  [48, 12],
  [68, 12],
  [68, 24],
  [84, 24],
  [84, 36],
  [96, 36],
  [96, 52],
  [104, 52],
  [104, 68],
  [92, 68],
  [92, 80],
  [100, 80],
  [100, 96],
  [84, 96],
  [84, 108],
  [60, 108],
  [60, 116],
  [36, 116],
  [36, 108],
  [20, 108],
  [20, 116],
  [0, 116],
];

const EDGE_LEFT_FRACTURE: readonly PixelShard[] = [
  { x: 28, y: 16, w: 12, h: 4, fill: '#00e4ac' },
  { x: 68, y: 20, w: 8, h: 4, fill: '#8bffdf' },
  { x: 96, y: 48, w: 8, h: 4, fill: '#00e4ac' },
  { x: 92, y: 72, w: 8, h: 4, fill: '#8bffdf' },
  { x: 84, y: 96, w: 8, h: 4, fill: '#00e4ac' },
  { x: 36, y: 108, w: 12, h: 4, fill: '#00e4ac' },
];

const EDGE_LEFT_DEBRIS: readonly PixelShard[] = [
  { x: 36, y: 4, w: 4, h: 4, fill: '#58b947', pulse: 1 },
  { x: 76, y: 12, w: 4, h: 4, fill: '#00e4ac', pulse: 2 },
  { x: 100, y: 28, w: 4, h: 4, fill: '#9dffdf', pulse: 3 },
  { x: 110, y: 56, w: 4, h: 4, fill: '#58b947', pulse: 2 },
  { x: 108, y: 84, w: 4, h: 4, fill: '#00e4ac', pulse: 1 },
  { x: 92, y: 108, w: 4, h: 4, fill: '#9dffdf', pulse: 3 },
  { x: 52, y: 120, w: 4, h: 4, fill: '#58b947', pulse: 2 },
];

function toSvgPath(points: readonly PixelPoint[]): string {
  return `M ${points.map(([x, y]) => `${x} ${y}`).join(' L ')} Z`;
}

function toOpenSvgPath(points: readonly PixelPoint[]): string {
  return `M ${points.map(([x, y]) => `${x} ${y}`).join(' L ')}`;
}

function toCssPolygon(points: readonly PixelPoint[], width: number, height: number): string {
  const coords = points.map(([x, y]) => `${((x / width) * 100).toFixed(3)}% ${((y / height) * 100).toFixed(3)}%`);
  return `polygon(${coords.join(', ')})`;
}

function mirrorPointsX(points: readonly PixelPoint[], width: number): readonly PixelPoint[] {
  return points.map(([x, y]) => [width - x, y]);
}

function mirrorShardsX(shards: readonly PixelShard[], width: number): readonly PixelShard[] {
  return shards.map((s) => ({ ...s, x: width - s.x - s.w }));
}

function buildGeometry(
  width: number,
  height: number,
  points: readonly PixelPoint[],
  fracture: readonly PixelShard[],
  debris: readonly PixelShard[],
  shadowDx: number,
  shadowDy: number,
  rimPoints?: readonly PixelPoint[],
): BreachGeometry {
  const svgPath = toSvgPath(points);
  return {
    width,
    height,
    shadowDx,
    shadowDy,
    svgPath,
    rimPath: rimPoints ? toOpenSvgPath(rimPoints) : svgPath,
    cssClipPath: toCssPolygon(points, width, height),
    fracture,
    debris,
  };
}

export const BREACH_GEOMETRIES: Record<BreachSpot, BreachGeometry> = {
  'hero-left': buildGeometry(168, 116, VOID_LEFT_POINTS, VOID_LEFT_FRACTURE, VOID_LEFT_DEBRIS, 4, 4),
  'hero-right': buildGeometry(
    168,
    116,
    mirrorPointsX(VOID_LEFT_POINTS, 168),
    mirrorShardsX(VOID_LEFT_FRACTURE, 168),
    mirrorShardsX(VOID_LEFT_DEBRIS, 168),
    4,
    4,
  ),
  'bottom-left': buildGeometry(
    156,
    112,
    CORNER_POINTS,
    CORNER_FRACTURE,
    CORNER_DEBRIS,
    4,
    4,
    CORNER_POINTS.slice(0, -1),
  ),
  'edge-left': buildGeometry(116, 128, EDGE_LEFT_POINTS, EDGE_LEFT_FRACTURE, EDGE_LEFT_DEBRIS, 4, 4, EDGE_LEFT_POINTS),
  'edge-right': buildGeometry(
    116,
    128,
    mirrorPointsX(EDGE_LEFT_POINTS, 116),
    mirrorShardsX(EDGE_LEFT_FRACTURE, 116),
    mirrorShardsX(EDGE_LEFT_DEBRIS, 116),
    4,
    4,
    mirrorPointsX(EDGE_LEFT_POINTS, 116),
  ),
};
