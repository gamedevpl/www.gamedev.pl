# Budujemy razem z tatą · local voice preview

From the website root, build the shared packages and launch the preview with the standalone HTML from a managed checkout of `budujemy-razem-z-tata` at preview version `v20261207T130522847Z-3e6987f914a0`.

```sh
npm run build:packages
npx tsx apps/api/scripts/build-voice-preview/server.ts /path/to/dist/games/budujemy-razem-z-tata/index.html
```

Open <http://127.0.0.1:4189>, start the game and describe a small construction in Polish, including colours or materials. Try **Zbuduj most**, then **Zbuduj wysoką czerwono-białą latarnię morską z żółtym światłem**. Try **Przemaluj most na niebiesko** or **Ustaw dzień i zbuduj małą zieloną wieżę**. To start over, type **wyczysc plansze** and confirm the change. For one block of the original project, say **Tato, dołóż następny klocek**. Enable voice, press **Mów** and grant permission to try spoken input. Use fictional commands in the adult preview.

Claude Haiku (`claude-haiku-5-5`) designs each structure as filled boxes on a 13 × 10 × 13 grid. The server validates coordinates and materials and sends at most 512 distinct blocks. Later boxes can colour earlier blocks. The game checks every cell against its bounds, existing blocks and the current blueprint before placing the whole structure and moving the camera. Placement can fail when space runs out. The model receives the utterance and IDs and names of up to 16 recently generated structures from this session on the active map. It can select a structure by name, or select all above-ground blocks of one material for recolouring or removal. A follow-up such as **jeszcze większa forteca proszę** enlarges the matching named structure on its own plot. The game checks the terrain and neighbouring blocks before applying the resize. Time of day and weather can also be set. Clear board flattens the current terrain, removes its props, buildings and blueprint, and keeps characters and vehicles. Clear and remove both require player confirmation. Other maps and towns are separate. A single utterance can request up to four successive actions. The host waits for game acknowledgement at each step and stops if the player cancels or a step fails. Earlier confirmed steps stay applied.

The local server reads its Anthropic API key from `CLAUDE_API_KEY`, with the platform aliases `SEED_ANTHROPIC_API_KEY` and `ANTHROPIC_API_KEY` also supported, allows 48 interpretation requests per launch and handles one at a time. For voice input the host submits the final transcript with the same object context as typed input.

Run the browser smoke against the running preview with a local Chrome executable. It sends synthetic commands to Anthropic, simulates recognition events and checks the active blueprint, block counts and distinct geometries for two constructions. It checks clear-board cancellation and confirmation, named edits, and a multi-step command.

```sh
node apps/api/scripts/build-voice-preview/smoke.mjs "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```
