import {jsPDF} from 'jspdf';
import type {ConsultationSheet} from '../types/medical';

function formatFrenchDate(dateStr: string): string {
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

export function downloadConsultationPdf(sheet: ConsultationSheet) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 0;

  // Top medical header bar
  doc.setFillColor(11, 87, 208); // #0B57D0
  doc.rect(0, 0, pageWidth, 36, 'F');

  // Emerald bottom accent line under header
  doc.setFillColor(5, 150, 105); // #059669
  doc.rect(0, 36, pageWidth, 1.8, 'F');

  // Monogram badge "DR"
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, 8, 12, 12, 2.2, 2.2, 'F');
  doc.setTextColor(11, 87, 208);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('DR', margin + 6, 15.8, {align: 'center'});

  // Clinic Title
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16.5);
  doc.text('Dr.Med Rayen Bouazizi', margin + 16, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(219, 234, 254);
  doc.text('FICHE OFFICIELLE DE CONSULTATION RÉELLE EN CABINET', margin + 16, 20.5);

  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`Réf. Document : ${sheet.referenceCode}`, pageWidth - margin, 13.5, {
    align: 'right',
  });
  doc.text(
    `Émise le ${new Date(sheet.createdAt).toLocaleDateString('fr-FR')}`,
    pageWidth - margin,
    19.5,
    {align: 'right'},
  );
  doc.setTextColor(167, 243, 208);
  doc.setFont('helvetica', 'bold');
  doc.text('STATUT : RENDEZ-VOUS CONFIRMÉ', pageWidth - margin, 26.5, {
    align: 'right',
  });

  y = 46;

  // Side-by-side cards: Practitioner & Patient/Appointment
  const colGap = 6;
  const colWidth = (contentWidth - colGap) / 2;
  const cardHeight = 40;

  // Left card: Practitioner
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, colWidth, cardHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 87, 208);
  doc.text('PRATICIEN & LIEU DE CONSULTATION', margin + 5, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(sheet.doctorName, margin + 5, y + 14.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(11, 87, 208);
  doc.text(`Spécialité : ${sheet.doctorCategory}`, margin + 5, y + 20.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const locLines = doc.splitTextToSize(
    `Lieu : ${sheet.clinicLocation}`,
    colWidth - 10,
  ) as string[];
  doc.text(locLines.slice(0, 2), margin + 5, y + 26.5);

  // Right card: Patient & Appointment
  const rightX = margin + colWidth + colGap;
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(rightX, y, colWidth, cardHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(4, 120, 87);
  doc.text('PATIENT & CONVOCATION', rightX + 5, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(sheet.patientName, rightX + 5, y + 14.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(5, 150, 105);
  const dateLines = doc.splitTextToSize(
    `${formatFrenchDate(sheet.appointmentDate)} · ${sheet.appointmentTime}`,
    colWidth - 10,
  ) as string[];
  doc.text(dateLines.slice(0, 2), rightX + 5, y + 20.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  doc.text(`Tél : ${sheet.patientPhone || 'Non précisé'}`, rightX + 5, y + 30);
  const emailText = doc.splitTextToSize(
    `E-mail : ${sheet.patientEmail || 'Non précisé'}`,
    colWidth - 10,
  ) as string[];
  doc.text(emailText[0] || '', rightX + 5, y + 35.5);

  y += cardHeight + 10;

  // Section 2: Checklist Items to Bring
  doc.setFillColor(11, 87, 208);
  doc.rect(margin, y, 3, 5.5, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('PIÈCES & EXAMENS À APPORTER OBLIGATOIREMENT', margin + 6, y + 4.3);
  y += 10;

  if (sheet.itemsToBring.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Aucun document spécifique exigé hormis votre pièce d’identité.',
      margin + 4,
      y,
    );
    y += 8;
  } else {
    sheet.itemsToBring.forEach((item, idx) => {
      if (y > 245) {
        doc.addPage();
        y = 20;
      }
      const wrapped = doc.splitTextToSize(item, contentWidth - 20) as string[];
      const rowHeight = Math.max(9, wrapped.length * 5.2 + 4);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y - 4, contentWidth, rowHeight, 1.8, 1.8, 'FD');

      // Numbered badge
      doc.setFillColor(11, 87, 208);
      doc.roundedRect(margin + 3, y - 2.2, 5.5, 5.5, 1, 1, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(String(idx + 1), margin + 5.75, y + 1.6, {align: 'center'});

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(30, 41, 59);
      doc.text(wrapped, margin + 12, y + 1.5);

      y += rowHeight + 2.5;
    });
  }

  y += 6;

  // Section 3: Doctor Notes & Instructions
  if (y > 215) {
    doc.addPage();
    y = 20;
  }
  doc.setFillColor(5, 150, 105);
  doc.rect(margin, y, 3, 5.5, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('CONSIGNES & RECOMMANDATIONS PRÉ-CONSULTATION', margin + 6, y + 4.3);
  y += 9;

  const notesText =
    sheet.doctorNotes ||
    'Merci de vous présenter 10 minutes avant l’heure du rendez-vous avec l’ensemble de vos examens antérieurs.';
  const noteLines = doc.splitTextToSize(notesText, contentWidth - 12) as string[];
  const boxHeight = Math.max(24, noteLines.length * 5.8 + 12);

  doc.setFillColor(248, 250, 253);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(margin, y, contentWidth, boxHeight, 2.5, 2.5, 'FD');

  doc.setFont('times', 'italic');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(noteLines, margin + 6, y + 8.5);
  y += boxHeight + 12;

  // Section 4: Official Doctor Stamp & Signature
  if (y > 240) {
    doc.addPage();
    y = 24;
  }

  const stampW = 86;
  const stampH = 38;
  const stampX = pageWidth - margin - stampW;

  doc.setFillColor(248, 250, 255);
  doc.setDrawColor(11, 87, 208);
  doc.setLineWidth(0.5);
  doc.roundedRect(stampX, y, stampW, stampH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(11, 87, 208);
  doc.text('CACHET OFFICIEL & SIGNATURE DU MÉDECIN', stampX + stampW / 2, y + 6.5, {
    align: 'center',
  });

  doc.setDrawColor(203, 213, 225);
  doc.line(stampX + 8, y + 9, stampX + stampW - 8, y + 9);

  doc.setFont('times', 'italic');
  doc.setFontSize(16);
  doc.setTextColor(11, 87, 208);
  doc.text(
    sheet.handwrittenSignature || sheet.doctorName,
    stampX + stampW / 2,
    y + 21,
    {align: 'center'},
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(sheet.doctorName, stampX + stampW / 2, y + 29, {align: 'center'});

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(sheet.doctorCategory, stampX + stampW / 2, y + 34, {align: 'center'});

  // Footer on all pages
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, 279, pageWidth - margin, 279);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Plateforme Dr.Med Rayen Bouazizi · Réf ${sheet.referenceCode} — Document officiel à présenter au cabinet`,
      margin,
      284.5,
    );
    doc.text(`Page ${i} / ${pageCount}`, pageWidth - margin, 284.5, {
      align: 'right',
    });
  }

  doc.save(`Fiche-Consultation-${sheet.referenceCode}.pdf`);
}
