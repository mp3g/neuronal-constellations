# Architecture

- Keep Mermaid Markdown serialization in a pure, independently tested helper; the canvas owns downloading so export formatting stays separate from editing state.