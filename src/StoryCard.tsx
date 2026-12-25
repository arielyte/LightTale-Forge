import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { FileText, StickyNote, GripHorizontal } from 'lucide-react';
import { type Card, wordCount } from './model';
export type StoryNode = Node<{
  card: Card;
  chapter: string;
  number: string;
  connectable: boolean;
}, 'story'>;
export default memo(function StoryCard({ data, selected }: NodeProps<StoryNode>) {
  const { card, chapter, number } = data;
  return <article className={`story-card ${card.kind} ${selected ? 'is-selected' : ''}`}>
    {data.connectable && <Handle type="target" position={Position.Left} title="Connect to this card" />}
    <div className="card-eyebrow">{card.kind === 'scene' ? <>
      <FileText size={12} />
      <span>{chapter} <b> / </b> SCENE {number}</span>
    </> : <>
      <StickyNote size={12} />
      <span>{card.title || 'Note'}</span>
    </>}<GripHorizontal className="grip" size={16} />
    </div>
    {card.kind === 'scene' && <h3>{card.title || 'Untitled scene'}</h3>}
    <p>{card.text || 'A little space for your next idea…'}</p>
    {card.kind === 'scene' && <footer>
      <span className={`status ${card.status.toLowerCase()}`}>
        <i />{card.status}</span>
      <span>{wordCount(card.text)} words</span>
    </footer>}
    {card.kind === 'note' && <span className="note-foot">A NOTE TO SELF</span>}
    {data.connectable && <Handle type="source" position={Position.Right} title="Drag to another card to connect" />}
  </article>;
});
