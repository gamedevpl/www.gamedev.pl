import { describe, expect, it, vi } from 'vitest';
import { createGitHubClient } from './github-client.js';

function clientFor(files: Map<string, string>) {
  const readText = vi.fn(async (path: string, _ref: string) => files.get(path) ?? null);
  const client = createGitHubClient({
    token: 'test-token',
    repo: 'gamedevpl/www.gamedev.pl-games',
    fetchImpl: vi.fn(async () => Response.json({ sha: 'engine-sha' })),
    files: { readText, readBytes: async () => null },
  });
  return { client, readText };
}

describe('GameKit module imports from shared/sim', () => {
  it('bundles gfx3d and racing imports from shared/sim and their transitive sim helpers', async () => {
    const files = new Map([
      ['games/pilot/index.html', '<canvas id="game"></canvas>'],
      ['games/pilot/style.css', '.game {}'],
      ['games/pilot/GAME.json', JSON.stringify({ engine: { modules: ['gfx', 'gfx3d', 'racing'] } })],
      ['games/pilot/game.ts', 'window.out = [window.GFX3D_VAL, window.RACING_VAL];'],
      ['shared/game-shell.css', '.shell {}'],
      ['shared/modules/core.ts', 'window.GameKit = {};'],
      ['shared/modules/gfx.ts', 'window.GFX = true;'],
      [
        'shared/modules/gfx3d/index.ts',
        'import { quat } from "../../sim/quaternion.ts"; import { cloth } from "./cloth.ts"; window.GFX3D_VAL = quat() + cloth();',
      ],
      [
        'shared/modules/gfx3d/cloth.ts',
        'import { detCos } from "../../sim/det-math.ts"; export const cloth = () => detCos();',
      ],
      ['shared/verticals/racing/index.ts', 'import { hover } from "./hover.ts"; window.RACING_VAL = hover();'],
      [
        'shared/verticals/racing/hover.ts',
        'import { detCos } from "../../sim/det-math.ts"; export const hover = () => detCos() * 10;',
      ],
      ['shared/sim/quaternion.ts', 'import { detCos } from "./det-math.ts"; export const quat = () => detCos() + 1;'],
      ['shared/sim/det-math.ts', 'export const detCos = () => 2;'],
    ]);
    const { client, readText } = clientFor(files);

    const sources = await client.getGameSources('main', 'pilot');
    expect(sources).not.toBeNull();
    const sandbox: { out?: number[] } = {};
    new Function('window', sources!.gameJs)(sandbox);

    expect(sandbox.out).toEqual([5, 20]);
    expect(readText).toHaveBeenCalledWith('shared/sim/quaternion.ts', 'engine-sha');
    expect(readText).toHaveBeenCalledWith('shared/sim/det-math.ts', 'engine-sha');
  });

  it('bundles the files gfx imports instead of leaving a require call', async () => {
    const files = new Map([
      ['games/pilot/index.html', '<canvas id="game"></canvas>'],
      ['games/pilot/style.css', '.game {}'],
      ['games/pilot/GAME.json', JSON.stringify({ engine: { modules: ['drawing', 'gfx'] } })],
      ['games/pilot/game.ts', 'window.out = [window.BAKER];'],
      ['shared/game-shell.css', '.shell {}'],
      ['shared/modules/core.ts', 'window.GameKit = {};'],
      ['shared/modules/drawing.ts', 'window.DRAWING = true;'],
      ['shared/modules/gfx.ts', "import { baker } from './sprite-gl.ts'; window.BAKER = baker();"],
      ['shared/modules/sprite-gl.ts', 'export const baker = (): number => 7;'],
    ]);
    const { client } = clientFor(files);

    const sources = await client.getGameSources('main', 'pilot');
    const sandbox: { out?: number[] } = {};
    new Function('window', sources!.gameJs)(sandbox);

    expect(sandbox.out).toEqual([7]);
  });

  it('still rejects GameKit module imports outside its directory and shared/sim', async () => {
    const files = new Map([
      ['games/pilot/index.html', '<canvas id="game"></canvas>'],
      ['games/pilot/style.css', '.game {}'],
      ['games/pilot/GAME.json', JSON.stringify({ engine: { modules: ['gfx', 'gfx3d'] } })],
      ['games/pilot/game.ts', ''],
      ['shared/game-shell.css', '.shell {}'],
      ['shared/modules/core.ts', 'window.GameKit = {};'],
      ['shared/modules/gfx.ts', 'window.GFX = true;'],
      ['shared/modules/gfx3d/index.ts', 'import { secret } from "../../../games/other/secret.ts"; window.X = secret;'],
      ['games/other/secret.ts', 'export const secret = 1;'],
    ]);
    const { client } = clientFor(files);

    await expect(client.getGameSources('main', 'pilot')).rejects.toThrow(
      /GameKit module imports must be TypeScript or JSON files inside \/shared\/modules\/gfx3d/,
    );
  });
});
