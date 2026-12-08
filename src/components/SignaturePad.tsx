import {Check, Eraser, Maximize2, PenTool, X} from 'lucide-react';
import {useEffect, useRef, useState, type PointerEvent} from 'react';

interface SignaturePadProps {
  value: string | null;
  doctorName?: string;
  onChange: (dataUrl: string | null) => void;
}

export function SignaturePad({
  value,
  doctorName,
  onChange,
}: SignaturePadProps) {
  const [pageOpen, setPageOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(Boolean(value));
  const [hasStroke, setHasStroke] = useState(Boolean(value));

  useEffect(() => {
    if (!pageOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (value) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = value;
      hasStrokeRef.current = true;
      setHasStroke(true);
    } else {
      hasStrokeRef.current = false;
      setHasStroke(false);
    }
  }, [pageOpen, value]);

  const getPoint = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.01, pt.y + 0.01);
    ctx.stroke();
    hasStrokeRef.current = true;
    setHasStroke(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    hasStrokeRef.current = false;
    setHasStroke(false);
  };

  const handleSaveSignaturePage = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokeRef.current) {
      onChange(null);
      setPageOpen(false);
      return;
    }
    onChange(canvas.toDataURL('image/png'));
    setPageOpen(false);
  };

  return (
    <div className="space-y-2.5 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-black flex items-center gap-1.5">
          <PenTool className="w-3.5 h-3.5 text-black" />
          Signature réelle du médecin (au bas de la fiche)
        </span>
        <div className="flex items-center gap-2">
          {value && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="px-2.5 py-1.5 bg-white hover:bg-neutral-100 text-black border border-black text-xs font-bold rounded-none flex items-center gap-1 cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" />
              Effacer
            </button>
          )}
          <button
            type="button"
            onClick={() => setPageOpen(true)}
            className="px-3.5 py-1.5 bg-black hover:bg-neutral-800 text-white text-xs font-bold rounded-none flex items-center gap-1.5 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            {value ? 'Modifier sur la page de signature' : 'Ouvrir la page de signature'}
          </button>
        </div>
      </div>

      {/* Bottom-of-page preview box */}
      <button
        type="button"
        onClick={() => setPageOpen(true)}
        className="w-full h-28 bg-white border-2 border-black flex items-center justify-center p-2 cursor-pointer hover:bg-neutral-50 transition-colors"
      >
        {value ? (
          <img
            src={value}
            alt="Signature enregistrée du médecin"
            className="max-h-24 max-w-full object-contain"
          />
        ) : (
          <div className="text-center space-y-1">
            <p className="text-xs font-bold text-black">
              Cliquez ici pour ouvrir la page de signature réelle sur l’écran
            </p>
            <p className="text-[11px] font-semibold text-black">
              Votre signature sera enregistrée automatiquement au bas de la fiche
            </p>
          </div>
        )}
      </button>

      {/* DEDICATED FULL-SCREEN SIGNATURE PAGE */}
      {pageOpen && (
        <div className="fixed inset-0 z-[80] bg-white text-black flex flex-col">
          {/* Top Header */}
          <div className="border-b-2 border-black px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-black">
                PAGE DE SIGNATURE OFFICIELLE
              </p>
              <h3 className="text-lg sm:text-xl font-extrabold text-black">
                Dessinez votre signature réelle sur l’écran
              </h3>
              {doctorName && (
                <p className="text-xs font-bold text-black mt-0.5">
                  Médecin signataire : {doctorName}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearCanvas}
                className="px-3.5 py-2 bg-white hover:bg-neutral-100 text-black border-2 border-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-4 h-4" />
                Effacer
              </button>
              <button
                type="button"
                onClick={() => setPageOpen(false)}
                className="px-3.5 py-2 bg-white hover:bg-neutral-100 text-black border-2 border-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Annuler
              </button>
            </div>
          </div>

          {/* Full-screen Pure White Drawing Surface */}
          <div className="flex-1 p-4 sm:p-8 bg-white flex flex-col justify-center">
            <div className="relative w-full max-w-4xl mx-auto flex-1 max-h-[520px] bg-white border-2 border-black">
              <canvas
                ref={canvasRef}
                width={1200}
                height={520}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-full touch-none cursor-crosshair block bg-white"
              />

              {/* Subtle black guide line near bottom */}
              <div className="pointer-events-none absolute left-10 right-10 bottom-14 border-b border-dashed border-black/40" />

              {!hasStroke && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
                  <PenTool className="w-8 h-8 text-black mb-2" />
                  <p className="text-base sm:text-lg font-extrabold text-black">
                    Signez ici directement sur l’écran à l’encre noire
                  </p>
                  <p className="text-xs font-semibold text-black mt-1">
                    Utilisez votre doigt, stylet ou souris
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Confirmation Bar */}
          <div className="border-t-2 border-black px-5 sm:px-8 py-4 bg-white flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold text-black">
              Une fois validée, cette signature sera apposée au bas de la fiche médicale A4.
            </p>
            <button
              type="button"
              onClick={handleSaveSignaturePage}
              className="px-6 py-3 bg-black hover:bg-neutral-800 text-white text-sm font-extrabold flex items-center gap-2 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Enregistrer la signature au bas de la page
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
