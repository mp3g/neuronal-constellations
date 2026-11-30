# Architecture

- Keep Mermaid Markdown serialization in a pure, independently tested helper; the canvas owns downloading so export formatting stays separate from editing state.
- Parse Mermaid flowcharts through the official Mermaid library, loaded only on import; never execute imported callbacks or insert diagram HTML into the page.
- Import all Mermaid flowchart blocks into separate ID namespaces; preserve graph links but derive only acyclic single-parent hierarchy, because general Mermaid graphs can contain cycles and multiple incoming links.
- Markdown imports use the same initial placement as newly created nodes; retain manual positioning and do not run automatic layout algorithms.