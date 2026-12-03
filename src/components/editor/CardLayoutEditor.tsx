"use client";
import { useRef } from "react";
import type { CardMakerProps } from "@/shared/types";
import { CARD_DEFAULT_ART, CARD_DEFAULT_LAYOUT } from "@/shared/blocks";
import { cleanSrc } from "@/shared/image";
import { CARD_H, CARD_W } from "@/shared/render/CardMaker";

type Photo = CardMakerProps["photo"];
type Name = CardMakerProps["name"];

const clamp = (n: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, n)));

function Range({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="adm-label">
      <span className="flex justify-between">{label}<span className="font-mono text-xs text-zinc-500">{value}px</span></span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-brand-500" />
    </label>
  );
}

/**
 * Posiciona o círculo da foto e a faixa do nome sobre a arte, arrastando direto na miniatura.
 * As medidas ficam na escala da arte (1080×1920).
 */
export function CardLayoutEditor({ art, photo, name, onChange }: { art?: string; photo: Photo; name: Name; onChange: (patch: { photo?: Photo; name?: Name }) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ what: "photo" | "name"; x: number; y: number; ox: number; oy: number } | null>(null);
  const src = cleanSrc(art) || CARD_DEFAULT_ART;
  const nameH = name.size * 1.5;

  function start(what: "photo" | "name", e: React.PointerEvent) {
    e.preventDefault();
    const o = what === "photo" ? photo : name;
    drag.current = { what, x: e.clientX, y: e.clientY, ox: o.x, oy: o.y };
    svgRef.current?.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    const box = svgRef.current?.getBoundingClientRect();
    if (!d || !box) return;
    const k = CARD_W / box.width;
    const x = clamp(d.ox + (e.clientX - d.x) * k, 0, CARD_W);
    const y = clamp(d.oy + (e.clientY - d.y) * k, 0, CARD_H);
    if (d.what === "photo") onChange({ photo: { ...photo, x, y } });
    else onChange({ name: { ...name, x, y } });
  }
  const end = () => (drag.current = null);

  return (
    <div className="flex flex-col gap-3">
      <div className="adm-label">
        Posição da foto e do nome
        <div className="relative mx-auto w-48 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-800" style={{ aspectRatio: "9 / 16" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className="absolute inset-0 h-full w-full object-fill" draggable={false} />
          <svg ref={svgRef} viewBox={`0 0 ${CARD_W} ${CARD_H}`} className="absolute inset-0 h-full w-full touch-none select-none" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
            <circle cx={photo.x} cy={photo.y} r={photo.r} fill="rgb(56 189 248 / .35)" stroke="#0284c7" strokeWidth={8} strokeDasharray="24 14" className="cursor-move" onPointerDown={(e) => start("photo", e)} />
            <rect x={name.x - name.w / 2} y={name.y - nameH / 2} width={name.w} height={nameH} rx={nameH / 2} fill="rgb(250 204 21 / .4)" stroke="#ca8a04" strokeWidth={8} strokeDasharray="24 14" className="cursor-move" onPointerDown={(e) => start("name", e)} />
            <text x={name.x} y={name.y} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(name.size, 70)} fontWeight={800} fill={name.color} pointerEvents="none">NOME</text>
          </svg>
        </div>
        <span className="adm-help">Arraste o círculo azul (foto) e a faixa amarela (nome) para os lugares certos da arte.</span>
      </div>
      <Range label="Tamanho do círculo da foto (raio)" value={photo.r} min={40} max={540} onChange={(r) => onChange({ photo: { ...photo, r } })} />
      <Range label="Largura máxima do nome" value={name.w} min={100} max={1060} onChange={(w) => onChange({ name: { ...name, w } })} />
      <Range label="Tamanho da letra do nome" value={name.size} min={20} max={160} onChange={(size) => onChange({ name: { ...name, size } })} />
      <button type="button" className="adm-btn-ghost adm-btn-sm self-start" onClick={() => onChange({ photo: { ...CARD_DEFAULT_LAYOUT.photo }, name: { ...CARD_DEFAULT_LAYOUT.name } })}>
        Voltar às posições da arte padrão
      </button>
    </div>
  );
}
