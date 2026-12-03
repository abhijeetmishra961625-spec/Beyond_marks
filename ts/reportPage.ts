import { COGNITIVE_SKILL_LABELS } from './models.ts';
import { downloadSubmissionPdf, getPerformanceSummaryText } from './pdfExport.ts';
import { getSubmissionById, listSubmissions } from './storage.ts';
import { escapeHtml, formatDateTime, formatDuration, icons, showToast } from './ui.ts';

function initReportCardPage(): void {
  const host = document.getElementById('reportCardHost');
  const printBtn = document.getElementById('reportPrintBtn') as HTMLButtonElement | null;
  const pdfBtn = document.getElementById('reportDownloadPdfBtn') as HTMLButtonElement | null;
  if (!host) return;

  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get('submissionId');
  const fromRole = params.get('from') === 'teacher' ? 'teacher' : 'student';

  const allSubmissions = listSubmissions();
  const active = (requestedId ? getSubmissionById(requestedId) : null) ?? allSubmissions[0] ?? null;

  if (!active) {
    if (printBtn) printBtn.disabled = true;
    if (pdfBtn) pdfBtn.disabled = true;
    host.innerHTML = `
      <div class="bm-card" style="max-width: 640px; margin: 2rem auto; text-align: center;">
        <h1 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">No Report Cards Available Yet</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">Select a student profile and complete an assigned cognitive assessment to generate a printable and downloadable PDF report card.</p>
        <a href="/student.html?tab=curriculum" class="bm-btn bm-btn-primary">Go to Student Portal</a>
      </div>`;
    return;
  }

  const keys = ['A', 'B', 'C', 'D'];
  const summaryText = getPerformanceSummaryText(active);
  const tierClass =
    active.percentage >= 75
      ? 'bm-status-good'
      : active.percentage >= 50
        ? 'bm-status-warn'
        : 'bm-status-danger';

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.25rem; max-width: 960px; margin: 0 auto;">
      <div class="bm-row-between bm-no-print">
        <div class="bm-row-actions">
          <a href="${fromRole === 'teacher' ? '/teacher.html?tab=submissions' : '/student.html?tab=history'}" class="bm-btn bm-btn-secondary bm-btn-sm">
            ${fromRole === 'teacher' ? 'Back to Teacher Submissions' : 'Back to Student History'}
          </a>
        </div>
        ${
          allSubmissions.length > 1
            ? `<div style="display: flex; align-items: center; gap: 0.5rem;">
                <label for="switchReportSelect" class="bm-subtle" style="font-size: 0.84rem;">Switch Report:</label>
                <select id="switchReportSelect" class="bm-select" style="width: auto; max-width: 340px;">
                  ${allSubmissions
                    .map(
                      (s) =>
                        `<option value="${escapeHtml(s.id)}" ${s.id === active.id ? 'selected' : ''}>${escapeHtml(s.studentName)} (${escapeHtml(s.studentId)}) — ${escapeHtml(s.assessmentTitle)} (${s.percentage}%)</option>`
                    )
                    .join('')}
                </select>
              </div>`
            : ''
        }
      </div>

      <article class="bm-report-sheet">
        <div class="bm-report-banner">
          <div>
            <div style="font-size: 0.8rem; opacity: 0.88; letter-spacing: 0.04em;">BEYOND MARKS</div>
            <h1 style="color: #FFFFFF; font-size: 1.55rem; font-weight: 700;">Official Student Report Card</h1>
          </div>
          <div style="text-align: right;">
            <div class="bm-mono" style="font-size: 0.82rem; opacity: 0.9;">Report ID: ${escapeHtml(active.reportId)}</div>
            <div style="font-size: 0.84rem; opacity: 0.9;">${escapeHtml(active.status)}</div>
          </div>
        </div>

        <div class="bm-grid-2" style="gap: 1rem; margin-bottom: 1.5rem;">
          <div class="bm-surface-inset bm-stack" style="gap: 0.35rem;">
            <div style="font-size: 0.82rem;" class="bm-subtle">Student Information</div>
            <div><strong>Student Name:</strong> ${escapeHtml(active.studentName)}</div>
            <div><strong>Student ID:</strong> <span class="bm-mono">${escapeHtml(active.studentId)}</span></div>
            <div><strong>Class / Course:</strong> ${escapeHtml(active.studentCourse)}</div>
          </div>
          <div class="bm-surface-inset bm-stack" style="gap: 0.35rem;">
            <div style="font-size: 0.82rem;" class="bm-subtle">Assessment Details</div>
            <div><strong>Subject:</strong> ${escapeHtml(active.subjectName)}</div>
            <div><strong>Topic:</strong> ${escapeHtml(active.topicName)}</div>
            <div><strong>Assessment Name:</strong> ${escapeHtml(active.assessmentTitle)}</div>
            <div><strong>Test Date:</strong> ${escapeHtml(formatDateTime(active.submittedAt))} · <span class="bm-mono">${formatDuration(active.durationSecondsUsed)}</span></div>
          </div>
        </div>

        <div class="bm-grid-4" style="margin-bottom: 1.5rem;">
          <div class="bm-card-compact">
            <div class="bm-subtle" style="font-size: 0.8rem;">Obtained / Total Marks</div>
            <div class="bm-metric-value bm-mono">${active.obtainedMarks} / ${active.totalMarks}</div>
          </div>
          <div class="bm-card-compact">
            <div class="bm-subtle" style="font-size: 0.8rem;">Percentage</div>
            <div class="bm-metric-value bm-mono ${tierClass}">${active.percentage}%</div>
          </div>
          <div class="bm-card-compact">
            <div class="bm-subtle" style="font-size: 0.8rem;">Correct Answers</div>
            <div class="bm-metric-value bm-mono bm-status-good">${active.correctCount}</div>
          </div>
          <div class="bm-card-compact">
            <div class="bm-subtle" style="font-size: 0.8rem;">Incorrect / Unanswered</div>
            <div class="bm-metric-value bm-mono bm-status-danger">${active.incorrectCount} / ${active.unansweredCount}</div>
          </div>
        </div>

        ${
          active.skillBreakdown && active.skillBreakdown.length > 0
            ? `
          <div class="bm-stack" style="gap: 0.75rem; margin-bottom: 1.5rem;">
            <h2 style="font-size: 1.08rem; font-weight: 700;">Cognitive Skill-Wise Breakdown</h2>
            <div class="bm-grid-2" style="gap: 0.65rem;">
              ${active.skillBreakdown
                .map(
                  (sk) => `
                <div class="bm-surface-inset" style="padding: 0.72rem 0.95rem;">
                  <div class="bm-row-between" style="margin-bottom: 0.3rem;">
                    <span style="font-weight: 600; font-size: 0.9rem;">${escapeHtml(sk.label)}</span>
                    <span class="bm-mono" style="font-size: 0.84rem; font-weight: 700;">
                      ${sk.earnedMarks}/${sk.maxMarks} marks (${sk.percentage}%)
                    </span>
                  </div>
                  <div style="height: 6px; background: var(--bm-border); border-radius: 99px; overflow: hidden;">
                    <div style="height: 100%; width: ${sk.percentage}%; background: var(--bm-accent);"></div>
                  </div>
                </div>`
                )
                .join('')}
            </div>
          </div>`
            : ''
        }

        <div class="bm-surface-inset bm-stack" style="gap: 0.5rem; margin-bottom: 1.5rem;">
          <h2 style="font-size: 1.05rem; font-weight: 700;">Performance Summary</h2>
          <p class="bm-muted" style="font-size: 0.94rem;">${escapeHtml(summaryText)}</p>
          ${
            active.teacherRemarks
              ? `<div style="padding-top: 0.5rem; border-top: 1px solid var(--bm-border); font-size: 0.92rem;">
                  <strong>Teacher Remarks:</strong> ${escapeHtml(active.teacherRemarks)}
                </div>`
              : ''
          }
        </div>

        <div class="bm-stack" style="gap: 0.75rem;">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">Question-by-Question Answer Breakdown</h2>
            <div class="bm-row-actions bm-no-print">
              <button type="button" id="inlinePrintBtn" class="bm-btn bm-btn-secondary bm-btn-sm">${icons.printer()} Print Report</button>
              <button type="button" id="inlinePdfBtn" class="bm-btn bm-btn-primary bm-btn-sm">${icons.download()} Download PDF</button>
            </div>
          </div>

          <div class="bm-table-wrap">
            <table class="bm-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Question &amp; Skill Domain</th>
                  <th>Your Answer</th>
                  <th>Correct Answer</th>
                  <th class="bm-num-col">Marks</th>
                </tr>
              </thead>
              <tbody>
                ${active.answers
                  .map((ans, idx) => {
                    const isSubj = ans.questionType === 'subjective';
                    const chosen = isSubj
                      ? (ans.subjectiveAnswerText?.trim() || 'Unanswered')
                      : ans.selectedOptionIndex !== null
                        ? `${keys[ans.selectedOptionIndex]}. ${ans.options[ans.selectedOptionIndex]}`
                        : 'Unanswered';
                    const expected = isSubj
                      ? 'Teacher Evaluated'
                      : `${keys[ans.correctOptionIndex]}. ${ans.options[ans.correctOptionIndex]}`;
                    const statusClass = isSubj
                      ? (!ans.subjectiveAnswerText?.trim()
                          ? 'bm-subtle'
                          : ans.awardedMarks > 0
                            ? 'bm-status-good'
                            : 'bm-status-info')
                      : ans.selectedOptionIndex === null
                        ? 'bm-subtle'
                        : ans.isCorrect
                          ? 'bm-status-good'
                          : 'bm-status-danger';
                    return `
                    <tr>
                      <td class="bm-mono" style="font-weight: 700;">${idx + 1}</td>
                      <td>
                        <div class="bm-status-info" style="font-size: 0.76rem; margin-bottom: 0.15rem;">${escapeHtml(COGNITIVE_SKILL_LABELS[ans.cognitiveSkill] ?? 'Analytical Thinking')}</div>
                        <div style="font-weight: 500;">${escapeHtml(ans.questionText)}</div>
                        ${
                          ans.explanation
                            ? `<div class="bm-subtle" style="font-size: 0.8rem; margin-top: 0.2rem;">${escapeHtml(ans.explanation)}</div>`
                            : ''
                        }
                      </td>
                      <td class="${statusClass}">${escapeHtml(chosen)}</td>
                      <td class="${isSubj ? 'bm-subtle' : 'bm-status-good'}">${escapeHtml(expected)}</td>
                      <td class="bm-num-col">${ans.awardedMarks} / ${ans.marks}</td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </article>
    </div>
  `;

  const triggerPdf = () => {
    downloadSubmissionPdf(active);
    showToast('Report Card PDF downloaded.', 'success');
  };
  const triggerPrint = () => {
    window.print();
  };

  pdfBtn?.addEventListener('click', triggerPdf);
  printBtn?.addEventListener('click', triggerPrint);
  document.getElementById('inlinePdfBtn')?.addEventListener('click', triggerPdf);
  document.getElementById('inlinePrintBtn')?.addEventListener('click', triggerPrint);

  document.getElementById('switchReportSelect')?.addEventListener('change', (e) => {
    const id = (e.target as HTMLSelectElement).value;
    window.location.href = `/report.html?submissionId=${encodeURIComponent(id)}&from=${fromRole}`;
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initReportCardPage);
} else {
  initReportCardPage();
}
