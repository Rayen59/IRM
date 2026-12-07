import {AlertTriangle, Send, X} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {api} from '../lib/api';
import type {ReportTargetType} from '../types/medical';

export interface ReportDraft {
  reportedRole: 'doctor' | 'patient';
  reportedId: string;
  reportedName: string;
  targetType: ReportTargetType;
  dossierId?: string | null;
  responseId?: string | null;
  consultationId?: string | null;
  contextLabel: string;
}

interface ReportModalProps {
  draft: ReportDraft | null;
  onClose: () => void;
  onSubmitted?: () => void;
}

const PATIENT_REPORT_REASONS = [
  'Comportement inapproprié du médecin',
  'Réponse médicale ou conseil suspect',
  'Message vocal ou vidéo problématique',
  'Erreur ou retard important de prise en charge',
  'Autre motif',
];

const DOCTOR_REPORT_REASONS = [
  'Dossier abusif, faux ou spam',
  'Images ou vidéos inappropriées',
  'Propos irrespectueux ou menaçants',
  'Suspicion d’usurpation d’identité',
  'Autre motif',
];

export function ReportModal({draft, onClose, onSubmitted}: ReportModalProps) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!draft) return;
    const options =
      draft.reportedRole === 'doctor' ? PATIENT_REPORT_REASONS : DOCTOR_REPORT_REASONS;
    setReason(options[0]);
    setDetails('');
    setError('');
    setSent(false);
  }, [draft]);

  if (!draft) return null;

  const reasons =
    draft.reportedRole === 'doctor' ? PATIENT_REPORT_REASONS : DOCTOR_REPORT_REASONS;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.createReport({
        reportedRole: draft.reportedRole,
        reportedId: draft.reportedId,
        targetType: draft.targetType,
        dossierId: draft.dossierId || null,
        responseId: draft.responseId || null,
        consultationId: draft.consultationId || null,
        reason,
        details,
      });
      setSent(true);
      onSubmitted?.();
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du signalement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 bg-red-600 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <div>
              <h3 className="text-base font-bold">
                {draft.reportedRole === 'doctor'
                  ? 'Signaler un médecin'
                  : 'Signaler un patient / utilisateur'}
              </h3>
              <p className="text-xs text-red-100">
                Ce signalement est transmis directement au Super Administrateur.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/80 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
            <p className="font-bold text-slate-900">
              Compte signalé : {draft.reportedName}
            </p>
            <p className="text-slate-600">Élément concerné : {draft.contextLabel}</p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {sent ? (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-sm font-semibold text-emerald-800 text-center">
              Signalement envoyé au Super Administrateur. Merci pour votre vigilance.
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Motif du signalement
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {reasons.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Détails précis (obligatoire)
                </label>
                <textarea
                  rows={4}
                  required
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Expliquez clairement le problème constaté afin que le Super Administrateur puisse examiner l'élément signalé..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Envoi...' : 'Envoyer le signalement'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
