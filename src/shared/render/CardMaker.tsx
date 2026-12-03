"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CardMakerProps } from "../types";
import { CARD_DEFAULT_ART, CARD_DEFAULT_LAYOUT } from "../blocks";
import { cleanSrc } from "../image";

/** Tamanho final do card (Stories, 9:16). */
export const CARD_W = 1080;
export const CARD_H = 1920;
const NAME_FONT = "CardName";
const NAME_FONT_URL = "/eu-vou/card-name.woff2";
const MAX_NAME = 26;

let fontPromise: Promise<unknown> | null = null;
/** Carrega uma vez a fonte do nome (a mesma da arte original). */
function loadNameFont() {
  if (typeof document === "undefined" || typeof FontFace === "undefined") return Promise.resolve();
  if (!fontPromise) {
    const face = new FontFace(NAME_FONT, `url(${NAME_FONT_URL}) format("woff2")`, { weight: "800", display: "block" });
    fontPromise = face.load().then((f) => document.fonts.add(f)).catch(() => undefined);
  }
  return fontPromise;
}

function readImage(file: File) {
  return new Promise<{ img: HTMLImageElement; url: string }>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => ok({ img, url: String(r.result) });
      img.onerror = fail;
      img.src = String(r.result);
    };
    r.onerror = fail;
    r.readAsDataURL(file);
  });
}

function slug(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * Card "Eu Vou": o visitante escolhe a foto (enquadra arrastando dentro do círculo), digita o nome
 * e gera um PNG 1080×1920 para baixar ou compartilhar nos Stories. Nada é enviado ao servidor.
 */
export function CardMaker({ props: p, preview, eventTitle }: { props: CardMakerProps; preview?: boolean; eventTitle?: string }) {
  const photo = { ...CARD_DEFAULT_LAYOUT.photo, ...p.photo };
  const nameBox = { ...CARD_DEFAULT_LAYOUT.name, ...p.name };
  const artSrc = cleanSrc(p.art) || CARD_DEFAULT_ART;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<{ src: string; img: HTMLImageElement | null } | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [name, setName] = useState("");
  const [fontReady, setFontReady] = useState(0);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [generated, setGenerated] = useState<{ key: string; url: string; blob: Blob; file: string; canShare: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  // Arte: carregada com CORS para o canvas poder ser exportado.
  useEffect(() => {
    let alive = true;
    const a = new Image();
    a.crossOrigin = "anonymous";
    a.onload = () => alive && setLoaded({ src: artSrc, img: a });
    a.onerror = () => alive && setLoaded({ src: artSrc, img: null });
    a.src = artSrc;
    return () => {
      alive = false;
    };
  }, [artSrc]);

  const art = loaded?.src === artSrc ? loaded.img : null;
  const artError = loaded?.src === artSrc && !loaded.img;

  useEffect(() => {
    loadNameFont().then(() => setFontReady((n) => n + 1));
  }, []);

  const draw = useCallback(() => {
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    ctx.clearRect(0, 0, CARD_W, CARD_H);
    // 1) foto por baixo (o círculo da arte é transparente)
    ctx.save();
    ctx.beginPath();
    ctx.arc(photo.x, photo.y, photo.r, 0, Math.PI * 2);
    ctx.clip();
    if (img) {
      const sc = Math.max((2 * photo.r) / img.width, (2 * photo.r) / img.height) * zoom;
      const w = img.width * sc;
      const h = img.height * sc;
      ctx.drawImage(img, photo.x - w / 2 + offset.x, photo.y - h / 2 + offset.y, w, h);
    } else {
      ctx.fillStyle = "#fdefd6";
      ctx.fillRect(photo.x - photo.r, photo.y - photo.r, 2 * photo.r, 2 * photo.r);
      ctx.fillStyle = "#e6cdb5";
      ctx.beginPath();
      ctx.arc(photo.x, photo.y - photo.r * 0.18, photo.r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(photo.x, photo.y + photo.r * 0.72, photo.r * 0.62, photo.r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // 2) arte por cima
    if (art) ctx.drawImage(art, 0, 0, CARD_W, CARD_H);
    // 3) nome
    const typed = name.trim();
    const text = (typed || "Seu nome aqui").toUpperCase();
    let size = nameBox.size;
    const font = (s: number) => `800 ${s}px ${NAME_FONT}, 'Arial Narrow', Arial, sans-serif`;
    ctx.font = font(size);
    while (ctx.measureText(text).width > nameBox.w && size > 20) ctx.font = font(--size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = nameBox.color;
    ctx.globalAlpha = typed ? 1 : 0.45;
    ctx.fillText(text, nameBox.x, nameBox.y + 2);
    ctx.globalAlpha = 1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [art, img, zoom, offset, name, fontReady, photo.x, photo.y, photo.r, nameBox.x, nameBox.y, nameBox.w, nameBox.size, nameBox.color]);

  useEffect(draw, [draw]);

  // O card gerado só vale enquanto foto, enquadramento, nome e arte forem os mesmos.
  const key = JSON.stringify([thumb?.length, thumb?.slice(-64), zoom, offset, name, artSrc, photo, nameBox]);
  const result = generated?.key === key ? generated : null;

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const { img: i, url } = await readImage(f);
      setImg(i);
      setThumb(url);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setPhotoMsg(null);
    } catch {
      setPhotoMsg("Não consegui abrir essa foto. Tente outra.");
    }
  }

  const scale = () => CARD_W / (frameRef.current?.clientWidth || CARD_W);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!img) return;
    e.preventDefault();
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const k = scale();
    setOffset({ x: d.ox + (e.clientX - d.x) * k, y: d.oy + (e.clientY - d.y) * k });
  };
  const onUp = () => (drag.current = null);

  // Zoom pela rodinha do mouse sobre a foto (listener não passivo para não rolar a página).
  const hitRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = hitRef.current;
    if (!el || !img) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(3, Math.max(1, z - e.deltaY * 0.001)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [img]);

  async function generate() {
    if (!img) {
      setPhotoMsg("Escolha sua foto primeiro");
      fileRef.current?.click();
      return;
    }
    const cv = canvasRef.current;
    if (!cv) return;
    setBusy(true);
    draw();
    try {
      const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/png"));
      if (!blob) throw new Error();
      const file = `${["eu-vou", slug(eventTitle || "").replace(/^eu-vou-?/, ""), slug(name.trim()) || "card"].filter(Boolean).join("-")}.png`;
      const canShare = typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [new File([blob], file, { type: "image/png" })] });
      setGenerated((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { key, url: URL.createObjectURL(blob), blob, file, canShare };
      });
      setTimeout(() => outRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    } catch {
      setPhotoMsg("Não foi possível gerar a imagem neste navegador. Tente outro navegador.");
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!result) return;
    try {
      await navigator.share({ files: [new File([result.blob], result.file, { type: "image/png" })] });
    } catch {
      /* compartilhamento cancelado */
    }
  }

  const hitR = photo.r * 1.06;

  return (
    <div className="fp-cardmaker grid items-start gap-6 text-left @3xl:grid-cols-2 @3xl:gap-10">
      <div className="fp-cardmaker-stage order-first flex flex-col items-center gap-3 @3xl:sticky @3xl:top-4 @3xl:order-last">
        <div ref={frameRef} className="fp-cardmaker-frame">
          <canvas ref={canvasRef} width={CARD_W} height={CARD_H} aria-label="Pré-visualização do card" />
          {img && (
            <div
              ref={hitRef}
              className="fp-cardmaker-hit"
              title="Arraste para enquadrar a foto"
              style={{ left: `${((photo.x - hitR) / CARD_W) * 100}%`, top: `${((photo.y - hitR) / CARD_H) * 100}%`, width: `${((2 * hitR) / CARD_W) * 100}%`, height: `${((2 * hitR) / CARD_H) * 100}%` }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            />
          )}
        </div>
        {artError && <p className="text-sm font-semibold text-red-700" role="alert">Não foi possível carregar a arte do card.{preview ? " Use uma imagem enviada para a Mídia (o Google Drive não permite gerar a imagem)." : ""}</p>}
        {result && (
          <div ref={outRef} className="fp-cardmaker-out flex flex-col items-center gap-3 text-center">
            <div className="fp-heading fp-h3">Card pronto!</div>
            {result.canShare && (
              <button type="button" onClick={share} data-track="card-eu-vou:compartilhar" className="fp-btn fp-btn-secondary w-full">Compartilhar nos Stories</button>
            )}
            <a href={result.url} download={result.file} data-track="card-eu-vou:baixar" className="fp-btn fp-btn-primary w-full">Baixar imagem</a>
            {/* A imagem gerada fica guardada (baixar/compartilhar) e só aparece se o download não funcionar. */}
            <details className="fp-cardmaker-fallback w-full text-sm">
              <summary>O download não funcionou?</summary>
              <p className="mt-2 opacity-75">Toque e segure a imagem abaixo e escolha “Salvar imagem”.</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={result.url} alt="Seu card Eu Vou" className="mx-auto mt-2 w-full max-w-60 rounded-xl shadow-md" />
            </details>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {p.title && <h2 className="fp-heading fp-h2">{p.title}</h2>}
        {p.intro && <p className="opacity-80">{p.intro}</p>}

        <div className="fp-card fp-form flex flex-col gap-3">
          <div className="fp-cardmaker-step"><span>1</span> Sua foto</div>
          <label className="fp-cardmaker-drop">
            <span className="fp-cardmaker-thumb" style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined} />
            <span className="flex flex-col">
              <b>{photoMsg ?? (img ? "Trocar foto" : "Toque para escolher uma foto")}</b>
              <span className="text-sm opacity-70">Depois arraste a foto dentro do círculo para enquadrar</span>
            </span>
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={onFile} />
          </label>
          <label>
            Zoom da foto
            <input type="range" min={1} max={3} step={0.01} value={zoom} disabled={!img} onChange={(e) => setZoom(Number(e.target.value))} className="fp-cardmaker-range" />
          </label>
        </div>

        <div className="fp-card fp-form flex flex-col gap-3">
          <div className="fp-cardmaker-step"><span>2</span> Seu nome</div>
          <input type="text" value={name} maxLength={MAX_NAME} placeholder="Digite seu nome" autoComplete="name" aria-label="Seu nome" onChange={(e) => setName(e.target.value)} />
        </div>

        <div className="fp-card fp-form flex flex-col gap-3">
          <div className="fp-cardmaker-step"><span>3</span> Gere e poste</div>
          <button type="button" onClick={generate} disabled={busy || artError} data-track="card-eu-vou:gerar" className="fp-btn fp-btn-primary fp-btn-lg w-full">
            {busy ? "Gerando…" : p.buttonLabel || "Gerar meu card"}
          </button>
          {p.handle && <p className="text-sm opacity-75">Poste nos Stories e marque <b>{p.handle}</b>.</p>}
        </div>

        <p className="text-xs opacity-60">Sua foto não é enviada para nenhum servidor: o card é montado no seu próprio aparelho.</p>
      </div>
    </div>
  );
}
