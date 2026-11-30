interface MermaidNode {
  id: string;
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

/** Export the complete graph, including collapsed and disconnected nodes. */
export function graphToMermaidMarkdown(nodes: MermaidNode[], edges: MermaidEdge[]): string {
  const ids = new Map(nodes.map((node, index) => [node.id, `n${index}`]));
  const lines = ['```mermaid', 'flowchart TD'];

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