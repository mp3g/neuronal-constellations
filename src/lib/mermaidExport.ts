interface MermaidNode {
  id: string;
  position?: { x?: unknown; y?: unknown };
  width?: number | string | null;
  height?: number | string | null;
  style?: { width?: number | string | null; height?: number | string | null };
  data: { label?: unknown; color?: unknown };
}

interface MermaidEdge {
  source: string;
  target: string;
}

// Mermaid numeric entities keep labels from being interpreted as diagram syntax.
function escapeLabel(value: unknown): string {
  return String(value ?? '').replace(/[&"<>#`\[\]{}\\\r\n]/g, (character) =>
    character === '\r' ? '' : character === '\n' ? '<br/>' : `#${character.charCodeAt(0)};`,
  ) || ' ';
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function formatNumber(value: number): string {
  return String(Object.is(value, -0) ? 0 : value);
}

/** Mermaid ignores comments, so canvas metadata does not affect other renderers. */
function positionComment(node: MermaidNode, id: string): string | undefined {
  if (!finiteNumber(node.position?.x) || !finiteNumber(node.position?.y)) return undefined;
  const width = node.style?.width ?? node.width;
  const height = node.style?.height ?? node.height;
  const size = finiteNumber(width) && width > 0 && finiteNumber(height) && height > 0
    ? ` [${formatNumber(width)}x${formatNumber(height)}]`
    : '';
  return `  %% @pos ${id} ${formatNumber(node.position.x)},${formatNumber(node.position.y)}${size}`;
}

/** Export the complete graph, including collapsed and disconnected nodes. */
export function graphToMermaidMarkdown(nodes: MermaidNode[], edges: MermaidEdge[]): string {
  const ids = new Map(nodes.map((node, index) => [node.id, `n${index}`]));
  const lines = ['```mermaid', 'flowchart TD'];

  nodes.forEach((node) => {
    const comment = positionComment(node, ids.get(node.id)!);
    if (comment) lines.push(comment);
  });

  nodes.forEach((node) => {
    lines.push(`  ${ids.get(node.id)}["${escapeLabel(node.data.label)}"]`);
  });

  edges.forEach((edge) => {
    const source = ids.get(edge.source);
    const target = ids.get(edge.target);
    if (source && target) lines.push(`  ${source} --> ${target}`);
  });

  nodes.forEach((node) => {
    const color = node.data.color;
    if (typeof color === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) {
      lines.push(`  style ${ids.get(node.id)} fill:${color}`);
    }
  });

  return [...lines, '```', ''].join('\n');
}