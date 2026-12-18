// Draws a tile surface in CSS so no image files are needed. Replace with product photos later.
export default function TileSwatch({ color, pattern, ratio = '1 / 1' }) {
  const lt = `color-mix(in srgb, ${color} 72%, white)`;
  const dk = `color-mix(in srgb, ${color} 80%, black)`;
  const bg = {
    plain: { background: `linear-gradient(135deg, ${lt}, ${color})` },
    checker: { background: `repeating-conic-gradient(${color} 0 25%, ${lt} 0 50%) 0 0 / 50% 50%` },
    hex: { background: `radial-gradient(circle at 50% 50%, ${lt} 0 28%, transparent 30%) 0 0 / 34% 34%, ${color}` },
    plank: { background: `repeating-linear-gradient(90deg, ${color} 0 22%, ${dk} 22% 23%, ${lt} 23% 45%, ${dk} 45% 46%)` },
    marble: { background: `linear-gradient(115deg, transparent 40%, rgba(255,255,255,.55) 42%, transparent 44%), linear-gradient(60deg, transparent 60%, rgba(0,0,0,.12) 61%, transparent 63%), linear-gradient(135deg, ${lt}, ${color})` },
    speck: { background: `radial-gradient(rgba(255,255,255,.45) 1px, transparent 1.5px) 0 0 / 11px 11px, radial-gradient(rgba(0,0,0,.3) 1px, transparent 1.5px) 5px 6px / 13px 13px, ${color}` },
    brick: { background: `linear-gradient(${dk} 0 0) 0 33% / 100% 2px no-repeat, linear-gradient(${dk} 0 0) 0 66% / 100% 2px no-repeat, linear-gradient(${dk} 0 0) 50% 0 / 2px 33% no-repeat, linear-gradient(${dk} 0 0) 25% 33% / 2px 33% no-repeat, linear-gradient(${dk} 0 0) 75% 66% / 2px 34% no-repeat, ${color}` },
    floral: { background: `radial-gradient(circle at 50% 50%, ${lt} 0 14%, ${dk} 15% 18%, transparent 19%) 0 0 / 50% 50%, radial-gradient(circle at 0 0, ${lt} 0 10%, transparent 11%) 0 0 / 50% 50%, ${color}` },
  }[pattern] || { background: color };
  return <div className="swatch" style={{ aspectRatio: ratio, ...bg }} role="img" aria-label={`${pattern} tile in ${color}`} />;
}
