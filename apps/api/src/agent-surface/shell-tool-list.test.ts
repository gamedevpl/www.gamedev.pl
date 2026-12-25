import { describe, expect, it } from 'vitest';
import { builderSystemPrompt } from './builder-system-prompt.js';
import { MCP_HIDDEN_FROM_SHELL } from './managed-tool-filter.js';
import { SHELL_TOOL_LIST, shellListing } from './shell-tool-list.js';

const tool = {
  description: 'long text '.repeat(50),
  inputSchema: {
    type: 'object',
    properties: {
      sessionKey: { type: 'string', description: 'a long note' },
      path: { type: 'string', description: 'a long note' },
      encoding: { type: 'string', enum: ['utf8', 'base64'] },
      slug: { type: 'string' },
    },
    required: ['path'],
  },
};

describe('shell tool listing', () => {
  it('keeps argument types and required names, and only its own notes', () => {
    const listed = shellListing('stage_source_file', tool);
    expect(listed.description.length).toBeLessThan(120);
    expect(listed.inputSchema).toEqual({
      type: 'object',
      properties: {
        sessionKey: { type: 'string' },
        path: { type: 'string', description: 'Game-relative, e.g. game.ts.' },
        encoding: { type: 'string', enum: ['utf8', 'base64'] },
      },
      required: ['path'],
    });
  });

  it('keeps an argument that is named like a schema keyword', () => {
    const named = { description: 'd', inputSchema: { type: 'object', properties: { pattern: { type: 'string' } } } };
    expect(shellListing('get_kit', named).inputSchema).toEqual(named.inputSchema);
  });

  it('lists a tool without a short text in full', () => {
    expect(shellListing('visual_target', tool)).toEqual({ name: 'visual_target', ...tool });
  });

  it('never points at a tool the shell lane cannot see', () => {
    const text = JSON.stringify(SHELL_TOOL_LIST) + builderSystemPrompt({ shell: true });
    for (const name of MCP_HIDDEN_FROM_SHELL) expect(text).not.toMatch(new RegExp(`\\b${name}\\b`));
  });
});
