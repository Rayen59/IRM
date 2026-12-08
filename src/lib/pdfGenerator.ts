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

function formatIssuedDateTime(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return 'Aujourd’hui';
  const datePart = d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} à ${timePart}`;
}

export function downloadConsultationPdf(sheet: ConsultationSheet) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const issuedDateTime = formatIssuedDateTime(sheet.createdAt);

  // Pure white A4 background
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  // Black ink throughout
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  let y = 18;

  // --- HEADER ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('CABINET MÉDICAL OFFICIEL', margin, y);

  doc.setFontSize(17);
  doc.text('Dr.Med Rayen Bouazizi', margin, y + 7.5);

  doc.setFontSize(9.5);
  doc.text(`Spécialité : ${sheet.doctorCategory}`, margin, y + 13.5);
  doc.text(sheet.clinicLocation, margin, y + 18.8);

  // Right-side framed title
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.6);
  doc.rect(pageWidth - margin - 74, y - 3, 74, 9.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text('FICHE DE CONSULTATION MÉDICALE', pageWidth - margin - 37, y + 3, {
    align: 'center',
  });

  doc.setFontSize(9);
  doc.text(`N° Référence : ${sheet.referenceCode}`, pageWidth - margin, y + 12.8, {
    align: 'right',
  });
  doc.text(`Émise le ${issuedDateTime}`, pageWidth - margin, y + 18.2, {
    align: 'right',
  });

  y += 24;
  doc.setLineWidth(0.8);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  // --- 2-COLUMN IDENTIFICATION TABLE ---
  const boxH = 42;
  const halfW = contentWidth / 2;

  doc.setLineWidth(0.6);
  doc.rect(margin, y, contentWidth, boxH);
  doc.line(margin + halfW, y, margin + halfW, y + boxH);

  // Left: Practitioner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('1. PRATICIEN & ÉTABLISSEMENT', margin + 4, y + 6.5);
  doc.setLineWidth(0.4);
  doc.line(margin + 4, y + 8.5, margin + halfW - 4, y + 8.5);

  doc.setFontSize(9.5);
  doc.text(`Médecin : ${sheet.doctorName}`, margin + 4, y + 14.5);
  doc.text(`Spécialité : ${sheet.doctorCategory}`, margin + 4, y + 20.5);
  const locLines = doc.splitTextToSize(
    `Lieu : ${sheet.clinicLocation}`,
    halfW - 8,
  ) as string[];
  doc.text(locLines.slice(0, 2), margin + 4, y + 26.5);

  // Right: Patient & Appointment
  const rightX = margin + halfW;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('2. PATIENT & CONVOCATION', rightX + 4, y + 6.5);
  doc.line(rightX + 4, y + 8.5, pageWidth - margin - 4, y + 8.5);

  doc.setFontSize(9.5);
  doc.text(`Patient : ${sheet.patientName}`, rightX + 4, y + 14.5);
  doc.text(`Téléphone : ${sheet.patientPhone || 'Non précisé'}`, rightX + 4, y + 20);
  const emailLines = doc.splitTextToSize(
    `E-mail : ${sheet.patientEmail || 'Non précisé'}`,
    halfW - 8,
  ) as string[];
  doc.text(emailLines[0] || '', rightX + 4, y + 25.5);

  const rdvLines = doc.splitTextToSize(
    `RDV : ${formatFrenchDate(sheet.appointmentDate)} à ${sheet.appointmentTime}`,
    halfW - 8,
  ) as string[];
  doc.text(rdvLines.slice(0, 2), rightX + 4, y + 32.5);

  y += boxH + 10;

  // --- SECTION 3: ITEMS TO BRING ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('3. PIÈCES ET EXAMENS À APPORTER LORS DE LA CONSULTATION', margin, y);
  y += 2.5;
  doc.setLineWidth(0.55);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);

  if (sheet.itemsToBring.length === 0) {
    doc.text(
      'Aucun document spécifique exigé hormis votre pièce d’identité.',
      margin + 2,
      y,
    );
    y += 8;
  } else {
    sheet.itemsToBring.forEach((item, idx) => {
      if (y > 220) {
        doc.addPage();
        doc.setFillColor(255, 255, 255);
        doc.rect(0, 0, pageWidth, pageHeight, 'F');
        doc.setTextColor(0, 0, 0);
        doc.setDrawColor(0, 0, 0);
        y = 20;
      }
      // Square checkbox
      doc.setLineWidth(0.5);
      doc.rect(margin + 1, y - 3.3, 3.8, 3.8);
      doc.setFont('helvetica', 'bold');
      doc.text(`${idx + 1}.`, margin + 7.5, y);
      const wrapped = doc.splitTextToSize(item, contentWidth - 16) as string[];
      doc.text(wrapped, margin + 14, y);
      y += wrapped.length * 5.4 + 3;
    });
  }

  y += 6;

  // --- SECTION 4: DOCTOR NOTES ---
  if (y > 205) {
    doc.addPage();
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);
    y = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('4. OBSERVATIONS, PRESCRIPTIONS ET CONSIGNES MÉDICALES', margin, y);
  y += 2.5;
  doc.setLineWidth(0.55);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4;

  const notesText =
    sheet.doctorNotes ||
    'Merci de vous présenter 10 minutes avant l’heure du rendez-vous muni(e) de l’ensemble des documents demandés ci-dessus.';
  const noteLines = doc.splitTextToSize(notesText, contentWidth - 10) as string[];
  const notesBoxH = Math.max(36, noteLines.length * 5.6 + 12);

  doc.setLineWidth(0.6);
  doc.rect(margin, y, contentWidth, notesBoxH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(noteLines, margin + 5, y + 8);

  // --- BOTTOM OF A4 PAGE: AUTOMATIC DATE/TIME & REAL SIGNATURE ---
  const footerY = 234;
  doc.setLineWidth(0.7);
  doc.line(margin, footerY, pageWidth - margin, footerY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Fait le ${issuedDateTime}`, margin, footerY + 7.5);
  doc.setFontSize(8.5);
  doc.text(
    'Document médical officiel — À présenter le jour de la consultation.',
    margin,
    footerY + 13.5,
  );
  doc.text(`Référence : ${sheet.referenceCode}`, margin, footerY + 19);

  // Right side: Doctor signature
  const sigCenterX = pageWidth - margin - 34;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('SIGNATURE ET CACHET DU MÉDECIN', sigCenterX, footerY + 6.5, {
    align: 'center',
  });

  if (sheet.signatureImageUrl && sheet.signatureImageUrl.startsWith('data:image/')) {
    try {
      doc.addImage(
        sheet.signatureImageUrl,
        'PNG',
        pageWidth - margin - 62,
        footerY + 8,
        56,
        17,
      );
    } catch {
      doc.setFont('times', 'bolditalic');
      doc.setFontSize(14);
      doc.text(
        sheet.handwrittenSignature || sheet.doctorName,
        sigCenterX,
        footerY + 19,
        {align: 'center'},
      );
    }
  } else {
    doc.setFont('times', 'bolditalic');
    doc.setFontSize(14);
    doc.text(
      sheet.handwrittenSignature || sheet.doctorName,
      sigCenterX,
      footerY + 19,
      {align: 'center'},
    );
  }

  doc.setLineWidth(0.5);
  doc.line(pageWidth - margin - 66, footerY + 27, pageWidth - margin - 2, footerY + 27);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text(sheet.doctorName, sigCenterX, footerY + 32, {align: 'center'});
  doc.setFontSize(8.2);
  doc.text(sheet.doctorCategory, sigCenterX, footerY + 36.5, {align: 'center'});

  // Page footer
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text(
      `Dr.Med Rayen Bouazizi · Fiche de Consultation A4 · Réf ${sheet.referenceCode}`,
      margin,
      287,
    );
    doc.text(`Page ${i} / ${pageCount}`, pageWidth - margin, 287, {
      align: 'right',
    });
  }

  doc.save(`Fiche-Consultation-A4-${sheet.referenceCode}.pdf`);
}
