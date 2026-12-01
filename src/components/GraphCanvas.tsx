import { useCallback, useState, forwardRef, useImperativeHandle, useMemo, useRef, useEffect } from 'react';
import ReactFlow, {
  Node,
  Edge,
  addEdge,
  Background,
  Controls,
  Connection,
  useNodesState,
  useEdgesState,
  NodeTypes,
  EdgeTypes,
  ControlButton,
  getRectOfNodes,
  getTransformForBounds,
  ReactFlowInstance,
} from 'reactflow';
import { toPng } from 'html-to-image';
import 'reactflow/dist/style.css';
import CustomNode from './CustomNode';
import FloatingEdge from './FloatingEdge';
import { toast } from 'sonner';
import { X, Plus, ChevronDown, ChevronRight, Lock, Unlock, Undo, Redo, ArrowUpToLine, ArrowDownToLine, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { graphToMermaidMarkdown } from '@/lib/mermaidExport';
import { markdownToGraph } from '@/lib/mermaidImport';

const nodeTypes: NodeTypes = {
  custom: CustomNode,
};

const edgeTypes: EdgeTypes = {
  floating: FloatingEdge,
};

const initialNodes: Node[] = [
  {
    id: '1',
    type: 'custom',
    position: { x: 150, y: 50 },
    data: { label: 'MAR', isExpanded: true, children: [] },
    style: { width: 150, height: 80 },
  },
  {
    id: '2',
    type: 'custom',
    position: { x: 350, y: 250 },
    data: { label: 'AER', isExpanded: true, children: [] },
    style: { width: 150, height: 80 },
  },
  {
    id: '3',
    type: 'custom',
    position: { x: 550, y: 250 },
    data: { label: 'TERRA', isExpanded: true, children: [] },
    style: { width: 150, height: 80 },
  },
];

const initialEdges: Edge[] = [
  { id: 'e1-2', source: '1', target: '2', animated: true, type: 'floating' },
  { id: 'e2-3', source: '2', target: '3', animated: true, type: 'floating' },
  { id: 'e3-1', source: '3', target: '1', animated: true, type: 'floating' },
];

export interface GraphCanvasRef {
  exportToJSON: () => void;
  importFromJSON: () => void;
  importFromFile: () => void;
  exportToPNG: () => void;
  exportToMarkdown: () => void;
}

export const GraphCanvas = forwardRef<GraphCanvasRef>((props, ref) => {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChangeInternal] = useEdgesState(initialEdges);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [allExpanded, setAllExpanded] = useState(true);
  const [isInteractive, setIsInteractive] = useState(true);
  const importing = useRef(false);
  const reactFlowInstance = useRef<ReactFlowInstance | null>(null);
  const fitAfterImport = useRef(false);
  const isMobile = useIsMobile();

  // History management for undo/redo
  const history = useRef<{ nodes: Node[]; edges: Edge[] }[]>([{ nodes: initialNodes, edges: initialEdges }]);
  const historyIndex = useRef(0);
  const isUndoRedoAction = useRef(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Save state to history
  const saveToHistory = useCallback((newNodes: Node[], newEdges: Edge[]) => {
    if (isUndoRedoAction.current) return;
    
    // Remove any states after current index (when user makes new change after undo)
    history.current = history.current.slice(0, historyIndex.current + 1);
    
    // Add new state
    history.current.push({
      nodes: JSON.parse(JSON.stringify(newNodes)),
      edges: JSON.parse(JSON.stringify(newEdges)),
    });
    
    // Limit history to 50 states
    if (history.current.length > 50) {
      history.current.shift();
    } else {
      historyIndex.current++;
    }
    
    // Update undo/redo button states
    setCanUndo(historyIndex.current > 0);
    setCanRedo(historyIndex.current < history.current.length - 1);
  }, []);

  // Track changes to nodes and edges
  useEffect(() => {
    saveToHistory(nodes, edges);
  }, [nodes, edges, saveToHistory]);

  useEffect(() => {
    if (!fitAfterImport.current) return;
    fitAfterImport.current = false;
    setTimeout(() => {
      reactFlowInstance.current?.fitView({ padding: 0.1, duration: 300 });
    }, 100);
  }, [nodes]);

  // Undo function
  const handleUndo = useCallback(() => {
    if (historyIndex.current > 0) {
      isUndoRedoAction.current = true;
      historyIndex.current--;
      const prevState = history.current[historyIndex.current];
      setNodes(JSON.parse(JSON.stringify(prevState.nodes)));
      setEdges(JSON.parse(JSON.stringify(prevState.edges)));
      setSelectedNode(null);
      setCanUndo(historyIndex.current > 0);
      setCanRedo(historyIndex.current < history.current.length - 1);
      toast.success('Undo');
      setTimeout(() => {
        isUndoRedoAction.current = false;
      }, 0);
    }
  }, [setNodes, setEdges]);

  // Redo function
  const handleRedo = useCallback(() => {
    if (historyIndex.current < history.current.length - 1) {
      isUndoRedoAction.current = true;
      historyIndex.current++;
      const nextState = history.current[historyIndex.current];
      setNodes(JSON.parse(JSON.stringify(nextState.nodes)));
      setEdges(JSON.parse(JSON.stringify(nextState.edges)));
      setSelectedNode(null);
      setCanUndo(historyIndex.current > 0);
      setCanRedo(historyIndex.current < history.current.length - 1);
      toast.success('Redo');
      setTimeout(() => {
        isUndoRedoAction.current = false;
      }, 0);
    }
  }, [setNodes, setEdges]);

  // Clipboard for copy/paste
  const clipboard = useRef<Node[]>([]);

  const handleCopy = useCallback(() => {
    const selected = nodes.filter(n => n.selected);
    if (selected.length === 0 && selectedNode) {
      clipboard.current = [JSON.parse(JSON.stringify(selectedNode))];
      toast.success('Node copied');
    } else if (selected.length > 0) {
      clipboard.current = JSON.parse(JSON.stringify(selected));
      toast.success(`${selected.length} node(s) copied`);
    }
  }, [nodes, selectedNode]);

  const handlePaste = useCallback(() => {
    if (clipboard.current.length === 0) return;
    if (!isInteractive) return;

    const offset = 50;
    const newNodes: Node[] = clipboard.current.map((node) => {
      const newId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return {
        ...node,
        id: newId,
        position: { x: node.position.x + offset, y: node.position.y + offset },
        data: {
          ...node.data,
          label: `${node.data.label} (copy)`,
          parentId: undefined,
          children: [],
        },
        selected: false,
      };
    });

    setNodes((nds) => [...nds, ...newNodes]);
    toast.success(`${newNodes.length} node(s) pasted`);
  }, [setNodes, isInteractive]);

  // Keyboard shortcuts for undo/redo/copy/paste
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Skip if user is typing in an input
      const tag = (event.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((event.ctrlKey || event.metaKey) && event.key === 'c') {
        event.preventDefault();
        handleCopy();
      } else if ((event.ctrlKey || event.metaKey) && event.key === 'v') {
        event.preventDefault();
        handlePaste();
      } else if ((event.ctrlKey || event.metaKey) && event.key === 'z' && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
      } else if ((event.ctrlKey || event.metaKey) && (event.key === 'y' || (event.key === 'z' && event.shiftKey))) {
        event.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, handleCopy, handlePaste]);

  // Custom edge change handler to sync parent-child relationships
  const onEdgesChange = useCallback((changes: any[]) => {
    onEdgesChangeInternal(changes);
    
    // Handle edge deletions
    changes.forEach((change) => {
      if (change.type === 'remove') {
        const edgeToRemove = edges.find(e => e.id === change.id);
        if (edgeToRemove) {
          // Remove parent-child relationship
          setNodes((nds) => {
            return nds.map((node) => {
              // Remove parentId from target node
              if (node.id === edgeToRemove.target) {
                return { ...node, data: { ...node.data, parentId: undefined } };
              }
              
              // Remove child from source node
              if (node.id === edgeToRemove.source) {
                const children = (node.data.children || []).filter((id: string) => id !== edgeToRemove.target);
                return { ...node, data: { ...node.data, children } };
              }
              
              return node;
            });
          });
          
          // Update selectedNode if it's affected by the edge deletion
          setSelectedNode((selected) => {
            if (!selected) return selected;
            
            // If selected node was the target, remove its parentId
            if (selected.id === edgeToRemove.target) {
              return { ...selected, data: { ...selected.data, parentId: undefined } };
            }
            
            // If selected node was the source, remove the target from its children
            if (selected.id === edgeToRemove.source) {
              const children = (selected.data.children || []).filter((id: string) => id !== edgeToRemove.target);
              return { ...selected, data: { ...selected.data, children } };
            }
            
            return selected;
          });
        }
      }
    });
  }, [onEdgesChangeInternal, edges, setNodes]);

  const toggleExpand = useCallback((nodeId: string) => {
    setNodes((nds) =>
      nds.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, isExpanded: !node.data.isExpanded } }
          : node
      )
    );
  }, [setNodes]);

  const toggleExpandAll = useCallback(() => {
    const newExpandedState = !allExpanded;
    setNodes((nds) =>
      nds.map((node) => {
        if (node.data.children && node.data.children.length > 0) {
          return { ...node, data: { ...node.data, isExpanded: newExpandedState } };
        }
        return node;
      })
    );
    setAllExpanded(newExpandedState);
    toast.success(newExpandedState ? 'All nodes expanded' : 'All nodes collapsed');
  }, [allExpanded, setNodes]);

  const visibleNodes = useMemo(() => {
    const shouldShowNode = (node: Node): boolean => {
      if (!node.data.parentId) return true;
      
      const parent = nodes.find(n => n.id === node.data.parentId);
      if (!parent) return true;
      
      if (!parent.data.isExpanded) return false;
      
      return shouldShowNode(parent);
    };

    return nodes.map(node => ({
      ...node,
      data: {
        ...node.data,
        onToggleExpand: toggleExpand,
        selected: selectedNode?.id === node.id,
      },
    })).filter(shouldShowNode);
  }, [nodes, toggleExpand]);

  const visibleEdges = useMemo(() => {
    const visibleNodeIds = new Set(visibleNodes.map(n => n.id));
    return edges.filter(edge => 
      visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)
    );
  }, [edges, visibleNodes]);

  const addNewNode = useCallback(() => {
    const newId = `${Date.now()}`;
    const newNode: Node = {
      id: newId,
      type: 'custom',
      position: { x: Math.random() * 400 + 100, y: Math.random() * 400 + 100 },
      data: { 
        label: `Node ${newId.slice(-4)}`,
        isExpanded: true,
        children: [],
      },
      style: { width: 150, height: 80 },
    };
    setNodes((nds) => [...nds, newNode]);
    toast.success('New node added');
  }, [setNodes]);

  const onConnect = useCallback(
    (params: Connection) => {
      // Prevent self-reference
      if (params.source === params.target) {
        toast.error('Cannot connect a node to itself');
        return;
      }

      // Check for circular dependency: verify that source is not a descendant of target
      if (params.source && params.target) {
        const isDescendant = (nodeId: string, ancestorId: string): boolean => {
          const node = nodes.find(n => n.id === nodeId);
          if (!node || !node.data.parentId) return false;
          if (node.data.parentId === ancestorId) return true;
          return isDescendant(node.data.parentId, ancestorId);
        };

        if (isDescendant(params.source, params.target)) {
          toast.error('Cannot create circular parent-child relationship');
          return;
        }
      }

      setEdges((eds) => addEdge({ ...params, animated: true, type: 'floating' }, eds));
      
      // Set parent-child relationship: source becomes parent of target
      if (params.source && params.target) {
        setNodes((nds) => {
          return nds.map((node) => {
            // Update target node to have source as parent
            if (node.id === params.target) {
              const oldParentId = node.data.parentId;
              
              // Remove from old parent's children if it had one
              if (oldParentId) {
                const oldParent = nds.find(n => n.id === oldParentId);
                if (oldParent) {
                  oldParent.data.children = (oldParent.data.children || []).filter((id: string) => id !== params.target);
                }
              }
              
              return { ...node, data: { ...node.data, parentId: params.source } };
            }
            
            // Update source node to include target in children
            if (node.id === params.source) {
              const children = node.data.children || [];
              if (!children.includes(params.target)) {
                return { 
                  ...node, 
                  data: { 
                    ...node.data, 
                    children: [...children, params.target],
                    isExpanded: node.data.isExpanded ?? true
                  } 
                };
              }
            }
            
            return node;
          });
        });
        
        toast.success('Nodes connected - parent relationship established');
      }
    },
    [setEdges, setNodes, nodes]
  );

  const onNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
    if (isInteractive) {
      setSelectedNode(node);
    }
  }, [isInteractive]);

  const updateNodeLabel = useCallback((nodeId: string, newLabel: string) => {
    setNodes((nds) =>
      nds.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, label: newLabel } }
          : node
      )
    );
    setSelectedNode((selected) =>
      selected?.id === nodeId
        ? { ...selected, data: { ...selected.data, label: newLabel } }
        : selected
    );
  }, [setNodes]);

  const updateNodeColor = useCallback((nodeId: string, newColor: string) => {
    setNodes((nds) =>
      nds.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, color: newColor } }
          : node
      )
    );
    setSelectedNode((selected) =>
      selected?.id === nodeId
        ? { ...selected, data: { ...selected.data, color: newColor } }
        : selected
    );
  }, [setNodes]);

  const updateNodeParent = useCallback((nodeId: string, parentId: string) => {
    // Prevent self-reference
    if (nodeId === parentId) {
      toast.error('Cannot set a node as its own parent');
      return;
    }

    // Check for circular dependency: verify that parent is not a descendant of node
    if (parentId) {
      const isDescendant = (checkNodeId: string, ancestorId: string): boolean => {
        const node = nodes.find(n => n.id === checkNodeId);
        if (!node || !node.data.parentId) return false;
        if (node.data.parentId === ancestorId) return true;
        return isDescendant(node.data.parentId, ancestorId);
      };

      if (isDescendant(parentId, nodeId)) {
        toast.error('Cannot create circular parent-child relationship');
        return;
      }
    }

    setNodes((nds) => {
      const currentNode = nds.find(n => n.id === nodeId);
      const oldParentId = currentNode?.data.parentId;

      const updatedNodes = nds.map((node) => {
        if (node.id === nodeId) {
          if (oldParentId) {
            const oldParent = nds.find(n => n.id === oldParentId);
            if (oldParent) {
              oldParent.data.children = (oldParent.data.children || []).filter((id: string) => id !== nodeId);
            }
          }
          
          return { ...node, data: { ...node.data, parentId: parentId || undefined } };
        }
        
        if (node.id === parentId) {
          const children = node.data.children || [];
          if (!children.includes(nodeId)) {
            return { 
              ...node, 
              data: { 
                ...node.data, 
                children: [...children, nodeId],
                isExpanded: node.data.isExpanded ?? true
              } 
            };
          }
        }
        
        return node;
      });
      
      return updatedNodes;
    });

    // Update edges to reflect the parent change
    setEdges((eds) => {
      const currentNode = nodes.find(n => n.id === nodeId);
      const oldParentId = currentNode?.data.parentId;
      
      // Remove old edge if there was a previous parent
      let updatedEdges = eds;
      if (oldParentId) {
        updatedEdges = updatedEdges.filter(e => !(e.source === oldParentId && e.target === nodeId));
      }
      
      // Add new edge if a parent is set
      if (parentId) {
        const newEdgeId = `e${parentId}-${nodeId}`;
        const edgeExists = updatedEdges.some(e => e.source === parentId && e.target === nodeId);
        
        if (!edgeExists) {
          updatedEdges = [...updatedEdges, {
            id: newEdgeId,
            source: parentId,
            target: nodeId,
            animated: true,
            type: 'floating',
          }];
        }
      }
      
      return updatedEdges;
    });
    
    setSelectedNode((selected) => {
      if (selected?.id === nodeId) {
        return { ...selected, data: { ...selected.data, parentId: parentId || undefined } };
      }
      return selected;
    });
    
    toast.success('Parent node updated');
  }, [setNodes, setEdges, nodes]);

  const sendToFront = useCallback((nodeId: string) => {
    setNodes((nds) => {
      const maxZ = Math.max(...nds.map(n => n.zIndex ?? n.style?.zIndex as number ?? 0));
      const newZ = maxZ + 1;
      return nds.map(n => n.id === nodeId ? { ...n, zIndex: newZ, style: { ...n.style, zIndex: newZ } } : n);
    });
    toast.success('Node sent to front');
  }, [setNodes]);

  const sendToBack = useCallback((nodeId: string) => {
    setNodes((nds) => {
      const minZ = Math.min(...nds.map(n => n.zIndex ?? n.style?.zIndex as number ?? 0));
      const newZ = minZ - 1;
      return nds.map(n => n.id === nodeId ? { ...n, zIndex: newZ, style: { ...n.style, zIndex: newZ } } : n);
    });
    toast.success('Node sent to back');
  }, [setNodes]);

  const updateNodeSize = useCallback((nodeId: string, width: number, height: number) => {
    setNodes((nds) =>
      nds.map((node) =>
        node.id === nodeId
          ? { ...node, style: { ...node.style, width, height } }
          : node
      )
    );
    setSelectedNode((selected) =>
      selected?.id === nodeId
        ? { ...selected, style: { ...selected.style, width, height } }
        : selected
    );
  }, [setNodes]);

  const deleteNode = useCallback((nodeId: string) => {
    setNodes((nds) => {
      // Remove deleted node from any parent's children list and clear parentId from its direct children
      const cleanedNodes = nds.map((node) => {
        const children = (node.data.children || []).filter((id: string) => id !== nodeId);
        let parentId = node.data.parentId;
        if (parentId === nodeId) {
          parentId = undefined;
        }
        return { ...node, data: { ...node.data, children, parentId } };
      });
      return cleanedNodes.filter(n => n.id !== nodeId);
    });

    setEdges((eds) => eds.filter(e => e.source !== nodeId && e.target !== nodeId));
    setSelectedNode(null);
    toast.success('Node deleted');
  }, [setNodes, setEdges]);

  const exportToJSON = useCallback(() => {
    const graphData = {
      nodes: nodes.map(node => ({
        id: node.id,
        label: node.data.label,
        position: node.position,
        color: node.data.color,
        parentId: node.data.parentId,
        children: node.data.children || [],
        isExpanded: node.data.isExpanded ?? true,
        width: node.style?.width || node.width || 150,
        height: node.style?.height || node.height || 80,
        zIndex: node.zIndex ?? node.style?.zIndex ?? 0,
      })),
      edges: edges.map(edge => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        animated: edge.animated,
      })),
    };

    const dataStr = JSON.stringify(graphData, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const exportFileDefaultName = 'graph-data.json';

    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
    
    toast.success('Graph exported to JSON');
  }, [nodes, edges]);

  const exportToMarkdown = useCallback(() => {
    const markdown = graphToMermaidMarkdown(nodes, edges);
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'graph-export.md';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success('Graph exported as Markdown');
  }, [nodes, edges]);

  const importFromJSON = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const graphData = JSON.parse(event.target?.result as string);
          
          const importedNodes: Node[] = graphData.nodes.map((node: any) => ({
            id: node.id,
            type: 'custom',
            position: node.position,
            data: { 
              label: node.label, 
              color: node.color,
              parentId: node.parentId,
              children: node.children || [],
              isExpanded: node.isExpanded ?? true,
            },
            zIndex: node.zIndex ?? 0,
            style: { 
              width: node.width || 150, 
              height: node.height || 80,
              zIndex: node.zIndex ?? 0,
            },
          }));

          const importedEdges: Edge[] = graphData.edges.map((edge: any) => ({
            id: edge.id,
            source: edge.source,
            target: edge.target,
            animated: edge.animated ?? true,
            type: 'floating',
          }));

          setNodes(importedNodes);
          setEdges(importedEdges);
          toast.success('Graph imported successfully');
        } catch (error) {
          toast.error('Failed to import graph. Invalid JSON format.');
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }, [setNodes, setEdges]);

  const importFromFile = useCallback(() => {
    if (importing.current) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.md,.markdown';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || importing.current) return;
      importing.current = true;
      const notification = toast.loading('Importing graph…');
      try {
        const text = await file.text();
        if (/\.(?:md|markdown)$/i.test(file.name)) {
          const graph = await markdownToGraph(text);
          fitAfterImport.current = true;
          setNodes(graph.nodes);
          setEdges(graph.edges);
          setSelectedNode(null);
          setAllExpanded(true);
          toast.success(`Imported ${graph.diagramCount} Mermaid diagram${graph.diagramCount === 1 ? '' : 's'}`, { id: notification });
        } else if (/\.json$/i.test(file.name)) {
          const graph = JSON.parse(text);
          const importedNodes: Node[] = graph.nodes.map((node: any) => ({
            id: node.id, type: 'custom', position: node.position,
            data: { label: node.label, color: node.color, parentId: node.parentId, children: node.children || [], isExpanded: node.isExpanded ?? true },
            zIndex: node.zIndex ?? 0,
            style: { width: node.width || 150, height: node.height || 80, zIndex: node.zIndex ?? 0 },
          }));
          const importedEdges: Edge[] = graph.edges.map((edge: any) => ({ id: edge.id, source: edge.source, target: edge.target, animated: edge.animated ?? true, type: 'floating' }));
          setNodes(importedNodes);
          setEdges(importedEdges);
          setSelectedNode(null);
          toast.success('Graph imported successfully', { id: notification });
        } else {
          throw new Error('Choose a JSON or Markdown file.');
        }
      } catch (error) {
        toast.error(/\.json$/i.test(file.name) ? 'Failed to import graph. Invalid JSON format.' : error instanceof Error ? error.message : 'Failed to import Markdown.', { id: notification });
      } finally {
        importing.current = false;
      }
    };
    input.click();
  }, [setNodes, setEdges]);

  const exportToPNG = useCallback(() => {
    const nodesBounds = getRectOfNodes(nodes);
    const padding = 100;
    
    const imageWidth = nodesBounds.width + padding * 2;
    const imageHeight = nodesBounds.height + padding * 2;
    
    const transform = getTransformForBounds(
      nodesBounds, 
      imageWidth, 
      imageHeight, 
      0.5, 
      2,
      padding
    );

    const viewportElement = document.querySelector('.react-flow__viewport') as HTMLElement;
    
    if (!viewportElement) {
      toast.error('Failed to export graph');
      return;
    }

    viewportElement.classList.add('exporting');

    toPng(viewportElement, {
      backgroundColor: '#1a1a2e',
      width: imageWidth,
      height: imageHeight,
      pixelRatio: 2,
      cacheBust: true,
      style: {
        width: `${imageWidth}px`,
        height: `${imageHeight}px`,
        transform: `translate(${transform[0]}px, ${transform[1]}px) scale(${transform[2]})`,
      },
    }).then((dataUrl) => {
      const link = document.createElement('a');
      link.download = 'graph-export.png';
      link.href = dataUrl;
      link.click();
      toast.success('Graph exported as PNG');
    }).catch(() => {
      toast.error('Failed to export graph as PNG');
    }).finally(() => {
      viewportElement.classList.remove('exporting');
    });
  }, [nodes]);


  useImperativeHandle(ref, () => ({
    exportToJSON,
    importFromJSON,
    importFromFile,
    exportToPNG,
    exportToMarkdown,
  }));

  return (
    <div className="w-full h-full relative">
      <ReactFlow
        nodes={visibleNodes}
        edges={visibleEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeClick={onNodeClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        elementsSelectable={isInteractive}
        nodesDraggable={isInteractive}
        nodesConnectable={isInteractive}
        multiSelectionKeyCode="Shift"
        deleteKeyCode="Delete"
        fitView
        onInit={(instance) => { reactFlowInstance.current = instance; }}
        minZoom={0.1}
        maxZoom={4}
        className="bg-[hsl(var(--graph-background))]"
      >
        <Background color="hsl(var(--graph-edge))" gap={16} />
        <Controls className="bg-card border-border" showInteractive={false}>
          <ControlButton 
            onClick={handleUndo} 
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
          >
            <Undo className="w-4 h-4 text-black dark:text-white" />
          </ControlButton>
          <ControlButton 
            onClick={handleRedo} 
            title="Redo (Ctrl+Y)"
            disabled={!canRedo}
          >
            <Redo className="w-4 h-4 text-black dark:text-white" />
          </ControlButton>
          <ControlButton onClick={toggleExpandAll} title={allExpanded ? "Collapse All" : "Expand All"}>
            {allExpanded ? <ChevronDown className="w-4 h-4 text-black dark:text-white" /> : <ChevronRight className="w-4 h-4 text-black dark:text-white" />}
          </ControlButton>
          <ControlButton 
            onClick={() => {
              setIsInteractive(!isInteractive);
              if (isInteractive) {
                setSelectedNode(null);
                toast.success('Interactivity disabled');
              } else {
                toast.success('Interactivity enabled');
              }
            }} 
            title={isInteractive ? "Disable Interactivity" : "Enable Interactivity"}
          >
            {isInteractive ? <Unlock className="w-4 h-4 text-black dark:text-white" /> : <Lock className="w-4 h-4 text-black dark:text-white" />}
          </ControlButton>
        </Controls>
      </ReactFlow>

      <div className="absolute top-4 left-4">
        <Button
          onClick={addNewNode}
          size="sm"
          className="shadow-lg"
          disabled={!isInteractive}
        >
          <Plus className="w-4 h-4 mr-2" />
          Add Node
        </Button>
      </div>
      
      {selectedNode && isInteractive && (
        <div className={isMobile 
          ? "fixed inset-0 bg-card p-6 z-50 overflow-y-auto space-y-4" 
          : "absolute top-4 right-4 bg-card p-4 rounded-lg border border-border shadow-lg space-y-3 w-64"
        }>
          <div className="flex items-center justify-between">
            <h3 className={isMobile ? "text-lg font-semibold text-foreground" : "text-sm font-semibold text-foreground"}>Edit Node</h3>
            <button
              onClick={() => setSelectedNode(null)}
              className="text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Close"
            >
              <X className={isMobile ? "w-6 h-6" : "w-4 h-4"} />
            </button>
          </div>
          <div className="space-y-2">
            <label className={isMobile ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>Label</label>
            <input
              type="text"
              value={selectedNode.data.label}
              onChange={(e) => updateNodeLabel(selectedNode.id, e.target.value)}
              className={isMobile 
                ? "w-full px-4 py-3 bg-background border border-input rounded-md text-base"
                : "w-full px-3 py-2 bg-background border border-input rounded-md text-sm"
              }
            />
          </div>
          <div className="space-y-2">
            <label className={isMobile ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>Color</label>
            <input
              type="color"
              value={selectedNode.data.color || '#a855f7'}
              onChange={(e) => updateNodeColor(selectedNode.id, e.target.value)}
              className={isMobile ? "w-full h-12 rounded-md cursor-pointer" : "w-full h-10 rounded-md cursor-pointer"}
            />
          </div>
          <div className="space-y-2">
            <label className={isMobile ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>Parent Node</label>
            <select
              value={selectedNode.data.parentId || ''}
              onChange={(e) => updateNodeParent(selectedNode.id, e.target.value)}
              className={isMobile 
                ? "w-full px-4 py-3 bg-background border border-input rounded-md text-base"
                : "w-full px-3 py-2 bg-background border border-input rounded-md text-sm"
              }
            >
              <option value="">None</option>
              {nodes
                .filter(n => n.id !== selectedNode.id)
                .sort((a, b) => a.data.label.localeCompare(b.data.label))
                .map(node => (
                  <option key={node.id} value={node.id}>
                    {node.data.label}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className={isMobile ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>Layer</label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                size={isMobile ? "default" : "sm"}
                onClick={() => sendToFront(selectedNode.id)}
                className="w-full"
              >
                <ArrowUpToLine className="w-4 h-4 mr-1" />
                To Front
              </Button>
              <Button
                variant="outline"
                size={isMobile ? "default" : "sm"}
                onClick={() => sendToBack(selectedNode.id)}
                className="w-full"
              >
                <ArrowDownToLine className="w-4 h-4 mr-1" />
                To Back
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-2">
              <label className={isMobile ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>Width</label>
              <input
                type="number"
                value={Number(selectedNode.style?.width) || 150}
                onChange={(e) => updateNodeSize(selectedNode.id, Number(e.target.value), Number(selectedNode.style?.height) || 80)}
                className={isMobile 
                  ? "w-full px-4 py-3 bg-background border border-input rounded-md text-base"
                  : "w-full px-3 py-2 bg-background border border-input rounded-md text-sm"
                }
                min="100"
              />
            </div>
            <div className="space-y-2">
              <label className={isMobile ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>Height</label>
              <input
                type="number"
                value={Number(selectedNode.style?.height) || 80}
                onChange={(e) => updateNodeSize(selectedNode.id, Number(selectedNode.style?.width) || 150, Number(e.target.value))}
                className={isMobile 
                  ? "w-full px-4 py-3 bg-background border border-input rounded-md text-base"
                  : "w-full px-3 py-2 bg-background border border-input rounded-md text-sm"
                }
                min="50"
              />
            </div>
          </div>
          <div className="pt-2 border-t border-border flex justify-center">
            <Button
              variant="outline"
              size={isMobile ? "default" : "sm"}
              onClick={() => deleteNode(selectedNode.id)}
              className="w-1/2 hover:bg-destructive hover:text-destructive-foreground hover:border-destructive"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Delete Node
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});
