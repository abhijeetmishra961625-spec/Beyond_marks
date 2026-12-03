import { COGNITIVE_SKILL_LABELS, type Assessment, type StudentProfile } from './models.ts';
import {
  getActiveStudent,
  getAssessmentById,
  getLatestSubmissionForTest,
  isAssessmentAssignedToStudent,
  loadStore,
  submitTestAttempt,
} from './storage.ts';
import { confirmDialog, escapeHtml, formatDuration, showToast } from './ui.ts';

function initAssessmentRunner(): void {
  const host = document.getElementById('assessmentRunnerHost');
  const titleEl = document.getElementById('runnerHeaderTitle');
  const studentTagEl = document.getElementById('runnerStudentTag');
  if (!host) return;

  const params = new URLSearchParams(window.location.search);
  const testId = params.get('testId') ?? '';
  const allowRetake = params.get('retake') === '1';

  const student = getActiveStudent();
  if (!student) {
    if (studentTagEl) studentTagEl.textContent = 'No Profile Selected';
    host.innerHTML = `
      <div class="bm-card" style="max-width: 640px; margin: 2rem auto;">
        <h1 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">Select a Student Profile First</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">Please select your student profile in the Student Portal before starting a timed cognitive assessment.</p>
        <a href="/student.html" class="bm-btn bm-btn-primary">Choose Student Profile</a>
      </div>`;
    return;
  }

  if (studentTagEl) studentTagEl.textContent = `${student.fullName} · ${student.studentId}`;

  const assessment = getAssessmentById(testId);
  if (!assessment) {
    host.innerHTML = `
      <div class="bm-card" style="max-width: 640px; margin: 2rem auto;">
        <h1 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">Assessment Not Found</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">The requested assessment ID does not exist in Local Storage.</p>
        <a href="/student.html?tab=curriculum" class="bm-btn bm-btn-primary">Return to Assigned Tests</a>
      </div>`;
    return;
  }

  if (!assessment.published) {
    host.innerHTML = `
      <div class="bm-card" style="max-width: 640px; margin: 2rem auto;">
        <h1 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">Assessment Unpublished</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">Students can only attempt assessments published by teachers. Publish this test from the Teacher Portal to unlock it.</p>
        <div class="bm-row-actions">
          <a href="/student.html?tab=curriculum" class="bm-btn bm-btn-primary">Return to Student Portal</a>
          <a href="/teacher.html?tab=assessments" class="bm-btn bm-btn-secondary">Open Teacher Portal</a>
        </div>
      </div>`;
    return;
  }

  if (!isAssessmentAssignedToStudent(assessment, student.id)) {
    host.innerHTML = `
      <div class="bm-card" style="max-width: 640px; margin: 2rem auto;">
        <h1 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">Assessment Not Assigned</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">This cognitive assessment is assigned to specific students and is not currently assigned to ${escapeHtml(student.fullName)} (${escapeHtml(student.studentId)}).</p>
        <a href="/student.html?tab=curriculum" class="bm-btn bm-btn-primary">Return to Assigned Tests</a>
      </div>`;
    return;
  }

  if (assessment.questions.length === 0) {
    host.innerHTML = `
      <div class="bm-card" style="max-width: 640px; margin: 2rem auto;">
        <h1 style="font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">No Questions Configured</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">This assessment currently has zero MCQ questions.</p>
        <a href="/student.html?tab=curriculum" class="bm-btn bm-btn-primary">Back to Student Portal</a>
      </div>`;
    return;
  }

  const existing = getLatestSubmissionForTest(assessment.id, student.id);
  if (existing && !allowRetake) {
    host.innerHTML = `
      <div class="bm-card" style="max-width: 660px; margin: 2rem auto;">
        <div class="bm-meta-line" style="margin-bottom: 0.4rem;">
          <span class="bm-status-good">Already Submitted</span>
          <span class="bm-meta-sep">·</span>
          <span>Duplicate Submission Guard</span>
        </div>
        <h1 style="font-size: 1.45rem; font-weight: 700; margin-bottom: 0.5rem;">${escapeHtml(assessment.title)}</h1>
        <p class="bm-muted" style="margin-bottom: 1.25rem;">
          ${escapeHtml(student.fullName)} already submitted this assessment with a score of <strong>${existing.obtainedMarks} / ${existing.totalMarks} (${existing.percentage}%)</strong>. Open your Report Card below or explicitly start a fresh attempt.
        </p>
        <div class="bm-row-actions">
          <a href="/report.html?submissionId=${encodeURIComponent(existing.id)}&from=student" class="bm-btn bm-btn-primary">View Report Card</a>
          <a href="/assessment.html?testId=${encodeURIComponent(assessment.id)}&retake=1" class="bm-btn bm-btn-secondary">Start Fresh Attempt</a>
        </div>
      </div>`;
    return;
  }

  startActiveTest(host, titleEl, assessment, student);
}

function startActiveTest(
  host: HTMLElement,
  titleEl: HTMLElement | null,
  assessment: Assessment,
  student: StudentProfile
): void {
  const store = loadStore();
  const subject = store.subjects.find((s) => s.id === assessment.subjectId);
  const topic = store.topics.find((t) => t.id === assessment.topicId);
  if (titleEl) titleEl.textContent = assessment.title;

  const draftKey = `bm_test_draft_${student.id}_${assessment.id}`;
  let currentIndex = 0;
  const selectedAnswers: Record<string, number | null> = {};
  const subjectiveAnswers: Record<string, string> = {};
  const questionTimes: Record<string, number> = {};
  const totalAllocatedSeconds = assessment.durationMinutes * 60;
  let remainingSeconds = totalAllocatedSeconds;
  let elapsedSeconds = 0;
  let isSubmitting = false;
  const submissionToken = `subm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  let timerId = 0;

  try {
    const savedDraftRaw = window.localStorage.getItem(draftKey);
    if (savedDraftRaw) {
      const savedDraft = JSON.parse(savedDraftRaw) as {
        currentIndex?: number;
        selectedAnswers?: Record<string, number | null>;
        subjectiveAnswers?: Record<string, string>;
        questionTimes?: Record<string, number>;
        elapsedSeconds?: number;
        remainingSeconds?: number;
      };
      if (savedDraft && typeof savedDraft === 'object') {
        if (savedDraft.selectedAnswers) Object.assign(selectedAnswers, savedDraft.selectedAnswers);
        if (savedDraft.subjectiveAnswers) Object.assign(subjectiveAnswers, savedDraft.subjectiveAnswers);
        if (savedDraft.questionTimes) Object.assign(questionTimes, savedDraft.questionTimes);
        if (typeof savedDraft.currentIndex === 'number' && savedDraft.currentIndex >= 0 && savedDraft.currentIndex < assessment.questions.length) {
          currentIndex = savedDraft.currentIndex;
        }
        if (typeof savedDraft.elapsedSeconds === 'number' && savedDraft.elapsedSeconds > 0) {
          elapsedSeconds = savedDraft.elapsedSeconds;
        }
        if (typeof savedDraft.remainingSeconds === 'number' && savedDraft.remainingSeconds > 0 && savedDraft.remainingSeconds <= totalAllocatedSeconds) {
          remainingSeconds = savedDraft.remainingSeconds;
        }
      }
    }
  } catch {
    // Ignore malformed draft
  }

  const persistDraft = () => {
    try {
      window.localStorage.setItem(
        draftKey,
        JSON.stringify({
          currentIndex,
          selectedAnswers,
          subjectiveAnswers,
          questionTimes,
          elapsedSeconds,
          remainingSeconds,
        })
      );
    } catch {
      // Ignore quota issues during draft autosave
    }
  };

  const keys = ['A', 'B', 'C', 'D'];

  const isQuestionAnswered = (item: Assessment['questions'][number]): boolean => {
    if (item.questionType === 'subjective') {
      return (subjectiveAnswers[item.id] ?? '').trim().length > 0;
    }
    return typeof selectedAnswers[item.id] === 'number';
  };

  const finalizeSubmit = (autoSubmitted: boolean) => {
    if (isSubmitting) return;
    isSubmitting = true;
    window.clearInterval(timerId);

    const res = submitTestAttempt({
      assessmentId: assessment.id,
      studentRecordId: student.id,
      selectedAnswers,
      subjectiveAnswers,
      questionTimes,
      durationSecondsUsed: Math.max(1, elapsedSeconds),
      autoSubmitted,
      submissionToken,
    });

    if (!res.ok) {
      isSubmitting = false;
      showToast(res.error, 'error');
      return;
    }

    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // Ignore cleanup errors
    }

    window.location.href = `/report.html?submissionId=${encodeURIComponent(res.submission.id)}&from=student`;
  };

  const renderQuestion = () => {
    const q = assessment.questions[currentIndex];
    const isSubj = q.questionType === 'subjective';
    const answeredCount = assessment.questions.filter(isQuestionAnswered).length;
    const chosen = selectedAnswers[q.id] ?? null;
    const subjText = subjectiveAnswers[q.id] ?? '';

    host.innerHTML = `
      <div class="bm-assess-layout">
        <section class="bm-card bm-stack" style="gap: 1.25rem;">
          <div class="bm-row-between" style="padding-bottom: 0.85rem; border-bottom: 1px solid var(--bm-border);">
            <div>
              <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
                <span class="bm-status-info">${escapeHtml(COGNITIVE_SKILL_LABELS[q.cognitiveSkill])}</span>
                <span class="bm-meta-sep">·</span>
                <span>${isSubj ? 'Subjective Written' : 'Multiple Choice'}</span>
                <span class="bm-meta-sep">·</span>
                <span>${escapeHtml(subject?.name ?? 'Subject')}</span>
                <span class="bm-meta-sep">·</span>
                <span>${escapeHtml(topic?.name ?? 'Topic')}</span>
                <span class="bm-meta-sep">·</span>
                <span class="bm-mono">${q.marks} marks</span>
              </div>
              <h1 style="font-size: 1.25rem; font-weight: 700;">Question ${currentIndex + 1} of ${assessment.questions.length}</h1>
            </div>
            <div style="text-align: right;">
              <div class="bm-subtle" style="font-size: 0.78rem;">Time Remaining</div>
              <div id="testCountdownDisplay" class="bm-mono ${remainingSeconds <= 60 ? 'bm-status-danger' : ''}" style="font-size: 1.4rem; font-weight: 700;">
                ${formatDuration(remainingSeconds)}
              </div>
            </div>
          </div>

          <p style="font-size: 1.08rem; font-weight: 600; line-height: 1.5;">${escapeHtml(q.text)}</p>

          ${
            isSubj
              ? `<div class="bm-field">
                  <label class="bm-label" for="subjectiveAnswerInput">Your Written Response (Saved automatically to Local Storage)</label>
                  <textarea class="bm-textarea" id="subjectiveAnswerInput" rows="6" placeholder="Write your reasoning, steps, and final answer clearly...">${escapeHtml(subjText)}</textarea>
                </div>`
              : `<div class="bm-stack" style="gap: 0.65rem;">
                  ${q.options
                    .map(
                      (opt, idx) => `
                    <button type="button" class="bm-option-card ${chosen === idx ? 'selected' : ''}" data-opt-select="${idx}">
                      <span class="bm-option-key">${keys[idx]}</span>
                      <span>${escapeHtml(opt)}</span>
                    </button>`
                    )
                    .join('')}
                </div>`
          }

          <div class="bm-row-between" style="padding-top: 0.85rem; border-top: 1px solid var(--bm-border);">
            <button type="button" class="bm-btn bm-btn-secondary" id="prevQBtn" ${currentIndex === 0 ? 'disabled' : ''}>
              Previous Question
            </button>
            <div class="bm-row-actions">
              ${
                currentIndex < assessment.questions.length - 1
                  ? '<button type="button" class="bm-btn bm-btn-primary" id="nextQBtn">Next Question</button>'
                  : '<button type="button" class="bm-btn bm-btn-success" id="submitTestBtn">Submit Test</button>'
              }
            </div>
          </div>
        </section>

        <aside class="bm-card bm-stack" style="gap: 1rem;">
          <div>
            <h2 style="font-size: 1rem; font-weight: 700; margin-bottom: 0.25rem;">Question Navigation</h2>
            <div class="bm-meta-line">
              <span class="bm-mono" id="answeredCountBadge">${answeredCount} of ${assessment.questions.length} answered</span>
              <span class="bm-meta-sep">·</span>
              <span class="bm-mono">${assessment.totalMarks} marks</span>
            </div>
          </div>

          <div class="bm-palette-grid">
            ${assessment.questions
              .map((item, idx) => {
                const isDone = isQuestionAnswered(item);
                const classes = ['bm-palette-btn'];
                if (isDone) classes.push('answered');
                if (idx === currentIndex) classes.push('current');
                return `<button type="button" class="${classes.join(' ')}" data-jump-q="${idx}" aria-label="Question ${idx + 1}">${idx + 1}</button>`;
              })
              .join('')}
          </div>

          <div class="bm-surface-inset" style="font-size: 0.82rem;">
            <div><strong>Question Time:</strong> <span id="qElapsedDisplay" class="bm-mono">${questionTimes[q.id] ?? 0}s</span></div>
            <div class="bm-subtle" style="margin-top: 0.2rem;">Progress auto-saves locally. Auto-submits when countdown reaches 00:00.</div>
          </div>

          <button type="button" class="bm-btn bm-btn-primary" id="sidebarSubmitBtn">Submit &amp; Calculate Score</button>
        </aside>
      </div>
    `;

    host.querySelectorAll<HTMLButtonElement>('[data-opt-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedAnswers[q.id] = Number(btn.getAttribute('data-opt-select'));
        persistDraft();
        renderQuestion();
      });
    });

    document.getElementById('subjectiveAnswerInput')?.addEventListener('input', (e) => {
      subjectiveAnswers[q.id] = (e.target as HTMLTextAreaElement).value;
      persistDraft();
      const countEl = document.getElementById('answeredCountBadge');
      if (countEl) {
        countEl.textContent = `${assessment.questions.filter(isQuestionAnswered).length} of ${assessment.questions.length} answered`;
      }
      const palBtn = host.querySelector<HTMLButtonElement>(`[data-jump-q="${currentIndex}"]`);
      if (palBtn) {
        palBtn.classList.toggle('answered', isQuestionAnswered(q));
      }
    });

    host.querySelectorAll<HTMLButtonElement>('[data-jump-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentIndex = Number(btn.getAttribute('data-jump-q'));
        persistDraft();
        renderQuestion();
      });
    });

    document.getElementById('prevQBtn')?.addEventListener('click', () => {
      if (currentIndex > 0) {
        currentIndex--;
        persistDraft();
        renderQuestion();
      }
    });

    document.getElementById('nextQBtn')?.addEventListener('click', () => {
      if (currentIndex < assessment.questions.length - 1) {
        currentIndex++;
        persistDraft();
        renderQuestion();
      }
    });

    const handleSubmitClick = async () => {
      if (isSubmitting) return;
      const done = assessment.questions.filter(isQuestionAnswered).length;
      const unanswered = assessment.questions.length - done;
      const ok = await confirmDialog({
        title: 'Submit Assessment?',
        message:
          unanswered > 0
            ? `You have answered ${done} of ${assessment.questions.length} questions (${unanswered} unanswered). Submit now for evaluation?`
            : `All ${assessment.questions.length} questions answered. Submit now to view your Report Card?`,
        confirmLabel: 'Submit Test',
      });
      if (ok) finalizeSubmit(false);
    };

    document.getElementById('submitTestBtn')?.addEventListener('click', handleSubmitClick);
    document.getElementById('sidebarSubmitBtn')?.addEventListener('click', handleSubmitClick);
  };

  renderQuestion();

  timerId = window.setInterval(() => {
    if (isSubmitting) return;
    elapsedSeconds++;
    remainingSeconds = Math.max(0, remainingSeconds - 1);
    const activeQ = assessment.questions[currentIndex];
    if (activeQ) {
      questionTimes[activeQ.id] = (questionTimes[activeQ.id] ?? 0) + 1;
    }

    const cdEl = document.getElementById('testCountdownDisplay');
    if (cdEl) {
      cdEl.textContent = formatDuration(remainingSeconds);
      if (remainingSeconds <= 60) cdEl.classList.add('bm-status-danger');
    }
    const qEl = document.getElementById('qElapsedDisplay');
    if (qEl && activeQ) {
      qEl.textContent = `${questionTimes[activeQ.id] ?? 0}s`;
    }

    if (remainingSeconds <= 0) {
      finalizeSubmit(true);
    }
  }, 1000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAssessmentRunner);
} else {
  initAssessmentRunner();
}
