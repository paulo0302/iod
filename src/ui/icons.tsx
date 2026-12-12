import { NodeType } from '../doc/types';

const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const S = ({ children, size = 16 }: { children: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const Icon = {
  move: () => <S><path d="M3 2.5 12 7l-4 1.2L6 12.5z" /></S>,
  textLeft: () => <S><path d="M2.5 4h11M2.5 8h7M2.5 12h9" /></S>,
  textCenter: () => <S><path d="M2.5 4h11M4.5 8h7M3.5 12h9" /></S>,
  textRight: () => <S><path d="M2.5 4h11M6.5 8h7M4.5 12h9" /></S>,
  textJustify: () => <S><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></S>,
  scale: () => <S><rect x="2.5" y="6.5" width="7" height="7" rx="1" /><path d="M8 2.5h5.5V8M13.5 2.5 8.5 7.5" /></S>,
  slice: () => <S><path d="M3 13 13 3M5 2.5v8.5h8.5" /></S>,
  pencil: () => <S><path d="M10.5 2.5 13.5 5.5 6 13H3v-3z" /><path d="M9 4l3 3" /></S>,
  annotate: () => <S><path d="M3 3h10v7H8.5L5 13v-3H3z" /><path d="M5.5 5.5h5M5.5 7.7h3" /></S>,
  measure: () => <S><path d="M2.5 5v6M13.5 5v6M2.5 8h11" /><path d="M5 6.5 2.5 8 5 9.5M11 6.5 13.5 8 11 9.5" /></S>,
  actions: () => <S><path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.8 1.8M10.2 10.2 12 12M12 4l-1.8 1.8M5.8 10.2 4 12" /></S>,
  design: () => <S><path d="M3 13l1.2-3.6L10.6 3a1.4 1.4 0 0 1 2 2L6.2 11.4z" /></S>,
  proto: () => <S><circle cx="4" cy="4" r="1.5" /><path d="M5.5 4H10a2.5 2.5 0 0 1 0 5H6a2.5 2.5 0 0 0 0 5h6" /><path d="m10.5 12 1.8 2-1.8 2" /></S>,
  hand: () => <S><path d="M5.5 8V3.6a1 1 0 0 1 2 0V7m0-4.2a1 1 0 0 1 2 0V7m0-3a1 1 0 0 1 2 0v5.5c0 2.6-1.6 4.5-4.2 4.5-2 0-3-1-4-2.6L2 9.6a1 1 0 0 1 1.7-1L5.5 10" /></S>,
  frame: () => <S><path d="M5 2v12M11 2v12M2 5h12M2 11h12" /></S>,
  rect: () => <S><rect x="2.5" y="3.5" width="11" height="9" rx="1" /></S>,
  ellipse: () => <S><ellipse cx="8" cy="8" rx="5.5" ry="5" /></S>,
  line: () => <S><path d="M3 13 13 3" /></S>,
  arrow: () => <S><path d="M3 13 13 3M7.5 3H13v5.5" /></S>,
  polygon: () => <S><path d="M8 2.5 14 13H2z" /></S>,
  star: () => <S><path d="m8 2 1.8 3.8 4.2.6-3 2.9.7 4.1L8 11.5l-3.7 1.9.7-4.1-3-2.9 4.2-.6z" /></S>,
  text: () => <S><path d="M3 4V3h10v1M8 3v10M6 13h4" /></S>,
  section: () => <S><rect x="2.5" y="4.5" width="11" height="9" rx="1" /><path d="M2.5 2.5h5" /></S>,
  mask: () => <S><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><circle cx="8" cy="8" r="3" fill="currentColor" /></S>,
  grid: () => <S><rect x="2.5" y="2.5" width="11" height="11" rx="1" /><path d="M6.2 2.5v11M9.8 2.5v11" /></S>,
  group: () => <S><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" strokeDasharray="2 2" /></S>,
  page: () => <S><path d="M4 2h5l3 3v9H4z" /></S>,
  eye: () => <S><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.8" /></S>,
  eyeOff: () => <S><path d="M2 2l12 12M6.6 3.7A6 6 0 0 1 8 3.5c4.1 0 6.5 4.5 6.5 4.5a11 11 0 0 1-1.8 2.3M4.3 4.9A11 11 0 0 0 1.5 8s2.4 4.5 6.5 4.5a6 6 0 0 0 2.7-.6" /></S>,
  lock: () => <S><rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></S>,
  unlock: () => <S><rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1" /></S>,
  plus: () => <S><path d="M8 3v10M3 8h10" /></S>,
  minus: () => <S><path d="M3 8h10" /></S>,
  effect: () => <S><circle cx="8" cy="8" r="2.5" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" /></S>,
  chevron: () => <S size={12}><path d="m6 4 4 4-4 4" /></S>,
  caret: () => <S size={10}><path d="m4 6 4 4 4-4" /></S>,
  trash: () => <S><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9" /></S>,
  alignLeft: () => <S><path d="M2.5 2v12M5 5h8v2.5H5zM5 9.5h5V12H5z" /></S>,
  alignHC: () => <S><path d="M8 2v12M4 5h8v2.5H4zM5.5 9.5h5V12h-5z" /></S>,
  alignRight: () => <S><path d="M13.5 2v12M3 5h8v2.5H3zM6 9.5h5V12H6z" /></S>,
  alignTop: () => <S><path d="M2 2.5h12M5 5v8h2.5V5zM9.5 5v5H12V5z" /></S>,
  alignVC: () => <S><path d="M2 8h12M5 4v8h2.5V4zM9.5 5.5v5H12v-5z" /></S>,
  alignBottom: () => <S><path d="M2 13.5h12M5 3v8h2.5V3zM9.5 6v5H12V6z" /></S>,
  rotate: () => <S><path d="M12.5 8A4.5 4.5 0 1 1 8 3.5h2.5M9 1.5l2 2-2 2" /></S>,
  radius: () => <S><path d="M3 13V8a5 5 0 0 1 5-5h5" /></S>,
  opacity: () => <S><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor" stroke="none" /></S>,
  menu: () => <S><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></S>,
  pen: () => <S><path d="M8 2.5 12 9l-2.5 4.5h-3L4 9z" /><circle cx="8" cy="8.6" r="1.1" /><path d="M8 2.5v5" /></S>,
  vector: () => <S><path d="M3 12c2-7 8-9 10-8" /><rect x="1.8" y="10.8" width="2.4" height="2.4" /><rect x="11.8" y="2.8" width="2.4" height="2.4" /></S>,
  close: () => <S><path d="m4 4 8 8M12 4l-8 8" /></S>,
  file: () => <S><path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3" /></S>,
  assets: () => <S><circle cx="8" cy="8" r="5.5" /><path d="M8 5.5v5M5.5 8h5" /></S>,
  tools: () => <S><rect x="2.5" y="5" width="11" height="8" rx="1" /><path d="M6 5V3.5h4V5M2.5 8.5h11M8 7.5v2" /></S>,
  home: () => <S><path d="M2.5 7.5 8 3l5.5 4.5M4 6.5V13h3v-3.5h2V13h3V6.5" /></S>,
  search: () => <S><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></S>,
  folder: () => <S><path d="M2 4.5h4l1.5 1.5H14v6.5H2z" /></S>,
  dots: () => <S><circle cx="4" cy="8" r=".8" fill="currentColor" /><circle cx="8" cy="8" r=".8" fill="currentColor" /><circle cx="12" cy="8" r=".8" fill="currentColor" /></S>,
  history: () => <S><path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.2h2.2M8 5v3l2 1.5" /></S>,
  union: () => <S><path d="M2.5 2.5h7v4h4v7h-7v-4h-4z" fill="currentColor" fillOpacity=".35" /></S>,
  subtract: () => <S><path d="M2.5 2.5h7v4h-3v3h-4z" fill="currentColor" fillOpacity=".35" /><path d="M6.5 6.5h7v7h-7z" strokeDasharray="1.5 1.5" /></S>,
  intersect: () => <S><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" /><path d="M6.5 6.5h3v3h-3z" fill="currentColor" /></S>,
  exclude: () => <S><path d="M2.5 2.5h7v4h-3v3h-4zM9.5 9.5h-3v4h7v-7h-4z" fill="currentColor" fillOpacity=".35" /><path d="M2.5 2.5h7v7h-7zM6.5 6.5h7v7h-7z" /></S>,
  flatten: () => <S><path d="M3 12.5 8 3l5 9.5z" /><circle cx="8" cy="3" r="1" fill="currentColor" /><circle cx="3" cy="12.5" r="1" fill="currentColor" /><circle cx="13" cy="12.5" r="1" fill="currentColor" /></S>,
  component: () => <S><path d="M8 1.8 10.2 4 8 6.2 5.8 4zM8 9.8l2.2 2.2L8 14.2 5.8 12zM4 5.8 6.2 8 4 10.2 1.8 8zM12 5.8 14.2 8 12 10.2 9.8 8z" /></S>,
  instance: () => <S><path d="M8 2.2 13.8 8 8 13.8 2.2 8z" /></S>,
  styles: () => <S><circle cx="5" cy="5" r="1.6" /><circle cx="11" cy="5" r="1.6" /><circle cx="5" cy="11" r="1.6" /><circle cx="11" cy="11" r="1.6" /></S>,
  detach: () => <S><path d="M6.5 9.5 9.5 6.5M7 4.5l1.2-1.2a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.2 1.2a2.5 2.5 0 0 1-3.5-3.5L5.5 8M2.5 2.5l2 2M13.5 13.5l-2-2" /></S>,
  variable: () => <S><path d="M5 2.5C3.5 3.5 3 5.5 3 8s.5 4.5 2 5.5M11 2.5c1.5 1 2 3 2 5.5s-.5 4.5-2 5.5M6 5.5l4 5M10 5.5l-4 5" /></S>,
  comment: () => <S><path d="M3 3.5h10v7.5H7.5L4.5 13.5V11H3z" /></S>,
  check: () => <S><path d="m3.5 8.5 3 3 6-7" /></S>,
  branch: () => <S><circle cx="5" cy="3.5" r="1.5" /><circle cx="5" cy="12.5" r="1.5" /><circle cx="11" cy="5.5" r="1.5" /><path d="M5 5v6M11 7c0 2.5-6 1.5-6 4" /></S>,
  library: () => <S><path d="M2.5 3h3v10h-3zM6.5 3h3v10h-3zM10.4 3.6l2.5-.7 2.4 9.5-2.5.7z" /></S>,
  send: () => <S><path d="M8 13V3.5M4 7.5l4-4 4 4" /></S>,
  code: () => <S><path d="m5.5 4.5-3.5 3.5 3.5 3.5M10.5 4.5l3.5 3.5-3.5 3.5M9 3 7 13" /></S>,
  play: () => <S><path d="M5 3.2v9.6L12.5 8z" /></S>,
  image: () => <S><rect x="2.5" y="3" width="11" height="10" rx="1" /><circle cx="6" cy="6.5" r="1.2" /><path d="m2.5 11.5 3.5-3 3 2.5 2-1.5 2.5 2" /></S>,
};

export function TypeIcon({ type }: { type: NodeType }) {
  switch (type) {
    case 'FRAME':
      return <Icon.frame />;
    case 'SECTION':
      return <Icon.section />;
    case 'SLICE':
      return <Icon.slice />;
    case 'GROUP':
      return <Icon.group />;
    case 'ELLIPSE':
      return <Icon.ellipse />;
    case 'LINE':
      return <Icon.line />;
    case 'POLYGON':
      return <Icon.polygon />;
    case 'STAR':
      return <Icon.star />;
    case 'TEXT':
      return <Icon.text />;
    case 'VECTOR':
      return <Icon.vector />;
    case 'BOOLEAN':
      return <Icon.union />;
    case 'PAGE':
      return <Icon.page />;
    default:
      return <Icon.rect />;
  }
}
