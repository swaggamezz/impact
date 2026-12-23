function Turbine({
  x,
  y,
  h,
  angle,
}: {
  x: number
  y: number
  h: number
  angle: number
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${h / 180})`}>
      <path d="M-5 180L-2 0H2L6 180" fill="#dcf6e8" />
      <path d="M0 180L0 0H2L6 180" fill="#8bcfc4" />
      <g transform={`rotate(${angle})`}>
        {[0, 120, 240].map((a) => (
          <g key={a} transform={`rotate(${a})`}>
            <path
              d="M-1 0L-5 -24 Q-6 -38 2 -110 Q4 -124 5 -112 L3 -20 L1 0"
              fill="#f3fff2"
            />
            <path d="M0 0L0 -25L5 -112L3 -20Z" fill="#b9e8d9" />
          </g>
        ))}
      </g>
      <circle r="6.8" fill="#b4e6d8" />
      <circle cx="-1" cy="-1" r="5" fill="#fffef2" />
    </g>
  )
}
export function Landscape() {
  return (
    <svg
      className="landscape"
      viewBox="0 0 720 320"
      fill="none"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x1="0%" y1="0%" x2="95%" y2="35%">
          <stop stopColor="#006766" />
          <stop offset="1" stopColor="#73d4c2" />
        </linearGradient>
        <linearGradient id="fade">
          <stop stopColor="#006766" />
          <stop offset=".44" stopColor="#006766" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="hill">
          <stop stopColor="#139d88" />
          <stop offset="1" stopColor="#a1e390" />
        </linearGradient>
        <linearGradient id="hill2">
          <stop stopColor="#006766" />
          <stop offset="1" stopColor="#13a082" />
        </linearGradient>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#fff8c6" />
          <stop offset="1" stopColor="#ffe99d" />
        </linearGradient>
        <pattern
          id="cells"
          width="31"
          height="19"
          patternUnits="userSpaceOnUse"
        >
          <rect
            width="31"
            height="19"
            fill="#064961"
            stroke="#92d7ca"
            strokeWidth="1.5"
          />
          <path d="M0 9.5H31M15 0V19" stroke="#579baf" strokeWidth=".6" />
        </pattern>
        <g id="tree">
          <path d="M-1 0V-8C-13 -6 -6 -30 0 -33C6 -29 12 -7 1 -8V0Z" />
        </g>
      </defs>
      <path fill="url(#sky)" d="M0 0H720V320H0Z" />
      <circle cx="552" cy="161" r="123" fill="#fbffd6" opacity=".07" />
      <circle cx="552" cy="161" r="92" fill="#fbffd6" opacity=".12" />
      <circle cx="552" cy="161" r="67" fill="url(#sun)" />
      <g fill="#e1fff0" opacity=".44">
        <path d="M610 78q10 -4 21 -4q11 -15 29 -6q26 -37 59 0l32 10Z" />
        <path d="M221 109q14 -6 33 -6q13 -20 36 -11q26 -28 50 6q30 -5 43 11Z" />
        <path d="M423 132q20 -4 39 -5q19 -17 40 0l47 5Z" />
      </g>
      <path
        stroke="#095659"
        strokeWidth="1.9"
        strokeLinecap="round"
        d="M309 57q6 -1 10 5q2 -6 8 -7M344 42q5 0 7 4q2 -5 7 -6M499 62q6 -1 9 4q2 -6 9 -7M531 44q4 0 7 4q2 -5 7 -5"
      />
      <path d="M0 202Q113 146 275 186T580 170T761 145V320H0Z" fill="#83d6af" />
      <path
        d="M0 216Q172 234 306 199T571 191T750 181V320H0Z"
        fill="url(#hill)"
      />
      <Turbine x={258} y={142} h={79} angle={21} />
      <Turbine x={603} y={125} h={101} angle={-15} />
      <path d="M0 235Q113 173 293 215T620 196T760 203V320H0Z" fill="#38b38b" />
      <path d="M367 256Q540 183 760 208V320H350Z" fill="#75ce87" />
      <g fill="#13765f">
        {[272, 282, 296, 305, 490, 502, 519, 644, 655, 670, 687, 700, 713].map(
          (x, i) => (
            <use
              key={x}
              href="#tree"
              transform={`translate(${x} ${x > 600 ? 209 : x > 400 ? 229 : 224}) scale(${0.5 + (i % 3) * 0.22})`}
            />
          ),
        )}
      </g>
      <Turbine x={415} y={115} h={140} angle={9} />
      <path
        d="M0 220Q233 163 472 256Q567 297 720 265V320H0Z"
        fill="url(#hill2)"
      />
      <path d="M181 320Q469 230 720 219V320Z" fill="#138364" />
      <path
        d="M289 320Q482 243 720 229M325 320Q511 249 720 239M370 320Q561 252 720 251"
        stroke="#5abe80"
        strokeWidth="4"
        opacity=".6"
      />
      <path d="M0 259Q190 213 428 282T757 248V320H0Z" fill="#005952" />
      <g fill="#004e4d">
        {[208, 228, 247, 261, 288, 305, 334, 354, 367, 378, 457, 472, 483].map(
          (x, i) => (
            <use
              key={x}
              href="#tree"
              transform={`translate(${x} ${235 + x * 0.13}) scale(${0.7 + (i % 3) * 0.38})`}
            />
          ),
        )}
      </g>
      <g transform="translate(537 248) rotate(-5)">
        <path
          d="M3 43V78M96 42V82M130 42V92M205 45V109"
          stroke="#00444c"
          strokeWidth="5"
        />
        <g transform="skewX(-31)" stroke="#c0ebdc" strokeWidth="2">
          <rect width="124" height="57" fill="url(#cells)" />
          <rect x="131" width="124" height="57" fill="url(#cells)" />
        </g>
      </g>
      <path d="M410 320Q590 281 723 296V320Z" fill="#004d47" />
      <path fill="url(#fade)" d="M0 0H720V320H0Z" />
    </svg>
  )
}
