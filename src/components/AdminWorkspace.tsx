import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderSearch,
  KeyRound,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {api} from '../lib/api';
import {
  MEDICAL_CATEGORIES,
  type AccountStatus,
  type DoctorRecord,
  type MedicalCategoryId,
  type ModerationReport,
  type PatientRecord,
  type ReportInspectionData,
  type ReportStatus,
} from '../types/medical';
import {ConsultationSheetCard} from './ConsultationSheetCard';
import {ImageLightboxModal} from './ImageLightboxModal';
import {SafeAudioPlayer, SafeVideoPlayer} from './MediaPlayers';

interface AdminWorkspaceProps {
  doctors: DoctorRecord[];
  patients: PatientRecord[];
  reports: ModerationReport[];
  overview: {
    totalDoctors: number;
    activeDoctors: number;
    totalPatients: number;
    totalDossiers: number;
    totalConsultations: number;
    pendingReports?: number;
    suspendedAccounts?: number;
  };
  onDoctorCreated: (doctor: DoctorRecord) => void;
  onDoctorUpdated: (doctor: DoctorRecord) => void;
  onDoctorDeleted: (doctorId: string) => void;
  onPatientUpdated: (patient: PatientRecord) => void;
  onPatientDeleted: (patientId: string) => void;
  onReportUpdated: (report: ModerationReport) => void;
  onRefresh: () => Promise<void>;
}

type AdminSection = 'reports' | 'doctors' | 'patients';

const REPORT_STATUS_BADGE: Record<ReportStatus, {label: string; cls: string}> = {
  en_attente: {
    label: 'En attente',
    cls: 'bg-red-50 text-red-700 border-red-200',
  },
  examine: {
    label: 'Examiné',
    cls: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  resolu: {
    label: 'Résolu',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export function AdminWorkspace({
  doctors,
  patients,
  reports,
  overview,
  onDoctorCreated,
  onDoctorUpdated,
  onDoctorDeleted,
  onPatientUpdated,
  onPatientDeleted,
  onReportUpdated,
  onRefresh,
}: AdminWorkspaceProps) {
  const [section, setSection] = useState<AdminSection>('reports');

  // Doctor Creation State
  const [name, setName] = useState('');
  const [category, setCategory] = useState<MedicalCategoryId>('Cardiologie');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Report Inspection State
  const [inspection, setInspection] = useState<ReportInspectionData | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [lightbox, setLightbox] = useState<{url: string; name: string} | null>(null);

  const pendingReportsCount = reports.filter((r) => r.status === 'en_attente').length;

  const generateCredentials = () => {
    const slug =
      (name || 'medecin')
        .toLowerCase()
        .replace(/^dr\.?\s*/i, '')
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/(^\.|\.$)/g, '') || 'medecin';
    const randNum = Math.floor(100 + Math.random() * 900);
    setEmail(`${slug}.${randNum}@clinique-rayen.med`);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let pwd = 'Med';
    for (let i = 0; i < 8; i++) {
      pwd += chars[Math.floor(Math.random() * chars.length)];
    }
    setPassword(pwd);
  };

  const handleCreateDoctor = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanPassword = password.trim();
    if (!cleanName || !cleanEmail) {
      setError('Veuillez saisir le nom et l’adresse e-mail du médecin.');
      return;
    }
    if (cleanPassword.length < 6) {
      setError('Le mot de passe du médecin doit contenir au moins 6 caractères.');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createDoctor({
        name: /^dr\.?\s*/i.test(cleanName) ? cleanName : `Dr. ${cleanName}`,
        category,
        email: cleanEmail,
        password: cleanPassword,
      });
      onDoctorCreated(res.doctor);
      setSuccessMsg(
        `Compte créé pour ${res.doctor.name} (${res.doctor.category}) — E-mail : ${res.doctor.email} · Mot de passe : ${res.doctor.plainPassword || cleanPassword}`,
      );
      setName('');
      setEmail('');
      setPassword('');
      void onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleDoctorStatus = async (doc: DoctorRecord) => {
    const nextStatus: AccountStatus =
      doc.status === 'active' ? 'suspended' : 'active';
    const res = await api.updateDoctor(doc.id, {status: nextStatus});
    onDoctorUpdated(res.doctor);
    void onRefresh();
  };

  const handleDeleteDoctor = async (doc: DoctorRecord) => {
    await api.deleteDoctor(doc.id);
    onDoctorDeleted(doc.id);
    void onRefresh();
  };

  const handleTogglePatientStatus = async (pat: PatientRecord) => {
    const nextStatus: AccountStatus =
      pat.status === 'active' ? 'suspended' : 'active';
    const res = await api.updatePatientStatus(pat.id, nextStatus);
    onPatientUpdated(res.patient);
    void onRefresh();
  };

  const handleDeletePatient = async (pat: PatientRecord) => {
    await api.deletePatient(pat.id);
    onPatientDeleted(pat.id);
    void onRefresh();
  };

  const openInspection = async (report: ModerationReport) => {
    setInspectLoading(true);
    setAdminNote(report.adminNote || '');
    try {
      const data = await api.inspectAdminReport(report.id);
      setInspection(data);
      setAdminNote(data.report.adminNote || '');
    } catch {
      setInspection({
        report,
        reportedAccountStatus: report.reportedAccountStatus || 'active',
        dossier: null,
        targetResponse: null,
        consultation: null,
      });
    } finally {
      setInspectLoading(false);
    }
  };

  const handleUpdateReportStatus = async (
    reportId: string,
    status: ReportStatus,
    note?: string,
  ) => {
    setActionBusy(true);
    try {
      const res = await api.updateAdminReport(reportId, {
        status,
        adminNote: note !== undefined ? note : adminNote,
      });
      onReportUpdated(res.report);
      if (inspection && inspection.report.id === reportId) {
        setInspection({...inspection, report: res.report});
      }
      void onRefresh();
    } finally {
      setActionBusy(false);
    }
  };

  const handleBlockFromReport = async (
    reportedRole: 'doctor' | 'patient',
    reportedId: string,
    currentStatus: AccountStatus | 'deleted' | undefined,
    reportId?: string,
  ) => {
    if (currentStatus === 'deleted') return;
    setActionBusy(true);
    try {
      const nextStatus: AccountStatus =
        currentStatus === 'suspended' ? 'active' : 'suspended';
      if (reportedRole === 'doctor') {
        const res = await api.updateDoctor(reportedId, {status: nextStatus});
        onDoctorUpdated(res.doctor);
      } else {
        const res = await api.updatePatientStatus(reportedId, nextStatus);
        onPatientUpdated(res.patient);
      }
      if (reportId) {
        const repRes = await api.updateAdminReport(reportId, {
          status: nextStatus === 'suspended' ? 'resolu' : 'examine',
          adminNote:
            adminNote ||
            (nextStatus === 'suspended'
              ? 'Compte bloqué par le Super Administrateur.'
              : 'Compte réactivé par le Super Administrateur.'),
        });
        onReportUpdated(repRes.report);
        if (inspection && inspection.report.id === reportId) {
          setInspection({
            ...inspection,
            reportedAccountStatus: nextStatus,
            report: repRes.report,
          });
        }
      }
      void onRefresh();
    } finally {
      setActionBusy(false);
    }
  };

  const copyCredentials = (doc: DoctorRecord) => {
    const text = `Accès Médecin — Dr.Med Rayen Bouazizi\nNom : ${doc.name}\nCatégorie : ${doc.category}\nE-mail : ${doc.email}\nMot de passe : ${doc.plainPassword || ''}`;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(doc.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const copySingleValue = (key: string, value: string) => {
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Super Admin Status Banner */}
      <div className="bg-[#EEF4FF] border border-blue-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B57D0] text-white flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">
              Mode Super Administrateur actif
            </p>
            <p className="text-xs text-slate-600 mt-0.5 max-w-xl">
              Recevez tous les signalements (patients et médecins), entrez directement dans l’élément signalé et bloquez ou réactivez tout compte médecin ou utilisateur.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3.5 py-2 text-center">
            <p className="font-mono-tabular text-base font-bold">{pendingReportsCount}</p>
            <p className="text-[11px] font-semibold">Signalements</p>
          </div>
          <div className="bg-[#DBEAFE] text-[#0B57D0] rounded-xl px-3.5 py-2 text-center">
            <p className="font-mono-tabular text-base font-bold">{overview.totalDoctors}</p>
            <p className="text-[11px] font-semibold">Médecins</p>
          </div>
          <div className="bg-white border border-blue-200 text-slate-800 rounded-xl px-3.5 py-2 text-center">
            <p className="font-mono-tabular text-base font-bold">{overview.totalPatients}</p>
            <p className="text-[11px] font-semibold">Utilisateurs</p>
          </div>
          <div className="bg-white border border-blue-200 text-slate-800 rounded-xl px-3.5 py-2 text-center">
            <p className="font-mono-tabular text-base font-bold">{overview.totalDossiers}</p>
            <p className="text-[11px] font-semibold">Dossiers</p>
          </div>
        </div>
      </div>

      {/* Super Admin Navigation Pills */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200/80 shadow-sm">
        <button
          type="button"
          onClick={() => setSection('reports')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            section === 'reports'
              ? 'bg-red-600 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          Signalements reçus ({reports.length})
          {pendingReportsCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono-tabular ${
                section === 'reports'
                  ? 'bg-white text-red-600'
                  : 'bg-red-100 text-red-700'
              }`}
            >
              {pendingReportsCount} nouveau(x)
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSection('doctors')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            section === 'doctors'
              ? 'bg-[#0B57D0] text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <UserPlus className="w-4 h-4" />
          Comptes Médecins ({doctors.length})
        </button>

        <button
          type="button"
          onClick={() => setSection('patients')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            section === 'patients'
              ? 'bg-[#0B57D0] text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          Comptes Utilisateurs ({patients.length})
        </button>
      </div>

      {/* SECTION 1: REPORTS RECEIVED & DIRECT INSPECTION */}
      {section === 'reports' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-red-600" />
                Centre de Modération & Signalements
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cliquez sur « Entrer dans l’élément signalé » pour inspecter le dossier, le message audio/vidéo ou la fiche, puis bloquer le compte si nécessaire.
              </p>
            </div>
          </div>

          {reports.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-2xl">
              <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-900">
                Aucun signalement reçu pour le moment
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Lorsqu’un patient signale un médecin ou qu’un médecin signale un utilisateur, le dossier apparaît ici immédiatement.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((rep) => {
                const badge = REPORT_STATUS_BADGE[rep.status];
                const isBlocked = rep.reportedAccountStatus === 'suspended';
                return (
                  <div
                    key={rep.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      rep.status === 'en_attente'
                        ? 'border-red-200 bg-red-50/30'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono-tabular font-bold text-slate-700">
                            {rep.referenceCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border font-semibold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <span className="font-mono-tabular text-slate-500">
                            {new Date(rep.createdAt).toLocaleString('fr-FR')}
                          </span>
                        </div>

                        <p className="text-sm font-bold text-slate-900">
                          {rep.reporterName}{' '}
                          <span className="text-xs font-semibold text-slate-500">
                            ({rep.reporterRole === 'patient' ? 'Utilisateur' : 'Médecin'})
                          </span>{' '}
                          a signalé{' '}
                          <span className="text-red-700">
                            {rep.reportedName}
                          </span>{' '}
                          <span className="text-xs font-semibold text-slate-500">
                            ({rep.reportedRole === 'doctor' ? 'Médecin' : 'Utilisateur'})
                          </span>
                          {isBlocked && (
                            <span className="ml-2 px-2 py-0.5 bg-red-600 text-white text-[10px] font-bold rounded">
                              COMPTE BLOQUÉ
                            </span>
                          )}
                        </p>

                        <p className="text-xs font-bold text-[#0B57D0]">
                          Motif : {rep.reason}
                        </p>
                        <p className="text-xs text-slate-700 whitespace-pre-line">
                          {rep.details}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openInspection(rep)}
                          disabled={inspectLoading}
                          className="px-3.5 py-2 bg-[#0B57D0] hover:bg-[#0842A0] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                        >
                          <FolderSearch className="w-4 h-4" />
                          Entrer dans l’élément signalé
                        </button>

                        {rep.reportedAccountStatus !== 'deleted' && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              handleBlockFromReport(
                                rep.reportedRole,
                                rep.reportedId,
                                rep.reportedAccountStatus,
                                rep.id,
                              )
                            }
                            className={`px-3.5 py-2 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer ${
                              isBlocked
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-red-600 hover:bg-red-700 text-white'
                            }`}
                          >
                            <Ban className="w-3.5 h-3.5" />
                            {isBlocked ? 'Débloquer compte' : 'Bloquer compte'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: DOCTORS MANAGEMENT */}
      {section === 'doctors' && (
        <div className="space-y-6">
          {/* Create Doctor Form Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-[#059669]" />
                  Créer un Compte Médecin
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chaque médecin ne reçoit que les dossiers de sa catégorie et ses identifiants restent stockés dans votre espace de contrôle.
                </p>
              </div>
              <button
                type="button"
                onClick={generateCredentials}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Générer E-mail & Mot de passe
              </button>
            </div>

            <form onSubmit={handleCreateDoctor} className="space-y-4">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
                  {error}
                </div>
              )}
              {successMsg && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800">
                  {successMsg}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Nom du Médecin
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex. Amine Benali"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Catégorie / Spécialité
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MedicalCategoryId)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {MEDICAL_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} — {c.subtitle}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    E-mail attribué au médecin
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="medecin@clinique-rayen.med"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Mot de passe attribué
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mot de passe sécurisé"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl font-mono-tabular"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2.5 bg-[#059669] hover:bg-[#047857] text-white text-sm font-semibold rounded-xl flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {creating ? 'Création...' : 'Créer le Compte Médecin'}
                </button>
              </div>
            </form>
          </div>

          {/* Stored Doctors Directory & Control */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Comptes Médecins Enregistrés ({doctors.length})
            </h3>

            {doctors.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Aucun compte médecin créé pour le moment.
              </p>
            ) : (
              <div className="space-y-3">
                {doctors.map((doc) => {
                  const showPwd = Boolean(visiblePasswords[doc.id]);
                  return (
                    <div
                      key={doc.id}
                      className="border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{doc.name}</span>
                          <span className="text-xs font-semibold text-[#0B57D0]">
                            · {doc.category}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              doc.status === 'active' ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            · {doc.status === 'active' ? 'Actif' : 'Bloqué / Suspendu'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono-tabular">
                          <span>E-mail : {doc.email}</span>
                          <span className="flex items-center gap-1.5">
                            Mot de passe :{' '}
                            {showPwd ? doc.plainPassword || '••••••' : '••••••••'}
                            <button
                              type="button"
                              onClick={() =>
                                setVisiblePasswords((p) => ({
                                  ...p,
                                  [doc.id]: !p[doc.id],
                                }))
                              }
                              className="text-slate-500 hover:text-slate-900 cursor-pointer"
                              title={showPwd ? 'Masquer' : 'Afficher'}
                            >
                              {showPwd ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copySingleValue(`${doc.id}-email`, doc.email)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === `${doc.id}-email` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" /> E-mail copié
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copier e-mail
                            </>
                          )}
                        </button>

                        {doc.plainPassword && (
                          <button
                            type="button"
                            onClick={() =>
                              copySingleValue(`${doc.id}-pwd`, doc.plainPassword || '')
                            }
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
                          >
                            {copiedId === `${doc.id}-pwd` ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" /> Mot de passe copié
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> Copier mot de passe
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => copyCredentials(doc)}
                          className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#0B57D0] text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedId === doc.id ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Copié
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Tout copier
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleDoctorStatus(doc)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                            doc.status === 'active'
                              ? 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-200'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {doc.status === 'active' ? 'Bloquer' : 'Débloquer'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteDoctor(doc)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                          title="Supprimer le compte"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: USER / PATIENT ACCOUNTS CONTROL */}
      {section === 'patients' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-[#0B57D0]" />
              Comptes Utilisateurs / Patients ({patients.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Bloquez ou débloquez l’accès d’un compte utilisateur selon les signalements reçus.
            </p>
          </div>

          {patients.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Aucun compte utilisateur inscrit pour le moment.
            </p>
          ) : (
            <div className="space-y-3">
              {patients.map((pat) => (
                <div
                  key={pat.id}
                  className="border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{pat.name}</span>
                      <span
                        className={`text-xs font-semibold ${
                          pat.status === 'active' ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        · {pat.status === 'active' ? 'Actif' : 'Compte bloqué'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono-tabular">
                      <span>E-mail : {pat.email}</span>
                      <span>Tél : {pat.phone}</span>
                      <span>
                        Inscrit le {new Date(pat.createdAt).toLocaleDateString('fr-FR')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTogglePatientStatus(pat)}
                      className={`px-3.5 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer ${
                        pat.status === 'active'
                          ? 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-200'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      {pat.status === 'active' ? (
                        <>
                          <Ban className="w-3.5 h-3.5" /> Bloquer compte
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" /> Débloquer compte
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeletePatient(pat)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                      title="Supprimer le compte utilisateur"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: ADMIN ENTERS THE REPORTED ITEM ("ENTRE A LA CHOSE SIGNALÉE") */}
      {inspection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-6">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-red-300 font-semibold">
                  Inspection Super Admin · {inspection.report.referenceCode}
                </p>
                <h3 className="text-base font-bold">
                  Élément signalé — {inspection.report.reportedName} (
                  {inspection.report.reportedRole === 'doctor' ? 'Médecin' : 'Utilisateur'})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspection(null)}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 max-h-[82vh] overflow-y-auto space-y-6">
              {/* Report Summary & Quick Actions */}
              <div className="bg-red-50/60 border border-red-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-slate-900">
                      Signalé par : {inspection.report.reporterName} (
                      {inspection.report.reporterRole === 'patient'
                        ? 'Utilisateur'
                        : 'Médecin'}
                      ) · {inspection.report.reporterEmail}
                    </p>
                    <p className="font-bold text-red-700">
                      Motif : {inspection.report.reason}
                    </p>
                    <p className="text-slate-700 whitespace-pre-line">
                      {inspection.report.details}
                    </p>
                  </div>

                  {inspection.reportedAccountStatus !== 'deleted' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        handleBlockFromReport(
                          inspection.report.reportedRole,
                          inspection.report.reportedId,
                          inspection.reportedAccountStatus,
                          inspection.report.id,
                        )
                      }
                      className={`px-4 py-2 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0 ${
                        inspection.reportedAccountStatus === 'suspended'
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-red-600 hover:bg-red-700 text-white'
                      }`}
                    >
                      <Ban className="w-4 h-4" />
                      {inspection.reportedAccountStatus === 'suspended'
                        ? 'Débloquer ce compte'
                        : inspection.report.reportedRole === 'doctor'
                          ? 'Bloquer le compte médecin'
                          : 'Bloquer le compte utilisateur'}
                    </button>
                  )}
                </div>

                {/* Admin Decision & Note */}
                <div className="pt-3 border-t border-red-200/70 space-y-2">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Note de décision du Super Administrateur
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      placeholder="Ex. Avertissement envoyé / Compte bloqué pour infraction..."
                      className="flex-1 min-w-[220px] px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                    />
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        handleUpdateReportStatus(inspection.report.id, 'examine')
                      }
                      className="px-3 py-2 bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold rounded-xl cursor-pointer"
                    >
                      Marquer Examiné
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        handleUpdateReportStatus(inspection.report.id, 'resolu')
                      }
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Marquer Résolu
                    </button>
                  </div>
                </div>
              </div>

              {/* Reported Dossier & Media Content */}
              {inspection.dossier && (
                <div className="border border-slate-200 rounded-2xl p-5 space-y-4 bg-slate-50/50">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <span className="font-mono-tabular text-xs font-bold text-[#0B57D0]">
                        Dossier {inspection.dossier.referenceCode}
                      </span>
                      <h4 className="text-base font-bold text-slate-900 mt-0.5">
                        {inspection.dossier.symptoms || 'Dossier médical'}
                      </h4>
                      <p className="text-xs text-slate-500">
                        Patient : {inspection.dossier.patientName} ({inspection.dossier.patientEmail}) · Catégorie : {inspection.dossier.category}
                      </p>
                    </div>
                  </div>

                  {inspection.dossier.healthDetails && (
                    <p className="text-sm text-slate-700 whitespace-pre-line">
                      {inspection.dossier.healthDetails}
                    </p>
                  )}

                  {inspection.dossier.mriImages.length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                        Images IRM / Radio jointes
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {inspection.dossier.mriImages.map((img, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setLightbox({url: img.url, name: img.name})}
                            className="aspect-square rounded-xl overflow-hidden border border-slate-200 bg-black cursor-pointer"
                          >
                            <img
                              src={img.url}
                              alt={img.name}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {inspection.dossier.documents.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {inspection.dossier.documents.map((doc, idx) => (
                        <a
                          key={idx}
                          href={doc.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#0B57D0]" />
                          {doc.name}
                        </a>
                      ))}
                    </div>
                  )}

                  {inspection.dossier.videoUrl && (
                    <div>
                      <p className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                        Vidéo du patient
                      </p>
                      <SafeVideoPlayer src={inspection.dossier.videoUrl} />
                    </div>
                  )}

                  {inspection.dossier.responses.length > 0 && (
                    <div className="space-y-3 pt-3 border-t border-slate-200">
                      <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Réponses médicales dans ce dossier
                      </p>
                      {inspection.dossier.responses.map((resp) => {
                        const isTarget =
                          inspection.targetResponse?.id === resp.id ||
                          inspection.report.responseId === resp.id;
                        return (
                          <div
                            key={resp.id}
                            className={`rounded-xl p-4 border space-y-2.5 ${
                              isTarget
                                ? 'bg-red-50/70 border-red-300 ring-2 ring-red-200'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-900">
                                {resp.doctorName} · {resp.doctorCategory}
                                {isTarget && (
                                  <span className="ml-2 px-2 py-0.5 bg-red-600 text-white rounded text-[10px]">
                                    RÉPONSE SIGNALÉE
                                  </span>
                                )}
                              </span>
                              <span className="font-mono-tabular text-slate-500">
                                {new Date(resp.createdAt).toLocaleString('fr-FR')}
                              </span>
                            </div>
                            {resp.textResponse && (
                              <p className="text-sm text-slate-800 whitespace-pre-line">
                                {resp.textResponse}
                              </p>
                            )}
                            {resp.audioUrl && (
                              <SafeAudioPlayer
                                src={resp.audioUrl}
                                label="Message vocal du médecin :"
                                className="max-w-md"
                              />
                            )}
                            {resp.videoUrl && (
                              <SafeVideoPlayer src={resp.videoUrl} />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Reported Consultation Sheet */}
              {inspection.consultation && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Fiche de consultation associée
                  </p>
                  <ConsultationSheetCard sheet={inspection.consultation} />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ImageLightboxModal
        imageUrl={lightbox?.url || null}
        imageName={lightbox?.name || ''}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}
