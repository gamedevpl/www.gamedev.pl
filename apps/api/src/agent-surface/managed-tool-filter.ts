// What a managed builder session is offered beyond the public MCP.

// Unlisted for managed builders; no tool they see names them.
export const MCP_HIDDEN_FROM_MANAGED: ReadonlySet<string> = new Set([
  'get_game_performance',
  'suggest_next_round',
  'share_draft',
  'list_account_games',
  'propose_game_transfer',
  'get_game_transfer_proposal_receipt',
  'get_game_access',
  'concept_frame_upload_url',
  // An opener names its round, and managed clients render no cards.
  'open_round',
  'continue_draft',
  'show_round',
  'show_media',
]);

// The shell reads the same kit from disk.
export const MCP_HIDDEN_FROM_SHELL: ReadonlySet<string> = new Set([
  'list_kit_files',
  'search_kit_files',
  'read_kit_file',
  'read_kit_files',
  'read_kit_file_fragment',
  'screenshot_upload_url',
  'regenerate_seed',
  // get_sources returns the seed, and its archive every file.
  'get_seed',
  'read_source_files',
]);

export function offeredToManaged(name: string, opener: { shell?: boolean }): boolean {
  return !MCP_HIDDEN_FROM_MANAGED.has(name) && !(opener.shell === true && MCP_HIDDEN_FROM_SHELL.has(name));
}

// The prompt forbids the web, so its tools would only cost context.
export const WEB_TOOLS_OFF = [
  { name: 'web_fetch', enabled: false },
  { name: 'web_search', enabled: false },
];
