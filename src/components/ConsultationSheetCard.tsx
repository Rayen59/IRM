import {Download, Flag, Printer} from 'lucide-react';
import {downloadConsultationPdf} from '../lib/pdfGenerator';
import type {ConsultationSheet} from '../types/medical';

interface ConsultationSheetCardProps {
  sheet: ConsultationSheet;
  onReport?: () => void;
  reportLabel?: string;
}

function formatFrenchAppointmentDate(dateStr: string): string {
  if (!dateStr) return 'Non précisée';
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const formatted = parsed.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatFrenchDateTime(isoStr: string): {date: string; time: string} {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) {
    return {date: 'Aujourd’hui', time: ''};
  }
  const date = d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const time = d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return {date, time};
}

export function ConsultationSheetCard({
  sheet,
  onReport,
  reportLabel,
}: ConsultationSheetCardProps) {
  const formattedDate = formatFrenchAppointmentDate(sheet.appointmentDate);
  const issued = formatFrenchDateTime(sheet.createdAt);

  return (
    <div className="space-y-3 bg-white p-2 sm:p-4">
      {/* Action bar outside the A4 paper sheet (strictly black & white, hidden on print) */}
      <div className="max-w-[794px] mx-auto flex flex-wrap items-center justify-between gap-2 px-1 print:hidden">
        <span className="text-xs font-extrabold text-black font-mono-tabular">
          FICHE A4 · RÉF : {sheet.referenceCode}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-white hover:bg-neutral-100 text-black border-2 border-black text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer A4
          </button>

          <button
            type="button"
            onClick={() => downloadConsultationPdf(sheet)}
            className="px-4 py-2 bg-black hover:bg-neutral-800 text-white border-2 border-black text-xs font-extrabold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Télécharger PDF A4
          </button>

          {onReport && (
            <button
              type="button"
              onClick={onReport}
              className="px-3 py-2 bg-white hover:bg-neutral-100 text-black border-2 border-black text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              {reportLabel || 'Signaler'}
            </button>
          )}
        </div>
      </div>

      {/* Pure White A4 Medical Sheet — Pure Black Borders & Bold Refined Black Typography */}
      <article className="w-full max-w-[794px] min-h-[1060px] mx-auto bg-white text-black border-2 border-black p-8 sm:p-12 flex flex-col justify-between font-display print:border-0 print:p-8 print:min-h-0">
        <div className="space-y-7">
          {/* Official Clinic Header (White Background, Black Borders, Bold Black Text) */}
          <header className="border-b-2 border-black pb-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-black">
                  CABINET MÉDICAL OFFICIEL
                </p>
                <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black">
                  Dr.Med Rayen Bouazizi
                </h3>
                <p className="text-xs font-bold text-black">
                  Spécialité : {sheet.doctorCategory}
                </p>
                <p className="text-xs font-semibold text-black">{sheet.clinicLocation}</p>
              </div>

              <div className="sm:text-right space-y-1.5">
                <p className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-black border-2 border-black px-3 py-1.5 inline-block bg-white">
                  FICHE DE CONSULTATION MÉDICALE
                </p>
                <p className="text-xs font-bold font-mono-tabular text-black pt-1">
                  N° Référence : {sheet.referenceCode}
                </p>
                <p className="text-xs font-bold text-black">
                  Émise le {issued.date}
                  {issued.time ? ` à ${issued.time}` : ''}
                </p>
              </div>
            </div>
          </header>

          {/* Formal 2-Column Identification Box (Pure White, Thick Black Borders, Bold Text) */}
          <section className="grid grid-cols-1 md:grid-cols-2 border-2 border-black bg-white">
            <div className="p-4 border-b-2 md:border-b-0 md:border-r-2 border-black space-y-2.5 bg-white">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-black border-b-2 border-black pb-1.5">
                1. Praticien & Établissement
              </h4>
              <div className="text-xs sm:text-sm space-y-1.5 text-black leading-relaxed">
                <p className="font-bold">
                  <span className="font-extrabold">Médecin :</span> {sheet.doctorName}
                </p>
                <p className="font-bold">
                  <span className="font-extrabold">Spécialité :</span> {sheet.doctorCategory}
                </p>
                <p className="font-bold">
                  <span className="font-extrabold">Lieu :</span> {sheet.clinicLocation}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2.5 bg-white">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-black border-b-2 border-black pb-1.5">
                2. Patient & Convocation
              </h4>
              <div className="text-xs sm:text-sm space-y-1.5 text-black leading-relaxed">
                <p className="font-bold">
                  <span className="font-extrabold">Nom du patient :</span> {sheet.patientName}
                </p>
                <p className="font-bold">
                  <span className="font-extrabold">Téléphone :</span>{' '}
                  <span className="font-mono-tabular">
                    {sheet.patientPhone || 'Non précisé'}
                  </span>
                </p>
                <p className="font-bold">
                  <span className="font-extrabold">E-mail :</span>{' '}
                  <span>{sheet.patientEmail || 'Non précisé'}</span>
                </p>
                <p className="pt-1.5 border-t border-black font-extrabold">
                  Rendez-vous : {formattedDate} à{' '}
                  <span className="font-mono-tabular">{sheet.appointmentTime}</span>
                </p>
              </div>
            </div>
          </section>

          {/* Section 3: Documents & Exams Checklist */}
          <section className="space-y-3 bg-white">
            <h4 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-black border-b-2 border-black pb-1.5">
              3. Pièces et examens à apporter lors de la consultation
            </h4>

            {sheet.itemsToBring.length === 0 ? (
              <p className="text-sm font-bold text-black">
                Aucun document spécifique exigé hormis votre pièce d’identité.
              </p>
            ) : (
              <ul className="space-y-2.5 text-sm text-black">
                {sheet.itemsToBring.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 py-1.5 border-b border-black/30 last:border-b-0"
                  >
                    <span
                      className="inline-block w-4 h-4 border-2 border-black shrink-0 mt-0.5 bg-white"
                      aria-hidden="true"
                    />
                    <span className="font-mono-tabular font-extrabold text-xs mt-0.5 text-black">
                      {idx + 1}.
                    </span>
                    <span className="text-black font-bold leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Section 4: Doctor Observations & Instructions */}
          <section className="space-y-2.5 bg-white">
            <h4 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-black border-b-2 border-black pb-1.5">
              4. Observations, prescriptions et consignes médicales
            </h4>
            <div className="border-2 border-black bg-white p-5 min-h-[150px]">
              <p className="text-sm font-bold text-black leading-relaxed whitespace-pre-line">
                {sheet.doctorNotes ||
                  'Merci de vous présenter 10 minutes avant l’heure du rendez-vous muni(e) de l’ensemble des documents demandés ci-dessus.'}
              </p>
            </div>
          </section>
        </div>

        {/* Bottom of A4 Page: Automatic Date/Time & Real Doctor Signature */}
        <footer className="mt-10 pt-6 border-t-2 border-black bg-white">
          <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-6">
            <div className="space-y-1.5 text-xs text-black max-w-sm">
              <p className="font-extrabold text-sm">
                Fait le {issued.date}
                {issued.time ? ` à ${issued.time}` : ''}
              </p>
              <p className="font-bold">
                Document médical officiel — À conserver et à présenter le jour de la consultation en cabinet.
              </p>
              <p className="font-mono-tabular font-bold text-[11px] pt-1">
                Référence : {sheet.referenceCode}
              </p>
            </div>

            <div className="w-full sm:w-72 text-center space-y-1.5 bg-white">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-black">
                Signature et Cachet du Médecin
              </p>

              <div className="h-28 border-b-2 border-black flex items-center justify-center bg-white px-2">
                {sheet.signatureImageUrl ? (
                  <img
                    src={sheet.signatureImageUrl}
                    alt={`Signature de ${sheet.doctorName}`}
                    className="max-h-24 max-w-full object-contain"
                  />
                ) : (
                  <span className="font-handwriting text-3xl font-bold text-black">
                    {sheet.handwrittenSignature || sheet.doctorName}
                  </span>
                )}
              </div>

              <p className="text-xs font-extrabold text-black pt-1">{sheet.doctorName}</p>
              <p className="text-[11px] font-bold text-black">{sheet.doctorCategory}</p>
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}
