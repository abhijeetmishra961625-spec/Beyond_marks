import { COGNITIVE_SKILL_LABELS, type TestSubmission } from './models.ts';

function toPdfAscii(text: string): string {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function pdfEscape(text: string): string {
  return toPdfAscii(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toPdfAscii(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length <= maxChars) {
      current = (current + ' ' + word).trim();
    } else {
      if (current) lines.push(current);
      current = word.length > maxChars ? word.slice(0, maxChars) : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function getPerformanceSummaryText(subm: TestSubmission): string {
  const pct = subm.percentage;
  if (pct >= 85) {
    return 'Distinction Level — Strong conceptual mastery and high precision across cognitive skill domains.';
  }
  if (pct >= 70) {
    return 'Proficient Performance — Solid command of core concepts with minor accuracy gaps to refine.';
  }
  if (pct >= 50) {
    return 'Developing Mastery — Foundational concepts are understood; review learning materials and missed domains.';
  }
  return 'Foundational Support Recommended — Revisit topic learning materials and practice step-by-step exercises before retaking.';
}

export function buildSubmissionPdfBytes(subm: TestSubmission): Uint8Array {
  const pages: string[] = [];
  let cmds: string[] = [];
  let y = 740;

  const pushText = (
    x: number,
    yPos: number,
    size: number,
    text: string,
    bold = false,
    rgb: [number, number, number] = [0.06, 0.09, 0.16]
  ) => {
    const font = bold ? '/F2' : '/F1';
    cmds.push(
      `BT ${rgb[0].toFixed(2)} ${rgb[1].toFixed(2)} ${rgb[2].toFixed(2)} rg ${font} ${size} Tf ${x} ${yPos} Td (${pdfEscape(text)}) Tj ET`
    );
  };

  const pushRect = (x: number, yPos: number, w: number, h: number, rgb: [number, number, number], fill = true) => {
    const op = fill ? 'f' : 'S';
    const colorCmd = fill
      ? `${rgb[0].toFixed(2)} ${rgb[1].toFixed(2)} ${rgb[2].toFixed(2)} rg`
      : `${rgb[0].toFixed(2)} ${rgb[1].toFixed(2)} ${rgb[2].toFixed(2)} RG`;
    cmds.push(`${colorCmd} ${x} ${yPos} ${w} ${h} re ${op}`);
  };

  const startNewPage = () => {
    if (cmds.length > 0) pages.push(cmds.join('\n'));
    cmds = [];
    y = 740;
    pushRect(42, 760, 528, 22, [0.12, 0.25, 0.69], true);
    pushText(52, 767, 10, 'BEYOND MARKS  |  STUDENT REPORT CARD (CONTINUED)', true, [1, 1, 1]);
  };

  // Page 1 Header Banner
  pushRect(42, 720, 528, 54, [0.12, 0.25, 0.69], true);
  pushText(56, 751, 16, 'BEYOND MARKS', true, [1, 1, 1]);
  pushText(56, 733, 10, 'Official Student Cognitive Assessment Report Card', false, [0.85, 0.91, 1]);
  pushText(405, 735, 9, `Report ID: ${subm.reportId.slice(0, 24)}`, false, [0.85, 0.91, 1]);

  y = 696;
  const formattedDate = new Date(subm.submittedAt).toLocaleString();
  const minsUsed = Math.floor(subm.durationSecondsUsed / 60);
  const secsUsed = subm.durationSecondsUsed % 60;

  // Student & Assessment Info Box
  pushRect(42, 608, 528, 96, [0.97, 0.98, 0.99], true);
  pushRect(42, 608, 528, 96, [0.85, 0.88, 0.92], false);

  pushText(54, 686, 10, 'Student Name:', true);
  pushText(142, 686, 10, subm.studentName);
  pushText(320, 686, 10, 'Student ID:', true);
  pushText(400, 686, 10, subm.studentId);

  pushText(54, 668, 10, 'Subject:', true);
  pushText(142, 668, 10, subm.subjectName.slice(0, 28));
  pushText(320, 668, 10, 'Topic:', true);
  pushText(400, 668, 10, subm.topicName.slice(0, 28));

  pushText(54, 650, 10, 'Assessment:', true);
  pushText(142, 650, 10, subm.assessmentTitle.slice(0, 58));

  pushText(54, 632, 10, 'Test Date:', true);
  pushText(142, 632, 10, formattedDate);
  pushText(320, 632, 10, 'Time Taken:', true);
  pushText(400, 632, 10, `${minsUsed}m ${secsUsed}s`);

  pushText(54, 616, 10, 'Class / Course:', true);
  pushText(142, 616, 10, subm.studentCourse.slice(0, 28));
  pushText(320, 616, 10, 'Status:', true);
  pushText(400, 616, 10, subm.status);

  // Score Summary Strip
  pushRect(42, 540, 528, 54, [0.94, 0.96, 1.0], true);
  pushRect(42, 540, 528, 54, [0.76, 0.83, 0.95], false);

  pushText(56, 576, 9, 'OBTAINED MARKS', true, [0.28, 0.34, 0.43]);
  pushText(56, 554, 15, `${subm.obtainedMarks} / ${subm.totalMarks}`, true, [0.12, 0.25, 0.69]);

  pushText(198, 576, 9, 'PERCENTAGE', true, [0.28, 0.34, 0.43]);
  pushText(198, 554, 15, `${subm.percentage}%`, true, [0.12, 0.25, 0.69]);

  pushText(318, 576, 9, 'CORRECT / INCORRECT', true, [0.28, 0.34, 0.43]);
  pushText(318, 554, 15, `${subm.correctCount} Correct / ${subm.incorrectCount} Wrong`, true);

  pushText(482, 576, 9, 'UNANSWERED', true, [0.28, 0.34, 0.43]);
  pushText(482, 554, 15, `${subm.unansweredCount}`, true);

  // Cognitive Skill-Wise Breakdown
  y = 516;
  if (subm.skillBreakdown && subm.skillBreakdown.length > 0) {
    pushText(42, y, 11, 'Skill-Wise Cognitive Score Breakdown', true);
    y -= 16;
    for (const sk of subm.skillBreakdown) {
      if (y < 90) startNewPage();
      pushText(
        48,
        y,
        9.5,
        `${sk.label}: ${sk.earnedMarks}/${sk.maxMarks} marks (${sk.percentage}%) - ${sk.correctCount}/${sk.questionCount} correct`,
        false,
        [0.12, 0.25, 0.48]
      );
      y -= 14;
    }
    y -= 6;
  }

  // Performance Summary & Teacher Remarks
  if (y < 110) startNewPage();
  pushText(42, y, 11, 'Performance Summary', true);
  y -= 16;
  for (const line of wrapText(getPerformanceSummaryText(subm), 92)) {
    if (y < 80) startNewPage();
    pushText(42, y, 10, line, false, [0.24, 0.29, 0.36]);
    y -= 14;
  }

  if (subm.teacherRemarks) {
    y -= 6;
    if (y < 100) startNewPage();
    pushText(42, y, 11, 'Teacher Evaluation Remarks', true);
    y -= 16;
    for (const line of wrapText(subm.teacherRemarks, 92)) {
      if (y < 80) startNewPage();
      pushText(42, y, 10, line, false, [0.15, 0.25, 0.45]);
      y -= 14;
    }
  }

  // Question Breakdown
  y -= 12;
  if (y < 120) startNewPage();
  pushText(42, y, 12, 'Question-by-Question Evaluation', true);
  y -= 18;

  const keys = ['A', 'B', 'C', 'D'];
  subm.answers.forEach((ans, idx) => {
    if (y < 120) startNewPage();

    const isSubj = ans.questionType === 'subjective';
    const hasSubjText = Boolean(ans.subjectiveAnswerText?.trim());
    const statusLabel = isSubj
      ? (!hasSubjText ? 'UNANSWERED' : subm.status === 'Teacher Reviewed' ? 'EVALUATED' : 'SUBJECTIVE')
      : ans.selectedOptionIndex === null
        ? 'UNANSWERED'
        : ans.isCorrect
          ? 'CORRECT'
          : 'INCORRECT';
    const statusRgb: [number, number, number] = isSubj
      ? (!hasSubjText
          ? [0.4, 0.45, 0.52]
          : ans.awardedMarks > 0
            ? [0.02, 0.58, 0.41]
            : [0.12, 0.25, 0.69])
      : ans.selectedOptionIndex === null
        ? [0.4, 0.45, 0.52]
        : ans.isCorrect
          ? [0.02, 0.58, 0.41]
          : [0.82, 0.16, 0.16];

    const skillName = COGNITIVE_SKILL_LABELS[ans.cognitiveSkill] ?? 'Analytical Thinking';
    pushText(
      42,
      y,
      10,
      `Q${idx + 1}. [${skillName}] [${statusLabel} - ${ans.awardedMarks}/${ans.marks} marks]`,
      true,
      statusRgb
    );
    y -= 14;

    for (const qLine of wrapText(ans.questionText, 90)) {
      if (y < 70) startNewPage();
      pushText(48, y, 9.5, qLine, false);
      y -= 12;
    }

    if (isSubj) {
      const resp = hasSubjText ? ans.subjectiveAnswerText!.trim() : 'Not Answered';
      if (y < 70) startNewPage();
      pushText(48, y, 9, `Student Response: ${toPdfAscii(resp).slice(0, 74)}`, false, [0.3, 0.35, 0.42]);
      y -= 16;
    } else {
      const chosen =
        ans.selectedOptionIndex !== null
          ? `${keys[ans.selectedOptionIndex]}. ${ans.options[ans.selectedOptionIndex] ?? ''}`
          : 'Not Answered';
      const expected = `${keys[ans.correctOptionIndex]}. ${ans.options[ans.correctOptionIndex] ?? ''}`;

      if (y < 70) startNewPage();
      pushText(48, y, 9, `Your Answer: ${toPdfAscii(chosen).slice(0, 78)}`, false, [0.3, 0.35, 0.42]);
      y -= 12;
      pushText(48, y, 9, `Correct Answer: ${toPdfAscii(expected).slice(0, 75)}`, false, [0.05, 0.42, 0.28]);
      y -= 16;
    }
  });

  pages.push(cmds.join('\n'));

  // Assemble PDF 1.4 objects
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds: number[] = [];
  for (const content of pages) {
    const streamLen = content.length;
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${content}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function downloadSubmissionPdf(subm: TestSubmission): void {
  const bytes = buildSubmissionPdfBytes(subm);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeName = `${subm.studentId}_${subm.assessmentTitle}`
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .slice(0, 48);
  const a = document.createElement('a');
  a.href = url;
  a.download = `BeyondMarks_Report_${safeName}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
