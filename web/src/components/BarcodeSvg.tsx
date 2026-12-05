import React from 'react';

export function BarcodeSvg({ value, label }: { value: string; label?: string }) {
  const bars = value.split('').map((ch, idx) => {
    const code = ch.charCodeAt(0);
    return { x: 8 + idx * 11, w: (code % 3) + 1.5 };
  });

  return (
    <div className="inline-flex flex-col items-center p-2 bg-white border border-[#E2E8F0] rounded-lg">
      <svg width="165" height="44" viewBox="0 0 165 44" aria-label={`Barcode ${value}`}>
        {bars.map((b, i) => (
          <rect key={i} x={b.x} y={4} width={b.w} height={28} fill="#0F172A" />
        ))}
        <text x="82" y="42" textAnchor="middle" fontSize="9" fontFamily="monospace" fill="#475569">
          {value}
        </text>
      </svg>
      {label && <span className="text-[10px] font-semibold mt-0.5 text-[#0F172A]">{label}</span>}
    </div>
  );
}
