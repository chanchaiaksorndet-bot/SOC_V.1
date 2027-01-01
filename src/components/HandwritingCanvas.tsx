import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Maximize2, Minimize2, PenTool, RotateCcw } from 'lucide-react';

export interface StrokePoint {
  x: number;
  y: number;
  t: number;
}

interface RecordedStroke {
  points: StrokePoint[];
  color: string;
  width: number;
}

interface HandwritingCanvasProps {
  onCapture: (dataUrl: string, strokeCount: number, strokeVectors?: StrokePoint[][]) => void;
}

const PEN_WIDTHS = [
  { label: 'บาง', value: 2.2 },
  { label: 'กลาง', value: 3.4 },
  { label: 'หนา', value: 5 },
] as const;

const PEN_COLORS = [
  { label: 'น้ำเงิน Medco', value: '#005CA9' },
  { label: 'ดำ', value: '#0F172A' },
] as const;

export default function HandwritingCanvas({ onCapture }: HandwritingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokes, setStrokes] = useState<RecordedStroke[]>([]);
  const [penWidth, setPenWidth] = useState<number>(3.4);
  const [penColor, setPenColor] = useState<string>('#005CA9');
  const [expanded, setExpanded] = useState(false);
  const currentStrokeRef = useRef<StrokePoint[]>([]);

  const redraw = (allStrokes: RecordedStroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Paper canvas background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle ruled guide lines
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    for (let y = 64; y < canvas.height; y += 56) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(canvas.width - 20, y);
      ctx.stroke();
    }

    // Draw recorded ink strokes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of allStrokes) {
      if (stroke.points.length < 2) continue;
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    redraw(strokes);
  }, [strokes, expanded]);

  const emitCapture = (nextStrokes: RecordedStroke[]) => {
    redraw(nextStrokes);
    const vectors = nextStrokes.map((s) => s.points);
    if (canvasRef.current) {
      onCapture(
        nextStrokes.length > 0 ? canvasRef.current.toDataURL('image/png') : '',
        nextStrokes.length,
        vectors
      );
    }
  };

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      t: Date.now(),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCoords(e);
    currentStrokeRef.current = [pt];
    setIsDrawing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const pt = getCoords(e);
    currentStrokeRef.current.push(pt);

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && currentStrokeRef.current.length >= 2) {
      const prev = currentStrokeRef.current[currentStrokeRef.current.length - 2];
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
  };

  const handlePointerUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (currentStrokeRef.current.length > 1) {
      const next: RecordedStroke[] = [
        ...strokes,
        { points: currentStrokeRef.current, color: penColor, width: penWidth },
      ];
      setStrokes(next);
      emitCapture(next);
    }
    currentStrokeRef.current = [];
  };

  const handleUndo = () => {
    const next = strokes.slice(0, -1);
    setStrokes(next);
    emitCapture(next);
  };

  const handleClear = () => {
    setStrokes([]);
    emitCapture([]);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <PenTool className="w-3.5 h-3.5 text-[#005CA9]" />
          <span>เขียนข้อสังเกตด้วยนิ้ว/ปากกา (บันทึกลำดับเส้นสำหรับ AI OCR)</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Pen Width */}
          <div className="inline-flex items-center rounded border border-slate-200 bg-slate-50 p-0.5">
            {PEN_WIDTHS.map((w) => (
              <button
                key={w.label}
                type="button"
                onClick={() => setPenWidth(w.value)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                  penWidth === w.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          {/* Ink Color */}
          <div className="inline-flex items-center gap-1 px-1.5 py-1 rounded border border-slate-200 bg-white">
            {PEN_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setPenColor(c.value)}
                title={c.label}
                aria-label={c.label}
                className={`w-4 h-4 rounded-full border-2 transition-transform ${
                  penColor === c.value ? 'border-amber-500 scale-110' : 'border-transparent'
                }`}
                style={{ backgroundColor: c.value }}
              />
            ))}
          </div>

          <span className="font-mono tabular-nums text-slate-500 px-1">
            {strokes.length} เส้น
          </span>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            title={expanded ? 'ย่อขนาดกระดาน' : 'ขยายกระดานเขียน'}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={strokes.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            ย้อนกลับ
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={strokes.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Eraser className="w-3.5 h-3.5" />
            ล้างกระดาน
          </button>
        </div>
      </div>

      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-2xs">
        <canvas
          ref={canvasRef}
          width={860}
          height={expanded ? 420 : 290}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`w-full ${expanded ? 'h-[320px] sm:h-[380px]' : 'h-[220px] sm:h-[260px]'} touch-none cursor-crosshair block`}
        />
      </div>

      {strokes.length > 0 && (
        <div className="text-[11px] text-emerald-700 font-medium">
          ✓ จับภาพลายมือแล้ว ({strokes.length} เส้น) — กด &ldquo;ส่งบัตรและอ่านข้อความด้วย AI&rdquo; เพื่อถอดข้อความอัตโนมัติ
        </div>
      )}
    </div>
  );
}
