// Upright frames this narrow make landscape games turn for a phone.
const PHONE_FRAME_MAX_WIDTH = 500;

export function stageFrameScale(width: number, height: number, coarse: boolean): number {
  if (coarse || width <= 0 || width > PHONE_FRAME_MAX_WIDTH || height <= width) return 1;
  return width / (PHONE_FRAME_MAX_WIDTH + 1);
}
