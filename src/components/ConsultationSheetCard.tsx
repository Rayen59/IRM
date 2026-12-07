import {
  BadgeCheck,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Flag,
  Mail,
  MapPin,
  Phone,
  Printer,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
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

  const handlePrint = () => {
    window.print();
  };

  return (
    <article className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden print:shadow-none print:border-slate-300">
      {/* Top Official Medical Letterhead */}
      <div className="bg-gradient-to-r from-[#083D96] via-[#0B57D0] to-[#0E67E8] text-white px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white text-[#0B57D0] font-display font-extrabold text-base flex items-center justify-center shadow-sm shrink-0">
              DR
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-lg font-display font-bold tracking-tight">
                  Dr.Med Rayen Bouazizi
                </p>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 text-[11px] font-semibold text-blue-50 border border-white/20">
                  <ShieldCheck className="w-3 h-3" />
                  Document Médical Authentifié
                </span>
              </div>
              <p className="text-xs text-blue-100 mt-0.5">
                Plateforme Médicale 3D · Fiche Officielle de Consultation Réelle en Cabinet
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-2 bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer
            </button>

            <button
              type="button"
              onClick={() => downloadConsultationPdf(sheet)}
              className="px-4 py-2 bg-white text-[#0B57D0] hover:bg-blue-50 text-xs font-bold rounded-xl shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Télécharger PDF
            </button>

            {onReport && (
              <button
                type="button"
                onClick={onReport}
                className="px-3 py-2 bg-red-500/20 hover:bg-red-500/35 text-white border border-red-300/40 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Flag className="w-3.5 h-3.5" />
                {reportLabel || 'Signaler'}
              </button>
            )}
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 text-xs text-blue-100">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono-tabular font-semibold bg-white/10 px-2.5 py-1 rounded-md text-white">
              Réf : {sheet.referenceCode}
            </span>
            <span>Émise le {issuedDate}</span>
          </div>
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Rendez-vous confirmé
          </span>
        </div>
      </div>

      {/* Emerald Accent Line */}
      <div className="h-1 bg-gradient-to-r from-[#059669] via-[#10B981] to-[#0B57D0]" />

      <div className="p-6 space-y-6">
        {/* Two Structured Cards: Practitioner & Patient/Appointment */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Practitioner Card */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-[#0B57D0]" />
                Praticien & Lieu
              </span>
              <span className="text-[11px] font-bold text-[#0B57D0] bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                {sheet.doctorCategory}
              </span>
            </div>
            <p className="text-base font-display font-bold text-slate-900">
              {sheet.doctorName}
            </p>
            <p className="text-xs text-slate-600 flex items-start gap-2 leading-relaxed">
              <MapPin className="w-4 h-4 text-[#0B57D0] shrink-0 mt-0.5" />
              <span>{sheet.clinicLocation}</span>
            </p>
          </div>

          {/* Patient & Appointment Card */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                Patient & Convocation
              </span>
              <span className="font-mono-tabular text-xs font-bold text-white bg-[#059669] px-2.5 py-0.5 rounded-md flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {sheet.appointmentTime}
              </span>
            </div>
            <p className="text-base font-display font-bold text-slate-900">
              {sheet.patientName}
            </p>
            <p className="text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{formattedDate}</span>
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-mono-tabular pt-0.5">
              {sheet.patientPhone && (
                <span className="flex items-center gap-1">
                  <Phone className="w-3 h-3 text-slate-400" />
                  {sheet.patientPhone}
                </span>
              )}
              {sheet.patientEmail && (
                <span className="flex items-center gap-1">
                  <Mail className="w-3 h-3 text-slate-400" />
                  {sheet.patientEmail}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Checklist: Documents & Items to bring */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#0B57D0]" />
              Pièces & Examens à Apporter Obligatoirement
            </h4>
            <span className="text-[11px] font-semibold text-slate-500">
              {sheet.itemsToBring.length} élément(s)
            </span>
          </div>

          {sheet.itemsToBring.length === 0 ? (
            <p className="text-sm text-slate-600">
              Aucun document complémentaire précisé hormis votre pièce d’identité.
            </p>
          ) : (
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {sheet.itemsToBring.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-sm text-slate-800 bg-slate-50/90 border border-slate-200/80 rounded-xl px-3.5 py-2.5"
                >
                  <span className="w-5 h-5 rounded-md bg-[#0B57D0] text-white font-mono-tabular text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span className="font-medium leading-snug text-slate-800">
                    {item}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Doctor Prescriptions/Notes & Official Stamp Signature */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
          <div className="md:col-span-2 bg-[#F8FAFD] border border-blue-100 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <p className="text-[11px] font-bold text-[#0B57D0] uppercase tracking-wider mb-2">
                Consignes & Recommandations Pré-Consultation
              </p>
              <p className="font-handwriting text-2xl text-slate-900 leading-relaxed whitespace-pre-line">
                {sheet.doctorNotes ||
                  'Merci de vous présenter 10 minutes avant l’heure du rendez-vous avec l’ensemble de vos examens antérieurs.'}
              </p>
            </div>
            <p className="text-[11px] text-slate-500 mt-3 pt-2 border-t border-slate-200/70">
              En cas d’empêchement, veuillez prévenir le cabinet au moins 24 heures à l’avance.
            </p>
          </div>

          {/* Official Medical Stamp & Signature */}
          <div className="border-2 border-dashed border-[#0B57D0]/35 rounded-xl p-4 bg-blue-50/20 flex flex-col items-center justify-between text-center">
            <div className="flex items-center gap-1 text-[10px] font-bold text-[#0B57D0] uppercase tracking-widest">
              <BadgeCheck className="w-3.5 h-3.5" />
              Cachet & Signature
            </div>

            <div className="my-3 px-3 py-2 border border-[#0B57D0]/30 rounded-lg bg-white/90 w-full">
              <p className="font-handwriting text-3xl text-[#0B57D0] leading-none">
                {sheet.handwrittenSignature || sheet.doctorName}
              </p>
            </div>

            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-800">{sheet.doctorName}</p>
              <p className="text-[11px] font-medium text-slate-500">
                {sheet.doctorCategory}
              </p>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
