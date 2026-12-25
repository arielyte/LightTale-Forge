export const sceneStatuses = ['Outline', 'Draft', 'Revised'] as const;
export type SceneStatus = (typeof sceneStatuses)[number];

export const manuscriptLimits = { title: 120, text: 40_000 };

export interface Position {
  x: number;
  y: number;
}

export interface SceneFields {
  title: string;
  text: string;
  status: SceneStatus;
}

export interface SavedScene extends SceneFields {
  id: string;
  order: number;
  revision: number;
  boardNode: { id: string; position: Position };
}

export interface SavedChapter {
  id: string;
  title: string;
  order: number;
  scenes: SavedScene[];
}

export interface WorkspaceData {
  orderRevision: number;
  title: string;
  chapters: SavedChapter[];
  notes: SavedNote[];
  connections: SavedConnection[];
  boardViewport: Viewport;
}

export interface Viewport extends Position { zoom: number }
export interface SavedNote {
  id: string;
  title: string;
  text: string;
  revision: number;
  boardNode: { id: string; position: Position };
}
export interface SavedConnection {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  label: string;
  revision: number;
}
