// Import React tools for state, events, or rendering.
import { Pause, Play } from 'lucide-react';
import { useState, memo, type ReactNode } from 'react';

// Draw the small book-and-sparkle mark as SVG paths.
export function LibraryMark() {
  return <svg aria-hidden="true" viewBox="0 0 40 40" fill="currentColor" width="38" height="38">
    <path d="M20 0Q21 11 29 12Q21 13 20 23Q19 13 11 12Q19 11 20 0M31 0Q31 5 36 6Q31 7 31 12Q30 7 26 6Q30 5 31 0" />
    <path d="M5 10Q16 17 19 30L5 21ZM35 10Q24 17 21 30L35 21ZM1 18 1 28Q10 29 20 37Q30 29 39 28V18L37 20V25Q27 26 20 34Q13 26 3 25V20Z" />
  </svg>;
}

// Keep all environmental layers in the engraving’s coordinate system as the container resizes.
export const LibraryChart = memo(function LibraryChart() {
  const [paused, setPaused] = useState(false);
  return <>
    <button type="button" className="tide-control" aria-label={paused ? 'Resume scenery' : 'Pause scenery'}
      onClick={() => setPaused(value => !value)}>
      {paused ? <Play size={16} /> : <Pause size={16} />}
    </button>
    <div className="chart" data-paused={paused} aria-hidden="true">
    <div className="coast">
      <img src="/library/night.webp" alt="" fetchPriority="high" />
      <i className="beacon" />
      <i className="lamp" />
      <i className="mist" />
      <i className="tide" />
      <i className="moon" />
    </div>
    {/* Draw the map grid and contour lines over the image. */}
    <svg className="chart-lines" viewBox="0 0 1000 360" preserveAspectRatio="xMinYMid slice" fill="none">
      <defs>
        {/* Build a reusable ridge by drawing copies of one path at different sizes and angles. */}
        <g id="chart-ridge">
          {Array.from({ length: 24 }, (_, i) => (
            <path key={i} strokeWidth={i % 5 ? 0.85 : 1.6}
              transform={`rotate(${i * 1.35}) scale(${0.21 + i * 0.053})`}
              d="M-260 0C-260-80-200-60-150-130S-45-230 40-165S130-150 170-100S155 10 225 55S265 175 125 155S-45 260-125 145S-260 110-260 0Z"/>
          ))}
        </g>
        {/* Define one square of the map grid so the browser can repeat it. */}
        <pattern id="chart-grid" width="54" height="54" patternUnits="userSpaceOnUse">
          <path d="M0 54V0H54" strokeWidth=".5" />
          <path d="M24 27H30M27 24V30" />
        </pattern>
      </defs>
      {/* Fill the whole map rectangle with the repeating grid pattern. */}
      <rect width="1000" height="360" fill="url(#chart-grid)" />
      <use href="#chart-ridge" transform="translate(-80 -65) rotate(-40)" />
      <use href="#chart-ridge" transform="translate(380 520) rotate(28) scale(1.75 1.1)" />
      <use href="#chart-ridge" transform="translate(785 -154) rotate(6)" />
    </svg>
    {/* Draw a curved route and mark stops along it with dots. */}
    <svg className="chart-route" viewBox="0 0 480 200" preserveAspectRatio="none" fill="none">
      {/* Treat the path as one unit long so the stylesheet can animate how much is visible. */}
      <path pathLength="1" d="M0 158C48 172 126 192 167 135S242 25 299 62S400 144 480 12" />
      <circle cx="0" cy="158" r="4" />
      <circle cx="167" cy="135" r="4" />
      <circle cx="299" cy="62" r="4" />
      <circle className="chart-light" cx="480" cy="12" r="6" />
    </svg>
    {/* Draw the compass above the other map layers. */}
    <svg className="chart-rose" viewBox="-66 -66 132 132" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round">
      {/* Two pen passes, with slight variations in the rim and the four points. */}
      <path pathLength="1" d="M-5-46C19-49 45-30 46-2S27 45 1 46S-47 28-46-1S-29-44-2-46"/>
      <path pathLength="1" opacity=".65" d="M-42-15C-25-62 45-51 44 1S-28 61-43 13Q-47-4-41-17"/>
      <circle className="rose-ticks" r="39" strokeLinecap="butt" strokeDasharray="1.25 3.85" strokeWidth="4"/>
      <path pathLength="1" d="M-1-33C44-34 45 34 0 33S-44-34 2-33"/>
      {/* Turn the same drawing to make the four compass points. */}
      {[0, 89, 180, 271].map(angle => <g key={angle} transform={`rotate(${angle})`}>
        <path pathLength="1" d="M-6-11L-26-26L-11-5M-9-9Q-4-32 0-62Q6-28 10-9L0 0L-10-10"/>
        <path pathLength="1" strokeWidth="1.6" d="M0-60L-.5-4"/>
        <path className="rose-hatch" strokeWidth="1.4"
          d="M-1-47L0-48M-2-40L0-42M-3-34L0-37M-4-28L0-32M-5-22L0-27M-6-16L0-22M-8-10L0-17M-6-7L0-12M-3-4L0-7"/>
      </g>)}
      <circle className="rose-hatch" r="5" fill="var(--charcoal)" strokeWidth="2"/>
    </svg>
  </div></>;
});

// Project forms add a journal in the foreground of the coast.
export function AccountSpread({ children, journal = false }: { children: ReactNode; journal?: boolean }) {
  return <div className={journal ? "account-spread project-spread" : "account-spread"}>
    <div className="account-plate"><LibraryChart /></div>
    <div className="account-page">{children}</div>
  </div>;
}
