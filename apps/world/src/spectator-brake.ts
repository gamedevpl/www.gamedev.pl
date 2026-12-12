import type { Socket } from 'node:net';

export const MINUTE_BYTES = 128 * 1024 ** 2;
export type SpectatorTrip = { at: number; source: 'sockets' | 'cloud'; bytes?: number };

// Track actual WebSocket writes including headers and replay, excluding game traffic.
export class SpectatorMeter {
  private readings = new Map<Pick<Socket, 'bytesWritten'>, number>();
  private samples: { second: number; bytes: number }[] = [];
  private total = 0;
  constructor(
    readonly limit = MINUTE_BYTES,
    private clock = () => performance.now(),
  ) {}

  watch(socket: Pick<Socket, 'bytesWritten'>) {
    this.readings.set(socket, socket.bytesWritten);
    return () => {
      const previous = this.readings.get(socket);
      if (previous !== undefined) this.record(socket.bytesWritten - previous);
      this.readings.delete(socket);
    };
  }

  private record(bytes: number) {
    const second = Math.floor(this.clock() / 1000);
    while (this.samples.length && this.samples[0].second <= second - 60) this.total -= this.samples.shift()!.bytes;
    if (bytes <= 0) return;
    const last = this.samples.at(-1);
    if (last && last.second === second) last.bytes += bytes;
    else this.samples.push({ second, bytes });
    this.total += bytes;
  }

  sample() {
    let delta = 0;
    for (const [socket, previous] of this.readings) {
      const sent = socket.bytesWritten;
      delta += Math.max(0, sent - previous);
      this.readings.set(socket, sent);
    }
    this.record(delta);
    return this.total;
  }

  reset() {
    this.readings.clear();
    this.samples.length = 0;
    this.total = 0;
  }
}
