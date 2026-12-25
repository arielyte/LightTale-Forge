import { memo } from 'react';

// A fixed chart below the Flow surface. Nothing here subscribes to pan or zoom.
export const BoardMap = memo(function BoardMap() {
  return <svg className="board-map" viewBox="0 0 800 800" preserveAspectRatio="xMidYMid slice"
    fill="none" stroke="currentColor" aria-hidden="true">
    <defs>
      <g id="board-island">
        {Array.from({ length: 19 }, (_, i) =>
          <path key={i} vectorEffect="non-scaling-stroke" strokeWidth={i % 5 ? .75 : 1.4}
            transform={`rotate(${i * 1.5}) scale(${.34 + i * .055})`}
            d="M-260 0C-260-80-200-60-150-130S-45-230 40-165S130-150 170-100S155 10 225 55S265 175 125 155S-45 260-125 145S-260 110-260 0Z" />)}
      </g>
    </defs>
    <use href="#board-island" transform="translate(50 -52) rotate(-35)"/>
    <use href="#board-island" transform="translate(848 575) rotate(60)"/>
    <use href="#board-island" transform="translate(-110 860)"/>
    <g transform="translate(654 148)" strokeWidth="1.4">
      <circle r="59"/><circle r="51" strokeDasharray="1 4" strokeWidth="6"/>
      {[0,90,180,270].map(angle => <g key={angle} transform={`rotate(${angle})`}>
        <path d="M0 0L-34 -34L-9 -16M-12 -12L0 -84L12 -12L0 0Z"/>
        <path fill="currentColor" d="M0 0L-12 -12L0 -84Z"/>
      </g>)}
    </g>
  </svg>;
});
