/// <reference types="node" />
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMermaidDiagrams, extractMermaidPositions, assignImportedHierarchy, normalizeMermaidEntities, positionImportedNodes } from './mermaidImport';
import type { Node } from 'reactflow';

describe('Mermaid Markdown import', () => {
  test('normalizes numeric entities returned by the flowchart database', () => {
    assert.equal(normalizeMermaidEntities('A &°34;quote&°34; &°38; &°91;box&°93; &°60;tag&°62;'), 'A &#34;quote&#34; &#38; &#91;box&#93; &#60;tag&#62;');
  });
  test('normalizes Mermaid API placeholders and raw numeric entities', () => {
    assert.equal(normalizeMermaidEntities('ﬂ°°34¶ß ﬂ°amp¶ß #35;'), '&#34; &amp; &#35;');
  });
  test('extracts multiple Mermaid diagrams from Markdown and ignores other code blocks', () => {
    assert.deepEqual(extractMermaidDiagrams('# Notes\n```js\nignored\n```\n```mermaid\nflowchart TD\nA --> B\n```\nText\n~~~mermaid\ngraph LR\nC --> D\n~~~'), ['flowchart TD\nA --> B', 'graph LR\nC --> D']);
  });
  test('supports longer fences and Windows newlines', () => {
    assert.deepEqual(extractMermaidDiagrams('\uFEFF````mermaid\r\ngraph TD\r\nA[" "]\r\n````'), ['graph TD\nA[" "]']);
  });
  test('rejects Markdown without Mermaid and unfinished fences', () => {
    assert.throws(() => extractMermaidDiagrams('# No diagram'), /No Mermaid diagrams/);
    assert.throws(() => extractMermaidDiagrams('```mermaid\ngraph TD\nA --> B'), /closing fence/);
  });
  test('never treats nested fences inside an unrelated code block as diagrams', () => {
    assert.throws(() => extractMermaidDiagrams('````text\n```mermaid\ngraph TD\nA --> B\n```\n````'), /No Mermaid diagrams/);
  });
  test('reads position and dimension comments without treating invalid metadata as coordinates', () => {
    const positions = extractMermaidPositions([
      'flowchart TD',
      '  %% @pos n0 120.5,-40 [180x90]',
      '  %% @pos n1 -2.5e2,0 [150x80]',
      '  %% @pos n2 10,20',
      '  %% @pos bad infinity,20',
      '  %% @pos negative-size 10,20 [0x80]',
      '  %% ordinary comments are ignored',
    ].join('\n'));

    assert.deepEqual(positions.get('n0'), { x: 120.5, y: -40, width: 180, height: 90 });
    assert.deepEqual(positions.get('n1'), { x: -250, y: 0, width: 150, height: 80 });
    assert.deepEqual(positions.get('n2'), { x: 10, y: 20 });
    assert.equal(positions.has('bad'), false);
    assert.equal(positions.has('negative-size'), false);
  });

  test('sets source as parent and target as child', () => {
    const nodes: Node[] = ['A', 'B'].map((id) => ({ id, position: { x: 0, y: 0 }, data: { children: [] } }));
    assignImportedHierarchy(nodes, [{ id: 'ab', source: 'A', target: 'B' }]);
    assert.equal(nodes[1].data.parentId, 'A');
    assert.deepEqual(nodes[0].data.children, ['B']);
  });
  test('preserves general graph links without introducing circular or multiple-parent hierarchy', () => {
    const nodes: Node[] = ['A', 'B', 'C'].map((id) => ({ id, position: { x: 0, y: 0 }, data: { children: [] } }));
    const edges = [{ id: 'ab', source: 'A', target: 'B' }, { id: 'bc', source: 'B', target: 'C' }, { id: 'ca', source: 'C', target: 'A' }, { id: 'aa', source: 'A', target: 'A' }, { id: 'ac', source: 'A', target: 'C' }];
    assignImportedHierarchy(nodes, edges);
    assert.equal(nodes[0].data.parentId, undefined);
    assert.equal(nodes[1].data.parentId, 'A');
    assert.equal(nodes[2].data.parentId, 'B');
    assert.equal(edges.length, 5);
  });
  test('uses the previous position and node size to space imported nodes', () => {
    const nodes: Node[] = [
      { id: 'A', position: { x: 0, y: 0 }, data: {}, style: { width: 150, height: 80 } },
      { id: 'B', position: { x: 0, y: 0 }, data: {}, style: { width: 200, height: 100 } },
    ];
    const positioned = positionImportedNodes(nodes, { maxRowWidth: 500 });
    assert.deepEqual(positioned.map((node) => node.position), [{ x: 100, y: 100 }, { x: 290, y: 100 }]);
    assert.deepEqual(nodes[0].position, { x: 0, y: 0 });
  });
  test('wraps to a new row using the previous row height and gap', () => {
    const nodes: Node[] = [
      { id: 'A', position: { x: 0, y: 0 }, data: {}, style: { width: 150, height: 80 } },
      { id: 'B', position: { x: 0, y: 0 }, data: {}, style: { width: 200, height: 100 } },
      { id: 'C', position: { x: 0, y: 0 }, data: {}, style: { width: 150, height: 80 } },
    ];
    const positioned = positionImportedNodes(nodes, { maxRowWidth: 400 });
    assert.deepEqual(positioned.map((node) => node.position), [{ x: 100, y: 100 }, { x: 290, y: 100 }, { x: 100, y: 240 }]);
  });
  test('restores exact saved positions and sizes while placing unpositioned nodes without overlaps', () => {
    const nodes: Node[] = [
      { id: 'fixed', position: { x: 0, y: 0 }, data: {}, style: { width: 150, height: 80 } },
      { id: 'free-a', position: { x: 0, y: 0 }, data: {}, style: { width: 150, height: 80 } },
      { id: 'free-b', position: { x: 0, y: 0 }, data: {}, style: { width: 150, height: 80 } },
    ];
    const positioned = positionImportedNodes(nodes, {
      startX: 100,
      startY: 100,
      maxRowWidth: 400,
      gap: 40,
      positions: new Map([['fixed', { x: 100, y: 100, width: 150, height: 80 }]]),
    });

    assert.deepEqual(positioned[0].position, { x: 100, y: 100 });
    assert.deepEqual(positioned[1].position, { x: 290, y: 100 });
    assert.deepEqual(positioned[2].position, { x: 100, y: 220 });
    for (let left = 0; left < positioned.length; left++) {
      for (let right = left + 1; right < positioned.length; right++) {
        const a = positioned[left];
        const b = positioned[right];
        const separated = a.position.x + 150 + 40 <= b.position.x
          || b.position.x + 150 + 40 <= a.position.x
          || a.position.y + 80 + 40 <= b.position.y
          || b.position.y + 80 + 40 <= a.position.y;
        assert.ok(separated, `${a.id} overlaps ${b.id}`);
      }
    }
  });

  test('keeps every node in a large import separated by the configured gap', () => {
    const nodes: Node[] = Array.from({ length: 60 }, (_, index) => ({
      id: String(index), position: { x: 0, y: 0 }, data: {},
      style: { width: 150 + index % 3 * 25, height: 80 + index % 4 * 10 },
    }));
    const positioned = positionImportedNodes(nodes, { maxRowWidth: 700, gap: 40 });
    for (let left = 0; left < positioned.length; left++) {
      for (let right = left + 1; right < positioned.length; right++) {
        const a = positioned[left];
        const b = positioned[right];
        const aWidth = a.style!.width as number;
        const aHeight = a.style!.height as number;
        const bWidth = b.style!.width as number;
        const bHeight = b.style!.height as number;
        const separated = a.position.x + aWidth + 40 <= b.position.x
          || b.position.x + bWidth + 40 <= a.position.x
          || a.position.y + aHeight + 40 <= b.position.y
          || b.position.y + bHeight + 40 <= a.position.y;
        assert.ok(separated, `${a.id} overlaps ${b.id}`);
      }
    }
  });
});