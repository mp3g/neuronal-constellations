import type { Edge, Node } from 'reactflow';

export interface FlowVertex {
  id: string;
  text?: string;
  styles?: string[];
  classes?: string[];
}

export interface FlowEdge {
  start: string;
  end: string;
  text?: string;
  type?: string;
  stroke?: string;
}

interface FlowDatabase {
  getVertices: () => Map<string, FlowVertex>;
  getEdges: () => FlowEdge[];
  getClasses: () => Map<string, { styles?: string[] }>;
}

/** Read fenced Mermaid blocks, ignoring prose and other fenced languages. */
export function extractMermaidDiagrams(markdown: string): string[] {
  const diagrams: string[] = [];
  let fence: { marker: string; length: number; mermaid: boolean } | undefined;
  let lines: string[] = [];
  for (const line of markdown.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!fence) {
      const match = /^ {0,3}(`{3,}|~{3,})\s*([^\s]*)[^\r\n]*$/.exec(line);
      if (match) {
        fence = { marker: match[1][0], length: match[1].length, mermaid: match[2].toLowerCase() === 'mermaid' };
        lines = [];
      }
    } else {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence.marker && close[1].length >= fence.length) {
        if (fence.mermaid && lines.join('\n').trim()) diagrams.push(lines.join('\n'));
        fence = undefined;
      } else if (fence.mermaid) {
        lines.push(line);
      }
    }
  }
  if (fence?.mermaid) throw new Error('A Mermaid code block is missing its closing fence.');
  if (!diagrams.length) throw new Error('No Mermaid diagrams found. Use a fenced mermaid code block.');
  return diagrams;
}

export function normalizeMermaidEntities(text: string): string {
  // The flowchart database and Mermaid API expose different placeholder forms.
  return text.replace(/&°(\d+);/g, '&#$1;')
    .replace(/ﬂ°°(\d+)¶ß/g, '&#$1;')
    .replace(/ﬂ°([^¶]+)¶ß/g, '&$1;')
    .replace(/(?<!&)#(\d+);/g, '&#$1;');
}

function decodeLabel(text: string): string {
  // Strip actual markup before decoding escaped characters so literal <tags>
  // survive an export/import round trip, without ever rendering imported HTML.
  const template = document.createElement('template');
  template.innerHTML = text.replace(/<br\s*\/?\s*>/gi, '\n');
  const decoder = document.createElement('textarea');
  decoder.innerHTML = normalizeMermaidEntities(template.content.textContent ?? '');
  return decoder.value;
}

function readColor(styles: string[]): string | undefined {
  const fill = styles.filter((style) => /^fill\s*:/i.test(style)).at(-1)?.split(':').slice(1).join(':').trim();
  if (!fill || !CSS.supports('color', fill) || /^(?:var\(|inherit|initial|unset|currentcolor)/i.test(fill)) return undefined;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  context.fillStyle = fill;
  const normalized = context.fillStyle;
  return /^#[\da-f]{6}$/i.test(normalized) ? normalized : undefined;
}

/** Keep all graph links; derive a safe single-parent hierarchy without cycles. */
export function assignImportedHierarchy(nodes: Node[], edges: Edge[]): void {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target || source === target || target.data.parentId) continue;
    let ancestor: Node | undefined = source;
    const visited = new Set<string>();
    while (ancestor && ancestor !== target && !visited.has(ancestor.id)) {
      visited.add(ancestor.id);
      ancestor = byId.get(ancestor.data.parentId);
    }
    if (ancestor) continue;
    target.data.parentId = source.id;
    source.data.children.push(target.id);
  }
}

interface ImportedPlacementOptions {
  startX?: number;
  startY?: number;
  maxRowWidth?: number;
  gap?: number;
}

function numericSize(value: number | string | null | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Give coordinate-less imports deterministic, non-overlapping starting positions. */
export function positionImportedNodes(nodes: Node[], options: ImportedPlacementOptions = {}): Node[] {
  const { startX = 100, startY = 100, maxRowWidth = 1000, gap = 40 } = options;
  let nextX = startX;
  let nextY = startY;
  let rowHeight = 0;

  return nodes.map((node) => {
    const width = numericSize(node.style?.width ?? node.width, 150);
    const height = numericSize(node.style?.height ?? node.height, 80);

    if (nextX > startX && nextX + width > startX + maxRowWidth) {
      nextX = startX;
      nextY += rowHeight + gap;
      rowHeight = 0;
    }

    const positioned = { ...node, position: { x: nextX, y: nextY } };
    nextX += width + gap;
    rowHeight = Math.max(rowHeight, height);
    return positioned;
  });
}

export async function markdownToGraph(markdown: string): Promise<{ nodes: Node[]; edges: Edge[]; diagramCount: number }> {
  const blocks = extractMermaidDiagrams(markdown);
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', flowchart: { htmlLabels: false } });
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  for (const [index, block] of blocks.entries()) {
    let diagram;
    try {
      diagram = await mermaid.mermaidAPI.getDiagramFromText(block);
    } catch {
      throw new Error(`Mermaid diagram ${index + 1} has invalid syntax. The current graph was not changed.`);
    }
    if (!diagram.type.startsWith('flowchart')) {
      throw new Error(`Diagram ${index + 1} is not a flowchart. Only Mermaid graph and flowchart diagrams can be imported.`);
    }
    const db = diagram.db as unknown as FlowDatabase;
    const classes = db.getClasses();
    const nodeId = (id: string) => `md${index}-${id}`;
    db.getVertices().forEach((vertex) => {
      const styles = [...(vertex.classes ?? []).flatMap((name) => classes.get(name)?.styles ?? []), ...(vertex.styles ?? [])];
      nodes.push({
        id: nodeId(vertex.id), type: 'custom',
        // Mermaid supplies no coordinates; collision-free placement is applied after parsing.
        position: { x: 0, y: 0 },
        data: { label: decodeLabel(vertex.text ?? vertex.id), color: readColor(styles), children: [], isExpanded: true },
        style: { width: 150, height: 80 },
      });
    });
    const ids = new Set(nodes.map((node) => node.id));
    db.getEdges().forEach((edge) => {
      const source = nodeId(edge.start);
      const target = nodeId(edge.end);
      if (edge.stroke === 'invisible' || !ids.has(source) || !ids.has(target)) return;
      edges.push({ id: `md-edge-${edges.length}`, source, target, label: decodeLabel(edge.text ?? ''), type: 'floating', animated: true });
    });
  }
  if (!nodes.length) throw new Error('The Mermaid diagrams contain no nodes.');
  assignImportedHierarchy(nodes, edges);
  return { nodes: positionImportedNodes(nodes), edges, diagramCount: blocks.length };
}