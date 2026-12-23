import type { StudioStageStatusbarProps } from './StudioStageStatusbar.js';

// Only what differs from "all is well" earns a sentence.
export function stageNote(
  props: Pick<StudioStageStatusbarProps, 'stageStatus' | 'newerStageWaiting' | 'deliveryInGate' | 'check' | 'origin'>,
): string | null {
  if (props.origin.kind === 'none') return null;
  if (props.stageStatus.kind === 'crashed') return 'studioPanel.ribbon.crashed';
  if (props.stageStatus.kind === 'drew-nothing') return 'studioPanel.ribbon.drewNothing';
  if (props.newerStageWaiting) return 'studioPanel.ribbon.newerStageWaiting';
  if (props.deliveryInGate) return 'studioPanel.ribbon.deliveryInGate';
  if (props.check === 'failed' || props.check === 'checking') return `studioPanel.ribbon.${props.check}`;
  return props.origin.kind === 'seed' ? 'studioPanel.ribbon.seed' : null;
}
