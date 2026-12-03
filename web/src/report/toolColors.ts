import type { Tool } from '../shared/contract';

/**
 * The colour class per visible tool: `tc-0`… in catalog order for the tools, `tc-base` for the no-tool
 * baseline. The results strip and the efficiency chart both call this, so a tool wears the same colour
 * in both. A fifth tool would share `tc-3` (ink) rather than get an unvalidated hue.
 */
export function toolColorClasses(tools: readonly Tool[], baselineToolId: string): Map<string, string> {
  const map = new Map<string, string>();
  let i = 0;
  for (const tool of tools) {
    map.set(tool.id, tool.id === baselineToolId ? 'tc-base' : `tc-${Math.min(i++, 3)}`);
  }
  return map;
}
