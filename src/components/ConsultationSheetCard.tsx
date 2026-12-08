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

export function ConsultationSheetCard({
  sheet,
  onReport,
  reportLabel,
}: ConsultationSheetCardProps) {
  const formattedDate = formatFrenchAppointmentDate(sheet.appointmentDate);
  const issuedDate = new Date(sheet.createdAt).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-3">
      {/* Action bar outside the A4 paper sheet (hidden on print) */}
      <div className="max-w-[794px] mx-auto flex flex-wrap items-center justify-between gap-2 px-1 print:hidden">
        <span className="text-xs font-semibold text-slate-600 font-mono-tabular">
          Document A4 · Réf : {sheet.referenceCode}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-white hover:bg-slate-100 text-black border border-slate-300 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer A4
          </button>

          <button
            type="button"
            onClick={() => downloadConsultationPdf(sheet)}
            className="px-4 py-2 bg-black hover:bg-neutral-800 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Télécharger PDF A4
          </button>

          {onReport && (
            <button
              type="button"
              onClick={onReport}
              className="px-3 py-2 bg-white hover:bg-red-50 text-red-700 border border-red-300 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              {reportLabel || 'Signaler'}
            </button>
          )}
        </div>
      </div>

      {/* Pure White A4 Medical Sheet with Black Ink Only */}
      <article className="w-full max-w-[794px] min-h-[1040px] mx-auto bg-white text-black border border-neutral-400 shadow-md p-8 sm:p-12 flex flex-col justify-between print:shadow-none print:border-0 print:p-8 print:min-h-0">
        <div className="space-y-7">
          {/* Official Clinic Header (White Background, Black Text, Clean Double Rule) */}
          <header className="border-b-2 border-black pb-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-black">
                  CABINET MÉDICAL OFFICIEL
                </p>
                <h3 className="text-2xl font-bold tracking-tight text-black">
                  Dr.Med Rayen Bouazizi
                </h3>
                <p className="text-xs font-medium text-black">
                  Spécialité : {sheet.doctorCategory}
                </p>
                <p className="text-xs text-black">{sheet.clinicLocation}</p>
              </div>

              <div className="sm:text-right space-y-1">
                <p className="text-sm font-bold uppercase tracking-wider text-black border border-black px-3 py-1 inline-block">
                  FICHE DE CONSULTATION MÉDICALE
                </p>
                <p className="text-xs font-mono-tabular text-black pt-1">
                  N° Référence : <span className="font-bold">{sheet.referenceCode}</span>
                </p>
                <p className="text-xs text-black">Date d’émission : {issuedDate}</p>
              </div>
            </div>
          </header>

          {/* Formal 2-Column Identification Box (Pure White, Black Borders) */}
          <section className="grid grid-cols-1 md:grid-cols-2 border border-black bg-white">
            <div className="p-4 border-b md:border-b-0 md:border-r border-black space-y-2 bg-white">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-black border-b border-black pb-1">
                1. Praticien & Établissement
              </h4>
              <div className="text-xs space-y-1.5 text-black leading-relaxed">
                <p>
                  <span className="font-bold">Médecin :</span> {sheet.doctorName}
                </p>
                <p>
                  <span className="font-bold">Spécialité :</span> {sheet.doctorCategory}
                </p>
                <p>
                  <span className="font-bold">Lieu :</span> {sheet.clinicLocation}
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2 bg-white">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-black border-b border-black pb-1">
                2. Patient & Convocation
              </h4>
              <div className="text-xs space-y-1.5 text-black leading-relaxed">
                <p>
                  <span className="font-bold">Nom du patient :</span> {sheet.patientName}
                </p>
                <p>
                  <span className="font-bold">Téléphone :</span>{' '}
                  <span className="font-mono-tabular">
                    {sheet.patientPhone || 'Non précisé'}
                  </span>
                </p>
                <p>
                  <span className="font-bold">E-mail :</span>{' '}
                  <span>{sheet.patientEmail || 'Non précisé'}</span>
                </p>
                <p className="pt-1 border-t border-neutral-300 font-bold">
                  Rendez-vous : {formattedDate} à{' '}
                  <span className="font-mono-tabular">{sheet.appointmentTime}</span>
                </p>
              </div>
            </div>
          </section>

          {/* Section 3: Documents & Exams Checklist */}
          <section className="space-y-3 bg-white">
            <h4 className="text-xs font-bold uppercase tracking-wider text-black border-b border-black pb-1.5">
              3. Pièces et examens à apporter lors de la consultation
            </h4>

            {sheet.itemsToBring.length === 0 ? (
              <p className="text-sm text-black">
                Aucun document spécifique exigé hormis votre pièce d’identité.
              </p>
            ) : (
              <ul className="space-y-2.5 text-sm text-black">
                {sheet.itemsToBring.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 py-1 border-b border-neutral-200 last:border-b-0"
                  >
                    <span
                      className="inline-block w-4 h-4 border border-black shrink-0 mt-0.5 bg-white"
                      aria-hidden="true"
                    />
                    <span className="font-mono-tabular font-bold text-xs mt-0.5 text-black">
                      {idx + 1}.
                    </span>
                    <span className="text-black leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Section 4: Doctor Observations & Instructions */}
          <section className="space-y-2.5 bg-white">
            <h4 className="text-xs font-bold uppercase tracking-wider text-black border-b border-black pb-1.5">
              4. Observations, prescriptions et consignes médicales
            </h4>
            <div className="border border-black bg-white p-5 min-h-[150px]">
              <p className="text-sm text-black leading-relaxed whitespace-pre-line">
                {sheet.doctorNotes ||
                  'Merci de vous présenter 10 minutes avant l’heure du rendez-vous muni(e) de l’ensemble des documents demandés ci-dessus.'}
              </p>
            </div>
          </section>
        </div>

        {/* Bottom of A4 Page: Official Date & Real Doctor Signature */}
        <footer className="mt-10 pt-6 border-t-2 border-black bg-white">
          <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-6">
            <div className="space-y-1 text-xs text-black max-w-sm">
              <p className="font-bold">Fait le {issuedDate}</p>
              <p>
                Document médical officiel — À conserver et à présenter le jour de la consultation en cabinet.
              </p>
              <p className="font-mono-tabular text-[11px] pt-1">
                Référence : {sheet.referenceCode}
              </p>
            </div>

            <div className="w-full sm:w-64 text-center space-y-1.5 bg-white">
              <p className="text-[11px] font-bold uppercase tracking-wider text-black">
                Signature et Cachet du Médecin
              </p>

              <div className="h-24 border-b border-black flex items-center justify-center bg-white px-2">
                {sheet.signatureImageUrl ? (
                  <img
                    src={sheet.signatureImageUrl}
                    alt={`Signature de ${sheet.doctorName}`}
                    className="max-h-20 max-w-full object-contain"
                  />
                ) : (
                  <span className="font-handwriting text-3xl text-black">
                    {sheet.handwrittenSignature || sheet.doctorName}
                  </span>
                )}
              </div>

              <p className="text-xs font-bold text-black pt-1">{sheet.doctorName}</p>
              <p className="text-[11px] text-black">{sheet.doctorCategory}</p>
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}
