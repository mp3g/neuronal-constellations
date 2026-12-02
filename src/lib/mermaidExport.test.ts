/// <reference types="node" />
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { graphToMermaidMarkdown } from './mermaidExport';

describe('Mermaid Markdown export', () => {
  test('exports empty labels with a space instead of empty quotes', () => {
    const output = graphToMermaidMarkdown([
      { id: 'empty', data: { label: '' } },
      { id: 'missing', data: {} },
      { id: 'null', data: { label: null } },
      { id: 'existing-spaces', data: { label: '  ' } },
      { id: 'named', data: { label: 'MAR' } },
    ], []);
    assert.equal(output, '```mermaid\nflowchart TD\n  n0[" "]\n  n1[" "]\n  n2[" "]\n  n3["  "]\n  n4["MAR"]\n```\n');
  });

  test('exports finite canvas positions and dimensions as Mermaid comments', () => {
    const output = graphToMermaidMarkdown([
      { id: '1', position: { x: 120.5, y: -40 }, style: { width: 180, height: 90 }, data: { label: 'MAR' } },
      { id: '2', position: { x: 0, y: 0 }, width: 150, height: 80, data: { label: 'AER' } },
      { id: '3', position: { x: Number.NaN, y: 20 }, data: { label: 'Invalid' } },
    ], []);

    assert.equal(output, '```mermaid\nflowchart TD\n  %% @pos n0 120.5,-40 [180x90]\n  %% @pos n1 0,0 [150x80]\n  n0["MAR"]\n  n1["AER"]\n  n2["Invalid"]\n```\n');
  });

  test('exports the initial graph as a fenced Mermaid definition', () => {
    const nodes = ['MAR', 'AER', 'TERRA'].map((label, index) => ({ id: String(index + 1), data: { label } }));
    const output = graphToMermaidMarkdown(nodes, [
      { source: '1', target: '2' }, { source: '2', target: '3' }, { source: '3', target: '1' },
    ]);
    assert.equal(output, '```mermaid\nflowchart TD\n  n0["MAR"]\n  n1["AER"]\n  n2["TERRA"]\n  n0 --> n1\n  n1 --> n2\n  n2 --> n0\n```\n');
  });

  test('keeps collapsed descendants and disconnected nodes with parent-to-child arrows', () => {
    const nodes = [
      { id: 'parent', data: { label: 'Parent', isExpanded: false } },
      { id: 'child', hidden: true, data: { label: 'Child' } },
      { id: 'alone', data: { label: 'Alone' } },
    ];
    const output = graphToMermaidMarkdown(nodes, [{ source: 'parent', target: 'child' }]);
    assert.ok(output.includes('n1["Child"]'));
    assert.ok(output.includes('n2["Alone"]'));
    assert.ok(output.includes('n0 --> n1'));
    assert.ok(!output.includes('n1 --> n0'));
  });

  test('escapes labels and uses safe identifiers instead of arbitrary graph IDs', () => {
    const output = graphToMermaidMarkdown([
      { id: 'end ] --> injected', data: { label: 'A "quote" & [box]\n``` <tag> #35;' } },
    ], []);
    assert.ok(output.includes('n0["A #34;quote#34; #38; #91;box#93;<br/>#96;#96;#96; #60;tag#62; #35;35;"]'));
    assert.ok(!output.includes('injected'));
  });

  test('exports node colors without allowing injected style syntax', () => {
    const output = graphToMermaidMarkdown([
      { id: '1', data: { label: 'Colored', color: '#ff00aa' } },
      { id: '2', data: { label: 'Unsafe', color: 'red\n  n0 --> n1' } },
    ], []);
    assert.ok(output.includes('style n0 fill:#ff00aa'));
    assert.ok(!output.includes('style n1'));
    assert.ok(!output.includes('-->'));
  });

  test('handles empty graphs and skips dangling edges', () => {
    assert.equal(graphToMermaidMarkdown([], []), '```mermaid\nflowchart TD\n```\n');
    assert.ok(!graphToMermaidMarkdown([{ id: '1', data: { label: 'Solo' } }], [{ source: '1', target: 'missing' }]).includes('-->'));
  });
});