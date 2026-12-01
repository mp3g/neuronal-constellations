/// <reference types="node" />
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMermaidDiagrams, assignImportedHierarchy, normalizeMermaidEntities } from './mermaidImport';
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
});