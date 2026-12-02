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

export interface MermaidPosition {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

const NUMBER = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?';
const POSITION_COMMENT = new RegExp(
  `^\\s*%%\\s*@pos\\s+(\\S+)\\s+(${NUMBER})\\s*,\\s*(${NUMBER})(?:\\s*\\[(${NUMBER})x(${NUMBER})\\])?\\s*$`,
  'i',
);

/** Read optional canvas metadata; malformed or unrelated comments are ignored. */
export function extractMermaidPositions(diagram: string): Map<string, MermaidPosition> {
  const positions = new Map<string, MermaidPosition>();
  for (const line of diagram.split(/\r?\n/)) {
    const match = POSITION_COMMENT.exec(line);
    if (!match) continue;
    const [, id, rawX, rawY, rawWidth, rawHeight] = match;
    const x = Number(rawX);
    const y = Number(rawY);
    const width = rawWidth === undefined ? undefined : Number(rawWidth);
    const height = rawHeight === undefined ? undefined : Number(rawHeight);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if ((width !== undefined && (!Number.isFinite(width) || width <= 0))
      || (height !== undefined && (!Number.isFinite(height) || height <= 0))) continue;
    positions.set(id, {
      x,
      y,
      ...(width !== undefined && height !== undefined ? { width, height } : {}),
    });
  }
  return positions;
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
  positions?: ReadonlyMap<string, MermaidPosition>;
}

function numericSize(value: number | string | null | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

interface PlacementRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: PlacementRectangle, b: PlacementRectangle, gap: number): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x
    && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

/** Restore saved coordinates and give other nodes deterministic, collision-free positions. */
export function positionImportedNodes(nodes: Node[], options: ImportedPlacementOptions = {}): Node[] {
  const { startX = 100, startY = 100, maxRowWidth = 1000, gap = 40, positions } = options;
  const positioned = new Map<string, Node>();
  const occupied: PlacementRectangle[] = [];
  let nextX = startX;
  let nextY = startY;
  let rowHeight = 0;

  for (const node of nodes) {
    const saved = positions?.get(node.id);
    if (!saved) continue;
    const width = numericSize(node.style?.width ?? node.width, 150);
    const height = numericSize(node.style?.height ?? node.height, 80);
    positioned.set(node.id, { ...node, position: { x: saved.x, y: saved.y } });
    occupied.push({ x: saved.x, y: saved.y, width, height });
  }

  for (const node of nodes) {
    if (positioned.has(node.id)) continue;
    const width = numericSize(node.style?.width ?? node.width, 150);
    const height = numericSize(node.style?.height ?? node.height, 80);

    while (true) {
      if (nextX > startX && nextX + width > startX + maxRowWidth) {
        nextX = startX;
        nextY += rowHeight + gap;
        rowHeight = 0;
      }

      const candidate = { x: nextX, y: nextY, width, height };
      const collision = occupied.find((other) => overlaps(candidate, other, gap));
      if (collision) {
        nextX = collision.x + collision.width + gap;
        rowHeight = Math.max(rowHeight, collision.height);
        continue;
      }

      positioned.set(node.id, { ...node, position: { x: nextX, y: nextY } });
      occupied.push(candidate);
      nextX += width + gap;
      rowHeight = Math.max(rowHeight, height);
      break;
    }
  }

  return nodes.map((node) => positioned.get(node.id) ?? node);
}

export async function markdownToGraph(markdown: string): Promise<{ nodes: Node[]; edges: Edge[]; diagramCount: number }> {
  const blocks = extractMermaidDiagrams(markdown);
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', flowchart: { htmlLabels: false } });
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const savedPositions = new Map<string, MermaidPosition>();
  for (const [index, block] of blocks.entries()) {
    const blockPositions = extractMermaidPositions(block);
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
      const id = nodeId(vertex.id);
      const saved = blockPositions.get(vertex.id);
      if (saved) savedPositions.set(id, saved);
      nodes.push({
        id, type: 'custom',
        // Standard Mermaid has no coordinates; optional comments restore them after parsing.
        position: { x: 0, y: 0 },
        data: { label: decodeLabel(vertex.text ?? vertex.id), color: readColor(styles), children: [], isExpanded: true },
        style: { width: saved?.width ?? 150, height: saved?.height ?? 80 },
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
  return { nodes: positionImportedNodes(nodes, { positions: savedPositions }), edges, diagramCount: blocks.length };
}