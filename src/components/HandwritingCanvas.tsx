import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, RotateCcw } from 'lucide-react';

export interface StrokePoint {
  x: number;
  y: number;
  t: number;
}

interface HandwritingCanvasProps {
  onCapture: (dataUrl: string, strokeCount: number, strokeVectors?: StrokePoint[][]) => void;
}

export default function HandwritingCanvas({ onCapture }: HandwritingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokes, setStrokes] = useState<StrokePoint[][]>([]);
  const currentStrokeRef = useRef<StrokePoint[]>([]);

  const redraw = (allStrokes: StrokePoint[][]) => {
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
    ctx.strokeStyle = '#0F2942';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of allStrokes) {
      if (stroke.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        ctx.lineTo(stroke[i].x, stroke[i].y);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    redraw(strokes);
  }, [strokes]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
      ctx.strokeStyle = '#0F2942';
      ctx.lineWidth = 3;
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
      const next = [...strokes, currentStrokeRef.current];
      setStrokes(next);
      if (canvasRef.current) {
        onCapture(canvasRef.current.toDataURL('image/png'), next.length, next);
      }
    }
    currentStrokeRef.current = [];
  };

  const handleUndo = () => {
    const next = strokes.slice(0, -1);
    setStrokes(next);
    setTimeout(() => {
      if (canvasRef.current) {
        onCapture(next.length > 0 ? canvasRef.current.toDataURL('image/png') : '', next.length, next);
      }
    }, 10);
  };

  const handleClear = () => {
    setStrokes([]);
    onCapture('', 0, []);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <PenTool className="w-3.5 h-3.5 text-[#0F2942]" />
          <span>เขียนข้อสังเกตด้วยนิ้วหรือเมาส์ (บันทึกลำดับเส้นและเวลาตามพิมพ์เขียวหน้า 6)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono tabular-nums text-slate-500">
            {strokes.length} เส้น
          </span>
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

      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
        <canvas
          ref={canvasRef}
          width={860}
          height={290}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-[220px] sm:h-[260px] touch-none cursor-crosshair block"
        />
      </div>
    </div>
  );
}
