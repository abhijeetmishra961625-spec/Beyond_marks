import { renderBarChart, renderRadarChart, renderTrendLineChart } from './charts.ts';
import {
  ALL_COGNITIVE_SKILLS,
  AR_VR_SCENE_LABELS,
  COGNITIVE_SKILL_LABELS,
  type ArVrActivity,
  type ArVrMode,
  type ArVrQuizQuestion,
  type ArVrScenePreset,
  type AssignmentScope,
  type CognitiveSkill,
  type LearningMaterialType,
  type QuestionType,
} from './models.ts';
import { downloadSubmissionPdf } from './pdfExport.ts';
import {
  addQuestionToAssessment,
  assignAssessmentToStudents,
  buildAssignmentTransferPackage,
  changeTeacherAccessKey,
  createArVrActivity,
  createAssessment,
  createLearningMaterial,
  createStudent,
  createSubject,
  createTopic,
  deleteArVrActivity,
  deleteAssessment,
  deleteLearningMaterial,
  deleteQuestionFromAssessment,
  deleteStudent,
  deleteSubject,
  deleteTopic,
  downloadJsonFile,
  getArVrProgressForStudent,
  getStudentSkillSummary,
  importResultPackage,
  isAssessmentAssignedToStudent,
  isTeacherKeyConfigured,
  isTeacherSessionUnlocked,
  listAssessmentsForStudent,
  listSubmissions,
  loadStore,
  resetStoreToDefaults,
  setTeacherSessionUnlocked,
  setupTeacherAccessKey,
  togglePublishArVrActivity,
  togglePublishAssessment,
  toggleStudentAssignment,
  updateArVrActivity,
  updateAssessment,
  updateLearningMaterial,
  updateQuestionInAssessment,
  updateStudent,
  updateSubject,
  updateSubmissionEvaluation,
  updateTopic,
  verifyTeacherAccessKey,
} from './storage.ts';
import { confirmDialog, escapeHtml, formatDateTime, formatDuration, icons, showToast } from './ui.ts';
import { mountNative3DViewer, type SpatialViewerController } from './webglXr.ts';

type TeacherTab =
  | 'overview'
  | 'students'
  | 'subjects'
  | 'topics'
  | 'assessments'
  | 'submissions'
  | 'arvr';

const NAV_ITEMS: { key: TeacherTab; label: string; icon: () => string }[] = [
  { key: 'overview', label: 'Overview', icon: icons.dashboard },
  { key: 'students', label: 'Manage Students', icon: icons.users },
  { key: 'subjects', label: 'Manage Subjects', icon: icons.book },
  { key: 'topics', label: 'Topics & Materials', icon: icons.layers },
  { key: 'assessments', label: 'Assessments & MCQs', icon: icons.clipboard },
  { key: 'submissions', label: 'Submissions & Reports', icon: icons.award },
  { key: 'arvr', label: 'AR & VR Studio', icon: icons.cube },
];

const MATERIAL_TYPES: LearningMaterialType[] = [
  'Reading Note',
  'Formula Sheet',
  'Worked Example',
  'Reference Guide',
];

let activeTab: TeacherTab = 'overview';
let editingStudentId: string | null = null;
let editingSubjectId: string | null = null;
let editingTopicId: string | null = null;
let editingMaterialId: string | null = null;
let editingAssessmentId: string | null = null;
let editingQuestionId: string | null = null;
let editingArVrId: string | null = null;
let arVrQuizDraft: ArVrQuizQuestion[] = [];
let previewViewer: SpatialViewerController | null = null;

function disposeModalViewer(): void {
  if (previewViewer) {
    previewViewer.dispose();
    previewViewer = null;
  }
}

function getInitialTab(): TeacherTab {
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param && NAV_ITEMS.some((n) => n.key === param)) {
    return param as TeacherTab;
  }
  return 'overview';
}

function renderNav(): void {
  const sidebar = document.getElementById('teacherSidebarNav');
  const mobile = document.getElementById('teacherMobileTabs');
  const breadcrumb = document.getElementById('teacherBreadcrumb');

  const currentItem = NAV_ITEMS.find((n) => n.key === activeTab);
  if (breadcrumb && currentItem) breadcrumb.textContent = currentItem.label;

  if (sidebar) {
    sidebar.innerHTML = NAV_ITEMS.map(
      (item) => `
      <button type="button" class="bm-sidebar-btn ${item.key === activeTab ? 'active' : ''}" data-teacher-tab="${item.key}">
        ${item.icon()}
        <span>${escapeHtml(item.label)}</span>
      </button>`
    ).join('');
  }

  if (mobile) {
    mobile.innerHTML = NAV_ITEMS.map(
      (item) => `
      <button type="button" class="bm-segmented-btn ${item.key === activeTab ? 'active' : ''}" data-teacher-tab="${item.key}">
        ${escapeHtml(item.label)}
      </button>`
    ).join('');
  }

  document.querySelectorAll<HTMLButtonElement>('[data-teacher-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.getAttribute('data-teacher-tab') as TeacherTab;
      renderTeacherWorkspace();
    });
  });
}

// ===========================================================================
// 1. OVERVIEW TAB
// ===========================================================================
function renderOverviewTab(host: HTMLElement): void {
  const store = loadStore();
  const publishedTests = store.assessments.filter((a) => a.published).length;
  const avgPct =
    store.submissions.length > 0
      ? Math.round(store.submissions.reduce((s, x) => s + x.percentage, 0) / store.submissions.length)
      : 0;

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div class="bm-row-between">
        <div>
          <h1 style="font-size: 1.65rem; font-weight: 700;">Teacher Control Overview</h1>
          <p class="bm-muted" style="font-size: 0.94rem;">Manage enrolled students, curriculum materials, 7-domain cognitive assessments, AR/VR lessons, and individual performance reports.</p>
        </div>
        <div class="bm-row-actions">
          <button type="button" class="bm-btn bm-btn-secondary" id="overviewExportAsmBtn">${icons.download()} Export Assignment</button>
          <button type="button" class="bm-btn bm-btn-secondary" id="overviewImportResultBtn">${icons.upload()} Import Result</button>
          <button type="button" class="bm-btn bm-btn-secondary" data-jump-tab="students">${icons.plus()} Add Student</button>
          <button type="button" class="bm-btn bm-btn-primary" data-jump-tab="assessments">${icons.plus()} Create Test</button>
        </div>
      </div>

      <div class="bm-grid-4">
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Enrolled Students</div>
          <div class="bm-metric-value bm-mono">${store.students.length}</div>
          <div class="bm-meta-line"><span>Unique IDs managed</span></div>
        </div>
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Curriculum &amp; Materials</div>
          <div class="bm-metric-value bm-mono">${store.subjects.length} / ${store.learningMaterials.length}</div>
          <div class="bm-meta-line"><span>Subjects &amp; Study Guides</span></div>
        </div>
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Cognitive Assessments</div>
          <div class="bm-metric-value bm-mono">${publishedTests} / ${store.assessments.length}</div>
          <div class="bm-meta-line"><span>Published / Total Tests</span></div>
        </div>
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Evaluated Submissions</div>
          <div class="bm-metric-value bm-mono">${store.submissions.length}</div>
          <div class="bm-meta-line"><span>Mean Score: ${store.submissions.length ? `${avgPct}%` : '—'}</span></div>
        </div>
      </div>

      ${
        store.students.length === 0
          ? `<div class="bm-alert bm-alert-info bm-row-between">
              <div>
                <strong>No students enrolled yet.</strong> Add your students in Manage Students so they can select their profile in the Student Portal and receive assigned cognitive tests.
              </div>
              <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-jump-tab="students">Add First Student</button>
            </div>`
          : ''
      }

      <div class="bm-grid-2">
        <div class="bm-card">
          <div class="bm-row-between" style="margin-bottom: 1rem;">
            <div>
              <h2 style="font-size: 1.1rem; font-weight: 700;">Average Score by Subject</h2>
              <p class="bm-subtle" style="font-size: 0.84rem;">Calculated across submitted student attempts</p>
            </div>
          </div>
          <div id="teacherSubjectBarChart"></div>
        </div>

        <div class="bm-card">
          <div class="bm-row-between" style="margin-bottom: 1rem;">
            <div>
              <h2 style="font-size: 1.1rem; font-weight: 700;">Recent Student Submissions</h2>
              <p class="bm-subtle" style="font-size: 0.84rem;">Latest automatically evaluated attempts</p>
            </div>
            <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-jump-tab="submissions">View All</button>
          </div>
          ${
            store.submissions.length === 0
              ? '<div class="bm-empty-state">No student submissions recorded yet. Add a student and publish an assessment to begin.</div>'
              : `<div class="bm-table-wrap">
                  <table class="bm-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Assessment</th>
                        <th class="bm-num-col">Score</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${store.submissions
                        .slice(0, 5)
                        .map(
                          (s) => `
                        <tr>
                          <td>
                            <div style="font-weight: 600;">${escapeHtml(s.studentName)}</div>
                            <div class="bm-subtle bm-mono" style="font-size: 0.78rem;">${escapeHtml(s.studentId)}</div>
                          </td>
                          <td>
                            <div>${escapeHtml(s.assessmentTitle)}</div>
                            <div class="bm-subtle" style="font-size: 0.78rem;">${escapeHtml(s.subjectName)}</div>
                          </td>
                          <td class="bm-num-col">${s.obtainedMarks}/${s.totalMarks} (${s.percentage}%)</td>
                          <td style="text-align: right;">
                            <a href="/report.html?submissionId=${encodeURIComponent(s.id)}&from=teacher" class="bm-btn bm-btn-secondary bm-btn-sm">Report</a>
                          </td>
                        </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
          }
        </div>
      </div>
    </div>
  `;

  host.querySelectorAll<HTMLButtonElement>('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.getAttribute('data-jump-tab') as TeacherTab;
      renderTeacherWorkspace();
    });
  });

  document.getElementById('overviewExportAsmBtn')?.addEventListener('click', () => {
    openExportAssignmentModal();
  });

  document.getElementById('overviewImportResultBtn')?.addEventListener('click', () => {
    triggerTeacherResultImport(() => renderTeacherWorkspace());
  });

  const barData = store.subjects.map((sub) => {
    const subs = store.submissions.filter((s) => s.subjectId === sub.id);
    const val = subs.length > 0 ? Math.round(subs.reduce((sum, x) => sum + x.percentage, 0) / subs.length) : 0;
    return { label: sub.name, value: val };
  });
  renderBarChart(document.getElementById('teacherSubjectBarChart'), barData, '%');
}

// ===========================================================================
// 2. MANAGE STUDENTS & INDIVIDUAL PERFORMANCE REPORTS TAB
// ===========================================================================
function openStudentReportModal(studentRecordId: string, onUpdated: () => void): void {
  const host = document.getElementById('teacherModalHost');
  if (!host) return;

  const renderModal = () => {
    const store = loadStore();
    const student = store.students.find((s) => s.id === studentRecordId);
    if (!student) {
      host.innerHTML = '';
      onUpdated();
      return;
    }

    const subs = listSubmissions(student.id);
    const avgPct =
      subs.length > 0 ? Math.round(subs.reduce((sum, x) => sum + x.percentage, 0) / subs.length) : 0;
    const assignedTests = listAssessmentsForStudent(student.id);
    const skillSummary = getStudentSkillSummary(student.id);
    const arVrProg = getArVrProgressForStudent(student.id);
    const completedLabs = Object.values(arVrProg).filter((p) => p.completed).length;

    host.innerHTML = `
      <div class="bm-modal-backdrop" role="dialog" aria-modal="true">
        <div class="bm-modal-dialog bm-modal-lg bm-stack" style="gap: 1.25rem;">
          <div class="bm-row-between">
            <div>
              <div class="bm-meta-line" style="margin-bottom: 0.2rem;">
                <span class="bm-mono">${escapeHtml(student.studentId)}</span>
                <span class="bm-meta-sep">·</span>
                <span>${escapeHtml(student.gradeOrCourse)}</span>
                ${student.email ? `<span class="bm-meta-sep">·</span><span>${escapeHtml(student.email)}</span>` : ''}
              </div>
              <h2 style="font-size: 1.3rem; font-weight: 700;">Individual Performance Report — ${escapeHtml(student.fullName)}</h2>
            </div>
            <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeStudentReportBtn">Close</button>
          </div>

          <div class="bm-grid-4">
            <div class="bm-card-compact">
              <div class="bm-subtle" style="font-size: 0.78rem;">Assigned Tests</div>
              <div class="bm-metric-value bm-mono">${assignedTests.length}</div>
            </div>
            <div class="bm-card-compact">
              <div class="bm-subtle" style="font-size: 0.78rem;">Completed Attempts</div>
              <div class="bm-metric-value bm-mono">${subs.length}</div>
            </div>
            <div class="bm-card-compact">
              <div class="bm-subtle" style="font-size: 0.78rem;">Overall Average</div>
              <div class="bm-metric-value bm-mono">${subs.length ? `${avgPct}%` : '—'}</div>
            </div>
            <div class="bm-card-compact">
              <div class="bm-subtle" style="font-size: 0.78rem;">AR/VR Completed</div>
              <div class="bm-metric-value bm-mono">${completedLabs}</div>
            </div>
          </div>

          <div class="bm-grid-2">
            <div class="bm-card-compact bm-stack" style="gap: 0.65rem;">
              <h3 style="font-size: 1rem; font-weight: 700;">7-Domain Cognitive Skill Profile</h3>
              <div id="modalStudentSkillRadar"></div>
            </div>
            <div class="bm-card-compact bm-stack" style="gap: 0.65rem;">
              <h3 style="font-size: 1rem; font-weight: 700;">Score Progression Trend</h3>
              <div id="modalStudentTrendChart"></div>
            </div>
          </div>

          <div class="bm-card-compact bm-stack" style="gap: 0.75rem;">
            <h3 style="font-size: 1rem; font-weight: 700;">Skill-Wise Cognitive Scores</h3>
            <div class="bm-grid-2" style="gap: 0.65rem;">
              ${skillSummary
                .map(
                  (sk) => `
                <div class="bm-surface-inset" style="padding: 0.7rem 0.9rem;">
                  <div class="bm-row-between" style="margin-bottom: 0.3rem;">
                    <span style="font-weight: 600; font-size: 0.88rem;">${escapeHtml(sk.label)}</span>
                    <span class="bm-mono" style="font-size: 0.84rem; font-weight: 700;">
                      ${sk.maxMarks > 0 ? `${sk.percentage}% (${sk.earnedMarks}/${sk.maxMarks})` : 'Not Tested'}
                    </span>
                  </div>
                  <div style="height: 6px; background: var(--bm-border); border-radius: 99px; overflow: hidden;">
                    <div style="height: 100%; width: ${sk.maxMarks > 0 ? sk.percentage : 0}%; background: var(--bm-accent);"></div>
                  </div>
                </div>`
                )
                .join('')}
            </div>
          </div>

          <div class="bm-card-compact bm-stack" style="gap: 0.65rem;">
            <h3 style="font-size: 1rem; font-weight: 700;">Assign Cognitive Assessments to ${escapeHtml(student.fullName)}</h3>
            <div class="bm-stack" style="gap: 0.45rem;">
              ${store.assessments
                .map((asm) => {
                  const isAssigned = isAssessmentAssignedToStudent(asm, student.id);
                  return `
                  <label class="bm-row-between bm-surface-inset" style="padding: 0.55rem 0.85rem; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 0.55rem;">
                      <input type="checkbox" data-toggle-stu-asm="${escapeHtml(asm.id)}" ${isAssigned ? 'checked' : ''} />
                      <span>
                        <strong>${escapeHtml(asm.title)}</strong>
                        <span class="bm-subtle" style="font-size: 0.8rem;"> · ${escapeHtml(COGNITIVE_SKILL_LABELS[asm.cognitiveSkill])} · ${asm.published ? 'Published' : 'Draft'}</span>
                      </span>
                    </span>
                    <span class="bm-mono bm-subtle" style="font-size: 0.78rem;">${asm.assignmentScope === 'all' ? 'All Students' : 'Selected'}</span>
                  </label>`;
                })
                .join('')}
            </div>
          </div>

          <div class="bm-card-compact bm-stack" style="gap: 0.65rem;">
            <h3 style="font-size: 1rem; font-weight: 700;">Assessment Submissions &amp; Report Cards (${subs.length})</h3>
            ${
              subs.length === 0
                ? '<div class="bm-empty-state">No assessments submitted by this student yet.</div>'
                : `<div class="bm-table-wrap">
                    <table class="bm-table">
                      <thead>
                        <tr>
                          <th>Assessment</th>
                          <th>Date</th>
                          <th class="bm-num-col">Marks</th>
                          <th class="bm-num-col">%</th>
                          <th style="text-align: right;">Report Card</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${subs
                          .map(
                            (s) => `
                          <tr>
                            <td>${escapeHtml(s.assessmentTitle)}</td>
                            <td class="bm-subtle" style="font-size: 0.82rem;">${escapeHtml(formatDateTime(s.submittedAt))}</td>
                            <td class="bm-num-col">${s.obtainedMarks}/${s.totalMarks}</td>
                            <td class="bm-num-col" style="font-weight: 700;">${s.percentage}%</td>
                            <td style="text-align: right;">
                              <div class="bm-row-actions" style="justify-content: flex-end;">
                                <a href="/report.html?submissionId=${encodeURIComponent(s.id)}&from=teacher" class="bm-btn bm-btn-secondary bm-btn-sm">View</a>
                                <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-modal-pdf="${escapeHtml(s.id)}">${icons.download()} PDF</button>
                              </div>
                            </td>
                          </tr>`
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>`
            }
          </div>
        </div>
      </div>
    `;

    renderRadarChart(
      document.getElementById('modalStudentSkillRadar'),
      skillSummary.map((sk) => ({ label: sk.label, value: sk.percentage }))
    );

    const chrono = [...subs].reverse();
    renderTrendLineChart(
      document.getElementById('modalStudentTrendChart'),
      chrono.map((s, idx) => ({ label: `#${idx + 1} ${s.assessmentTitle}`, value: s.percentage }))
    );

    document.getElementById('closeStudentReportBtn')?.addEventListener('click', () => {
      host.innerHTML = '';
      onUpdated();
    });

    host.querySelectorAll<HTMLInputElement>('[data-toggle-stu-asm]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const asmId = cb.getAttribute('data-toggle-stu-asm')!;
        toggleStudentAssignment(asmId, student.id, cb.checked);
        showToast(cb.checked ? 'Assessment assigned to student.' : 'Assessment unassigned for student.', 'success');
        renderModal();
      });
    });

    host.querySelectorAll<HTMLButtonElement>('[data-modal-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subm = loadStore().submissions.find((x) => x.id === btn.getAttribute('data-modal-pdf'));
        if (subm) {
          downloadSubmissionPdf(subm);
          showToast('Downloading PDF Report Card...', 'success');
        }
      });
    });
  };

  renderModal();
}

function renderStudentsTab(host: HTMLElement): void {
  const store = loadStore();
  const editing = editingStudentId
    ? store.students.find((s) => s.id === editingStudentId) ?? null
    : null;

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div>
        <h1 style="font-size: 1.65rem; font-weight: 700;">Manage Student Profiles</h1>
        <p class="bm-muted" style="font-size: 0.94rem;">Add, edit, and delete student profiles. Assign any unique Student ID to each student so they appear in the Student Portal profile selector without requiring a password.</p>
      </div>

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.35fr); align-items: start;">
        <form class="bm-card bm-stack" id="studentMgmtForm">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">${editing ? 'Edit Student Profile' : 'Add New Student'}</h2>
            ${editing ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditStudentBtn">Cancel</button>' : ''}
          </div>
          <div class="bm-field">
            <label class="bm-label" for="stuIdInput">Unique Student ID (Teacher Assigned)</label>
            <input class="bm-input bm-mono" id="stuIdInput" required placeholder="Enter unique Student ID" value="${editing ? escapeHtml(editing.studentId) : ''}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="stuFullNameInput">Full Name</label>
            <input class="bm-input" id="stuFullNameInput" required placeholder="e.g., Maya Patel" value="${escapeHtml(editing?.fullName ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="stuCourseInput">Class / Course</label>
            <input class="bm-input" id="stuCourseInput" required placeholder="e.g., Grade 11 · STEM Cognitive Track" value="${escapeHtml(editing?.gradeOrCourse ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="stuEmailInput">Email Address (optional)</label>
            <input class="bm-input" type="email" id="stuEmailInput" placeholder="e.g., maya.patel@school.edu" value="${escapeHtml(editing?.email ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="stuInstInput">Institution / Batch</label>
            <input class="bm-input" id="stuInstInput" placeholder="Beyond Marks Academy" value="${escapeHtml(editing?.institution ?? 'Beyond Marks Academy')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="stuBioInput">Learning Notes / Focus</label>
            <input class="bm-input" id="stuBioInput" placeholder="e.g., Analytical reasoning & quantitative olympiad prep" value="${escapeHtml(editing?.bio ?? '')}" />
          </div>
          <button type="submit" class="bm-btn bm-btn-primary">${editing ? 'Save Student Changes' : 'Add Student'}</button>
        </form>

        <div class="bm-card bm-stack">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">Enrolled Students (${store.students.length})</h2>
            <input class="bm-input" id="studentSearchInput" placeholder="Search name, ID, or course..." style="max-width: 240px;" />
          </div>
          <div id="studentsTableContainer"></div>
        </div>
      </div>
    </div>
  `;

  const renderTable = (query = '') => {
    const q = query.trim().toLowerCase();
    const s = loadStore();
    const list = s.students.filter(
      (stu) =>
        !q ||
        stu.fullName.toLowerCase().includes(q) ||
        stu.studentId.toLowerCase().includes(q) ||
        stu.gradeOrCourse.toLowerCase().includes(q)
    );

    const wrap = document.getElementById('studentsTableContainer');
    if (!wrap) return;
    if (list.length === 0) {
      wrap.innerHTML =
        '<div class="bm-empty-state">No students added yet. Use the form on the left to enroll a student with a unique Student ID.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="bm-table-wrap">
        <table class="bm-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Unique ID</th>
              <th>Course</th>
              <th class="bm-num-col">Assigned / Done</th>
              <th class="bm-num-col">Avg %</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((stu) => {
                const assigned = listAssessmentsForStudent(stu.id).length;
                const subs = listSubmissions(stu.id);
                const avg =
                  subs.length > 0
                    ? Math.round(subs.reduce((acc, x) => acc + x.percentage, 0) / subs.length)
                    : null;
                return `
                <tr>
                  <td>
                    <div style="font-weight: 600;">${escapeHtml(stu.fullName)}</div>
                    <div class="bm-subtle" style="font-size: 0.78rem;">${escapeHtml(stu.email || stu.institution)}</div>
                  </td>
                  <td class="bm-mono" style="font-weight: 600;">${escapeHtml(stu.studentId)}</td>
                  <td style="font-size: 0.85rem;">${escapeHtml(stu.gradeOrCourse)}</td>
                  <td class="bm-num-col">${assigned} / ${subs.length}</td>
                  <td class="bm-num-col" style="font-weight: 700;">${avg !== null ? `${avg}%` : '—'}</td>
                  <td style="text-align: right;">
                    <div class="bm-row-actions" style="justify-content: flex-end;">
                      <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-stu-report="${escapeHtml(stu.id)}">Report</button>
                      <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-stu="${escapeHtml(stu.id)}">${icons.edit()}</button>
                      <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-stu="${escapeHtml(stu.id)}">${icons.trash()}</button>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-stu-report]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openStudentReportModal(btn.getAttribute('data-stu-report')!, () => renderStudentsTab(host));
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-edit-stu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingStudentId = btn.getAttribute('data-edit-stu');
        renderStudentsTab(host);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-del-stu]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-stu')!;
        const target = loadStore().students.find((x) => x.id === id);
        const ok = await confirmDialog({
          title: 'Delete Student Profile?',
          message: `Remove "${target?.fullName ?? 'this student'}" (${target?.studentId ?? ''}) from the enrolled roster?`,
          confirmLabel: 'Delete Student',
          danger: true,
        });
        if (!ok) return;
        const res = deleteStudent(id);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        if (editingStudentId === id) editingStudentId = null;
        showToast('Student profile deleted.', 'success');
        renderStudentsTab(host);
      });
    });
  };

  renderTable();

  document.getElementById('studentSearchInput')?.addEventListener('input', (e) => {
    renderTable((e.target as HTMLInputElement).value);
  });

  document.getElementById('cancelEditStudentBtn')?.addEventListener('click', () => {
    editingStudentId = null;
    renderStudentsTab(host);
  });

  document.getElementById('studentMgmtForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const studentId = (document.getElementById('stuIdInput') as HTMLInputElement).value;
    const fullName = (document.getElementById('stuFullNameInput') as HTMLInputElement).value;
    const gradeOrCourse = (document.getElementById('stuCourseInput') as HTMLInputElement).value;
    const email = (document.getElementById('stuEmailInput') as HTMLInputElement).value;
    const institution = (document.getElementById('stuInstInput') as HTMLInputElement).value;
    const bio = (document.getElementById('stuBioInput') as HTMLInputElement).value;

    const res = editingStudentId
      ? updateStudent(editingStudentId, { studentId, fullName, gradeOrCourse, email, institution, bio })
      : createStudent({ studentId, fullName, gradeOrCourse, email, institution, bio });

    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }

    showToast(
      editingStudentId
        ? 'Student profile updated.'
        : `Student enrolled! Student ID: ${res.student.studentId}`,
      'success'
    );
    editingStudentId = null;
    renderStudentsTab(host);
  });
}

// ===========================================================================
// 3. MANAGE SUBJECTS TAB
// ===========================================================================
function renderSubjectsTab(host: HTMLElement): void {
  const store = loadStore();
  const editing = editingSubjectId ? store.subjects.find((s) => s.id === editingSubjectId) ?? null : null;

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div>
        <h1 style="font-size: 1.65rem; font-weight: 700;">Manage Subjects</h1>
        <p class="bm-muted" style="font-size: 0.94rem;">Subjects created here appear immediately in the Student Portal and organize topics, learning materials, tests, and AR/VR lessons.</p>
      </div>

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.3fr); align-items: start;">
        <form class="bm-card bm-stack" id="subjectForm">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">${editing ? 'Edit Subject' : 'Add New Subject'}</h2>
            ${editing ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditSubjectBtn">Cancel</button>' : ''}
          </div>
          <div class="bm-field">
            <label class="bm-label" for="subNameInput">Subject Name</label>
            <input class="bm-input" id="subNameInput" required placeholder="e.g., Cognitive Logic & Discrete Math" value="${escapeHtml(editing?.name ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="subCodeInput">Subject Code</label>
            <input class="bm-input bm-mono" id="subCodeInput" required placeholder="e.g., COG-301" value="${escapeHtml(editing?.code ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="subDescInput">Description</label>
            <textarea class="bm-textarea" id="subDescInput" placeholder="Brief summary of competencies covered...">${escapeHtml(editing?.description ?? '')}</textarea>
          </div>
          <button type="submit" class="bm-btn bm-btn-primary">${editing ? 'Update Subject' : 'Save Subject'}</button>
        </form>

        <div class="bm-card bm-stack">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">All Subjects (${store.subjects.length})</h2>
            <input class="bm-input" id="subjectSearchInput" placeholder="Search subjects..." style="max-width: 220px;" />
          </div>
          <div id="subjectsTableContainer"></div>
        </div>
      </div>
    </div>
  `;

  const renderTable = (query = '') => {
    const q = query.trim().toLowerCase();
    const list = loadStore().subjects.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
    );
    const wrap = document.getElementById('subjectsTableContainer');
    if (!wrap) return;
    if (list.length === 0) {
      wrap.innerHTML = '<div class="bm-empty-state">No subjects match your search. Add a subject using the form on the left.</div>';
      return;
    }

    const currentStore = loadStore();
    wrap.innerHTML = `
      <div class="bm-table-wrap">
        <table class="bm-table">
          <thead>
            <tr>
              <th>Subject</th>
              <th>Code</th>
              <th class="bm-num-col">Topics</th>
              <th class="bm-num-col">Tests</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((s) => {
                const topicCnt = currentStore.topics.filter((t) => t.subjectId === s.id).length;
                const testCnt = currentStore.assessments.filter((a) => a.subjectId === s.id).length;
                return `
                <tr>
                  <td>
                    <div style="font-weight: 600;">${escapeHtml(s.name)}</div>
                    <div class="bm-subtle" style="font-size: 0.8rem;">${escapeHtml(s.description)}</div>
                  </td>
                  <td class="bm-mono">${escapeHtml(s.code)}</td>
                  <td class="bm-num-col">${topicCnt}</td>
                  <td class="bm-num-col">${testCnt}</td>
                  <td style="text-align: right;">
                    <div class="bm-row-actions" style="justify-content: flex-end;">
                      <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-sub="${escapeHtml(s.id)}">${icons.edit()} Edit</button>
                      <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-sub="${escapeHtml(s.id)}">${icons.trash()} Delete</button>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-edit-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingSubjectId = btn.getAttribute('data-edit-sub');
        renderSubjectsTab(host);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-del-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-sub')!;
        const target = loadStore().subjects.find((x) => x.id === id);
        const ok = await confirmDialog({
          title: 'Delete Subject?',
          message: `Deleting "${target?.name ?? 'this subject'}" will also remove its associated topics, materials, tests, and AR/VR lessons. Existing student report cards remain preserved.`,
          confirmLabel: 'Delete Subject',
          danger: true,
        });
        if (!ok) return;
        const res = deleteSubject(id);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        if (editingSubjectId === id) editingSubjectId = null;
        showToast('Subject deleted.', 'success');
        renderSubjectsTab(host);
      });
    });
  };

  renderTable();

  document.getElementById('subjectSearchInput')?.addEventListener('input', (e) => {
    renderTable((e.target as HTMLInputElement).value);
  });

  document.getElementById('cancelEditSubjectBtn')?.addEventListener('click', () => {
    editingSubjectId = null;
    renderSubjectsTab(host);
  });

  document.getElementById('subjectForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = (document.getElementById('subNameInput') as HTMLInputElement).value;
    const code = (document.getElementById('subCodeInput') as HTMLInputElement).value;
    const description = (document.getElementById('subDescInput') as HTMLTextAreaElement).value;

    const res = editingSubjectId
      ? updateSubject(editingSubjectId, { name, code, description })
      : createSubject({ name, code, description });

    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    showToast(editingSubjectId ? 'Subject updated.' : 'Subject added and synced.', 'success');
    editingSubjectId = null;
    renderSubjectsTab(host);
  });
}

// ===========================================================================
// 4. TOPICS, SUBTOPICS & LEARNING MATERIALS TAB
// ===========================================================================
function renderTopicsTab(host: HTMLElement): void {
  const store = loadStore();
  const editing = editingTopicId ? store.topics.find((t) => t.id === editingTopicId) ?? null : null;
  const editingMat = editingMaterialId
    ? store.learningMaterials.find((m) => m.id === editingMaterialId) ?? null
    : null;

  const initialMatSubId = editingMat?.subjectId ?? store.subjects[0]?.id ?? '';

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.75rem;">
      <div>
        <h1 style="font-size: 1.65rem; font-weight: 700;">Topics, Subtopics &amp; Learning Materials</h1>
        <p class="bm-muted" style="font-size: 0.94rem;">Organize curriculum chapters, subtopics, and study materials that students can read before attempting cognitive assessments.</p>
      </div>

      ${
        store.subjects.length === 0
          ? '<div class="bm-alert bm-alert-warn">Please create at least one Subject before adding Topics or Learning Materials.</div>'
          : ''
      }

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.3fr); align-items: start;">
        <form class="bm-card bm-stack" id="topicForm">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">${editing ? 'Edit Topic' : 'Add Topic & Subtopics'}</h2>
            ${editing ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditTopicBtn">Cancel</button>' : ''}
          </div>
          <div class="bm-field">
            <label class="bm-label" for="topSubjectSelect">Parent Subject</label>
            <select class="bm-select" id="topSubjectSelect" required>
              ${store.subjects
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s.id)}" ${editing?.subjectId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.code)})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="topNameInput">Topic Name</label>
            <input class="bm-input" id="topNameInput" required placeholder="e.g., Linear Algebra & Eigenvalues" value="${escapeHtml(editing?.name ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="topSubtopicsInput">Subtopics (comma-separated)</label>
            <input class="bm-input" id="topSubtopicsInput" placeholder="e.g., Matrix Rank, Determinants, Basis Vectors" value="${escapeHtml(editing ? editing.subtopics.join(', ') : '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="topDescInput">Description</label>
            <textarea class="bm-textarea" id="topDescInput" placeholder="Key concepts covered in this topic...">${escapeHtml(editing?.description ?? '')}</textarea>
          </div>
          <button type="submit" class="bm-btn bm-btn-primary" ${store.subjects.length === 0 ? 'disabled' : ''}>${editing ? 'Update Topic' : 'Create Topic'}</button>
        </form>

        <div class="bm-card bm-stack">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">Curriculum Topics (${store.topics.length})</h2>
            <select class="bm-select" id="topicFilterSubject" style="max-width: 220px;">
              <option value="all">All Subjects</option>
              ${store.subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('')}
            </select>
          </div>
          <div id="topicsTableContainer"></div>
        </div>
      </div>

      <hr class="bm-divider" />

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.3fr); align-items: start;">
        <form class="bm-card bm-stack" id="learningMaterialForm">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">${editingMat ? 'Edit Learning Material' : 'Add Learning Material'}</h2>
            ${editingMat ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditMatBtn">Cancel</button>' : ''}
          </div>
          <div class="bm-grid-2" style="gap: 0.75rem;">
            <div class="bm-field">
              <label class="bm-label" for="matSubjectSelect">Subject</label>
              <select class="bm-select" id="matSubjectSelect" required>
                ${store.subjects
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s.id)}" ${initialMatSubId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="matTopicSelect">Topic</label>
              <select class="bm-select" id="matTopicSelect" required></select>
            </div>
          </div>
          <div class="bm-grid-2" style="gap: 0.75rem;">
            <div class="bm-field">
              <label class="bm-label" for="matSubtopicInput">Subtopic (optional)</label>
              <input class="bm-input" id="matSubtopicInput" placeholder="e.g., Quadratic Differences" value="${escapeHtml(editingMat?.subtopic ?? '')}" />
            </div>
            <div class="bm-field">
              <label class="bm-label" for="matTypeSelect">Material Format</label>
              <select class="bm-select" id="matTypeSelect">
                ${MATERIAL_TYPES.map(
                  (mt) =>
                    `<option value="${mt}" ${(editingMat?.materialType ?? 'Reading Note') === mt ? 'selected' : ''}>${mt}</option>`
                ).join('')}
              </select>
            </div>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="matTitleInput">Material Title</label>
            <input class="bm-input" id="matTitleInput" required placeholder="e.g., Deductive Syllogism Study Guide" value="${escapeHtml(editingMat?.title ?? '')}" />
          </div>
          <div class="bm-field">
            <label class="bm-label" for="matContentInput">Learning Content / Study Notes</label>
            <textarea class="bm-textarea" id="matContentInput" style="min-height: 110px;" required placeholder="Write clear explanations, formulas, or worked examples for students...">${escapeHtml(editingMat?.content ?? '')}</textarea>
          </div>
          <button type="submit" class="bm-btn bm-btn-primary" ${store.topics.length === 0 ? 'disabled' : ''}>
            ${editingMat ? 'Save Material Changes' : 'Publish Learning Material'}
          </button>
        </form>

        <div class="bm-card bm-stack">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">Published Learning Materials (${store.learningMaterials.length})</h2>
            <select class="bm-select" id="matFilterSubject" style="max-width: 220px;">
              <option value="all">All Subjects</option>
              ${store.subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('')}
            </select>
          </div>
          <div id="materialsListContainer"></div>
        </div>
      </div>
    </div>
  `;

  // Topic list rendering
  const renderList = (subjectFilter = 'all') => {
    const s = loadStore();
    const list = subjectFilter === 'all' ? s.topics : s.topics.filter((t) => t.subjectId === subjectFilter);
    const wrap = document.getElementById('topicsTableContainer');
    if (!wrap) return;

    if (list.length === 0) {
      wrap.innerHTML = '<div class="bm-empty-state">No topics found for this filter. Add one using the form.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="bm-stack" style="gap: 0.85rem;">
        ${list
          .map((t) => {
            const parent = s.subjects.find((sub) => sub.id === t.subjectId);
            return `
            <div class="bm-card-compact">
              <div class="bm-row-between" style="align-items: flex-start;">
                <div>
                  <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
                    <span>${escapeHtml(parent?.name ?? 'Subject')}</span>
                    <span class="bm-meta-sep">·</span>
                    <span class="bm-mono">${t.subtopics.length} subtopics</span>
                  </div>
                  <h3 style="font-size: 1.05rem; font-weight: 700; margin-bottom: 0.25rem;">${escapeHtml(t.name)}</h3>
                  <p class="bm-muted" style="font-size: 0.86rem; margin-bottom: 0.45rem;">${escapeHtml(t.description)}</p>
                  ${
                    t.subtopics.length > 0
                      ? `<div class="bm-subtle" style="font-size: 0.82rem;"><strong>Subtopics:</strong> ${escapeHtml(t.subtopics.join(' · '))}</div>`
                      : ''
                  }
                </div>
                <div class="bm-row-actions">
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-top="${escapeHtml(t.id)}">${icons.edit()} Edit</button>
                  <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-top="${escapeHtml(t.id)}">${icons.trash()}</button>
                </div>
              </div>
            </div>`;
          })
          .join('')}
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-edit-top]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingTopicId = btn.getAttribute('data-edit-top');
        renderTopicsTab(host);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-del-top]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-top')!;
        const ok = await confirmDialog({
          title: 'Delete Topic?',
          message: 'This removes the topic and any learning materials, assessments, or AR/VR lessons tied directly to it.',
          confirmLabel: 'Delete Topic',
          danger: true,
        });
        if (!ok) return;
        const res = deleteTopic(id);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        if (editingTopicId === id) editingTopicId = null;
        showToast('Topic deleted.', 'success');
        renderTopicsTab(host);
      });
    });
  };

  renderList();

  document.getElementById('topicFilterSubject')?.addEventListener('change', (e) => {
    renderList((e.target as HTMLSelectElement).value);
  });

  document.getElementById('cancelEditTopicBtn')?.addEventListener('click', () => {
    editingTopicId = null;
    renderTopicsTab(host);
  });

  document.getElementById('topicForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const subjectId = (document.getElementById('topSubjectSelect') as HTMLSelectElement).value;
    const name = (document.getElementById('topNameInput') as HTMLInputElement).value;
    const subtopicsText = (document.getElementById('topSubtopicsInput') as HTMLInputElement).value;
    const description = (document.getElementById('topDescInput') as HTMLTextAreaElement).value;

    const res = editingTopicId
      ? updateTopic(editingTopicId, { subjectId, name, subtopicsText, description })
      : createTopic({ subjectId, name, subtopicsText, description });

    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    showToast(editingTopicId ? 'Topic updated.' : 'Topic created.', 'success');
    editingTopicId = null;
    renderTopicsTab(host);
  });

  // Learning Material Topic cascade & list
  const matSubSelect = document.getElementById('matSubjectSelect') as HTMLSelectElement | null;
  const matTopSelect = document.getElementById('matTopicSelect') as HTMLSelectElement | null;
  const syncMatTopics = (subId: string, selectedTopId?: string) => {
    if (!matTopSelect) return;
    const topics = loadStore().topics.filter((t) => t.subjectId === subId);
    matTopSelect.innerHTML =
      topics.length === 0
        ? '<option value="">No topics under this subject</option>'
        : topics
            .map(
              (t) =>
                `<option value="${escapeHtml(t.id)}" ${selectedTopId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
            )
            .join('');
  };

  if (matSubSelect) {
    syncMatTopics(matSubSelect.value, editingMat?.topicId);
    matSubSelect.addEventListener('change', () => syncMatTopics(matSubSelect.value));
  }

  const renderMaterialsList = (subFilter = 'all') => {
    const s = loadStore();
    const mats =
      subFilter === 'all'
        ? s.learningMaterials
        : s.learningMaterials.filter((m) => m.subjectId === subFilter);
    const wrap = document.getElementById('materialsListContainer');
    if (!wrap) return;

    if (mats.length === 0) {
      wrap.innerHTML = '<div class="bm-empty-state">No learning materials published yet for this filter.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="bm-stack" style="gap: 0.85rem;">
        ${mats
          .map((m) => {
            const sub = s.subjects.find((x) => x.id === m.subjectId);
            const top = s.topics.find((x) => x.id === m.topicId);
            return `
            <div class="bm-card-compact">
              <div class="bm-row-between" style="align-items: flex-start; margin-bottom: 0.35rem;">
                <div>
                  <div class="bm-meta-line" style="margin-bottom: 0.2rem;">
                    <span class="bm-status-info">${escapeHtml(m.materialType)}</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${escapeHtml(sub?.name ?? 'Subject')}</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${escapeHtml(top?.name ?? 'Topic')}</span>
                    ${m.subtopic ? `<span class="bm-meta-sep">·</span><span>${escapeHtml(m.subtopic)}</span>` : ''}
                  </div>
                  <h3 style="font-size: 1.03rem; font-weight: 700;">${escapeHtml(m.title)}</h3>
                </div>
                <div class="bm-row-actions">
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-mat="${escapeHtml(m.id)}">${icons.edit()} Edit</button>
                  <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-mat="${escapeHtml(m.id)}">${icons.trash()}</button>
                </div>
              </div>
              <p class="bm-muted" style="font-size: 0.86rem; line-height: 1.55;">${escapeHtml(m.content)}</p>
            </div>`;
          })
          .join('')}
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-edit-mat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingMaterialId = btn.getAttribute('data-edit-mat');
        renderTopicsTab(host);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-del-mat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-mat')!;
        const ok = await confirmDialog({
          title: 'Delete Learning Material?',
          message: 'Students will no longer see this study note in the Student Portal.',
          confirmLabel: 'Delete Material',
          danger: true,
        });
        if (!ok) return;
        const res = deleteLearningMaterial(id);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        if (editingMaterialId === id) editingMaterialId = null;
        showToast('Learning material deleted.', 'success');
        renderTopicsTab(host);
      });
    });
  };

  renderMaterialsList();

  document.getElementById('matFilterSubject')?.addEventListener('change', (e) => {
    renderMaterialsList((e.target as HTMLSelectElement).value);
  });

  document.getElementById('cancelEditMatBtn')?.addEventListener('click', () => {
    editingMaterialId = null;
    renderTopicsTab(host);
  });

  document.getElementById('learningMaterialForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const subjectId = (document.getElementById('matSubjectSelect') as HTMLSelectElement).value;
    const topicId = (document.getElementById('matTopicSelect') as HTMLSelectElement).value;
    const subtopic = (document.getElementById('matSubtopicInput') as HTMLInputElement).value;
    const materialType = (document.getElementById('matTypeSelect') as HTMLSelectElement)
      .value as LearningMaterialType;
    const title = (document.getElementById('matTitleInput') as HTMLInputElement).value;
    const content = (document.getElementById('matContentInput') as HTMLTextAreaElement).value;

    const res = editingMaterialId
      ? updateLearningMaterial(editingMaterialId, {
          subjectId,
          topicId,
          subtopic,
          materialType,
          title,
          content,
        })
      : createLearningMaterial({
          subjectId,
          topicId,
          subtopic,
          materialType,
          title,
          content,
        });

    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    showToast(
      editingMaterialId ? 'Learning material updated.' : 'Learning material published.',
      'success'
    );
    editingMaterialId = null;
    renderTopicsTab(host);
  });
}

// ===========================================================================
// 5. ASSESSMENTS, 7 COGNITIVE DOMAINS, STUDENT ASSIGNMENT & MCQ BUILDER TAB
// ===========================================================================
function openAssignmentModal(assessmentId: string, onDone: () => void): void {
  const host = document.getElementById('teacherModalHost');
  if (!host) return;
  const store = loadStore();
  const asm = store.assessments.find((a) => a.id === assessmentId);
  if (!asm) return;

  host.innerHTML = `
    <div class="bm-modal-backdrop" role="dialog" aria-modal="true">
      <div class="bm-modal-dialog bm-stack" style="gap: 1.15rem;">
        <div class="bm-row-between">
          <div>
            <h2 style="font-size: 1.2rem; font-weight: 700;">Assign Assessment — ${escapeHtml(asm.title)}</h2>
            <p class="bm-subtle" style="font-size: 0.84rem;">Choose whether all students or selected individual students can attempt this cognitive test.</p>
          </div>
          <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeAssignModalBtn">Close</button>
        </div>

        <form id="assignStudentsForm" class="bm-stack" style="gap: 0.9rem;">
          <div class="bm-stack" style="gap: 0.45rem;">
            <label class="bm-surface-inset" style="display: flex; align-items: center; gap: 0.55rem; padding: 0.65rem 0.9rem; cursor: pointer;">
              <input type="radio" name="modalAssignScope" value="all" ${asm.assignmentScope === 'all' ? 'checked' : ''} />
              <span><strong>All Enrolled Students</strong> — automatically available to every student profile</span>
            </label>
            <label class="bm-surface-inset" style="display: flex; align-items: center; gap: 0.55rem; padding: 0.65rem 0.9rem; cursor: pointer;">
              <input type="radio" name="modalAssignScope" value="selected" ${asm.assignmentScope === 'selected' ? 'checked' : ''} />
              <span><strong>Specific Individual Students</strong> — restrict access to checked students only</span>
            </label>
          </div>

          <div id="modalStudentCheckList" class="${asm.assignmentScope === 'selected' ? '' : 'hidden'} bm-stack" style="gap: 0.4rem; max-height: 240px; overflow-y: auto;">
            ${
              store.students.length === 0
                ? '<div class="bm-alert bm-alert-warn">No students enrolled yet. Add students in the Manage Students tab first.</div>'
                : store.students
                    .map(
                      (stu) => `
                  <label class="bm-card-compact" style="display: flex; align-items: center; justify-content: space-between; padding: 0.55rem 0.85rem; cursor: pointer;">
                    <span style="display: flex; align-items: center; gap: 0.55rem;">
                      <input type="checkbox" name="modalAssignedStu" value="${escapeHtml(stu.id)}" ${asm.assignedStudentIds.includes(stu.id) ? 'checked' : ''} />
                      <span><strong>${escapeHtml(stu.fullName)}</strong> · <span class="bm-subtle">${escapeHtml(stu.gradeOrCourse)}</span></span>
                    </span>
                    <span class="bm-mono bm-subtle" style="font-size: 0.78rem;">${escapeHtml(stu.studentId)}</span>
                  </label>`
                    )
                    .join('')
            }
          </div>

          <div class="bm-row-actions" style="justify-content: flex-end;">
            <button type="submit" class="bm-btn bm-btn-primary">Save Assignment</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const checkHost = document.getElementById('modalStudentCheckList');
  host.querySelectorAll<HTMLInputElement>('input[name="modalAssignScope"]').forEach((rad) => {
    rad.addEventListener('change', () => {
      if (checkHost) {
        checkHost.classList.toggle('hidden', rad.value !== 'selected');
      }
    });
  });

  document.getElementById('closeAssignModalBtn')?.addEventListener('click', () => {
    host.innerHTML = '';
  });

  document.getElementById('assignStudentsForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const scope = (
      host.querySelector<HTMLInputElement>('input[name="modalAssignScope"]:checked')?.value ?? 'all'
    ) as AssignmentScope;
    const selectedIds = Array.from(
      host.querySelectorAll<HTMLInputElement>('input[name="modalAssignedStu"]:checked')
    ).map((cb) => cb.value);

    const res = assignAssessmentToStudents(assessmentId, scope, selectedIds);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    showToast(
      scope === 'all'
        ? 'Assessment assigned to all enrolled students.'
        : `Assessment assigned to ${selectedIds.length} student(s).`,
      'success'
    );
    host.innerHTML = '';
    onDone();
  });
}

function openQuestionManagerModal(assessmentId: string, onDone: () => void): void {
  const host = document.getElementById('teacherModalHost');
  if (!host) return;

  const renderModal = () => {
    const asm = loadStore().assessments.find((a) => a.id === assessmentId);
    if (!asm) {
      host.innerHTML = '';
      onDone();
      return;
    }

    const editingQ = editingQuestionId ? asm.questions.find((q) => q.id === editingQuestionId) ?? null : null;
    const qSum = asm.questions.reduce((s, q) => s + q.marks, 0);
    const keys = ['A', 'B', 'C', 'D'];
    const defaultSkill = editingQ?.cognitiveSkill ?? asm.cognitiveSkill;
    const defaultQType: QuestionType = editingQ?.questionType === 'subjective' ? 'subjective' : 'mcq';

    host.innerHTML = `
      <div class="bm-modal-backdrop" id="qModalBackdrop" role="dialog" aria-modal="true">
        <div class="bm-modal-dialog bm-modal-lg bm-stack" style="gap: 1.25rem;">
          <div class="bm-row-between">
            <div>
              <h2 style="font-size: 1.25rem; font-weight: 700;">Manage Questions — ${escapeHtml(asm.title)}</h2>
              <div class="bm-meta-line">
                <span>${asm.questions.length} Questions</span>
                <span class="bm-meta-sep">·</span>
                <span class="bm-mono">Question Marks Sum: ${qSum} / Test Total: ${asm.totalMarks}</span>
              </div>
            </div>
            <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeQModalBtn">Close</button>
          </div>

          <div class="bm-alert bm-alert-info" style="font-size: 0.84rem;">
            Add Objective MCQ (auto-evaluated) or Subjective Written (teacher-evaluated) questions and tag each with a cognitive domain.
          </div>

          <form class="bm-surface-inset bm-stack" id="mcqQuestionForm" style="gap: 0.85rem;">
            <div class="bm-row-between">
              <h3 style="font-size: 1rem; font-weight: 700;">${editingQ ? 'Edit Question' : 'Add New Question'}</h3>
              ${editingQ ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditQBtn">Cancel Edit</button>' : ''}
            </div>
            <div class="bm-field">
              <label class="bm-label" for="mcqQuestionType">Question Format</label>
              <select class="bm-select" id="mcqQuestionType">
                <option value="mcq" ${defaultQType === 'mcq' ? 'selected' : ''}>Objective MCQ (Auto-Evaluated)</option>
                <option value="subjective" ${defaultQType === 'subjective' ? 'selected' : ''}>Subjective / Written (Manual Evaluation)</option>
              </select>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="mcqText">Question Text</label>
              <textarea class="bm-textarea" id="mcqText" required placeholder="Enter the cognitive question statement...">${escapeHtml(editingQ?.text ?? '')}</textarea>
            </div>
            <div id="mcqOptionsContainer" class="${defaultQType === 'subjective' ? 'hidden' : ''} bm-grid-2" style="gap: 0.75rem;">
              <div class="bm-field">
                <label class="bm-label" for="mcqOpt0">Option A</label>
                <input class="bm-input" id="mcqOpt0" ${defaultQType === 'mcq' ? 'required' : ''} value="${escapeHtml(editingQ?.options[0] ?? '')}" />
              </div>
              <div class="bm-field">
                <label class="bm-label" for="mcqOpt1">Option B</label>
                <input class="bm-input" id="mcqOpt1" ${defaultQType === 'mcq' ? 'required' : ''} value="${escapeHtml(editingQ?.options[1] ?? '')}" />
              </div>
              <div class="bm-field">
                <label class="bm-label" for="mcqOpt2">Option C</label>
                <input class="bm-input" id="mcqOpt2" ${defaultQType === 'mcq' ? 'required' : ''} value="${escapeHtml(editingQ?.options[2] ?? '')}" />
              </div>
              <div class="bm-field">
                <label class="bm-label" for="mcqOpt3">Option D</label>
                <input class="bm-input" id="mcqOpt3" ${defaultQType === 'mcq' ? 'required' : ''} value="${escapeHtml(editingQ?.options[3] ?? '')}" />
              </div>
            </div>
            <div class="bm-grid-3" style="gap: 0.75rem;">
              <div class="bm-field">
                <label class="bm-label" for="mcqSkillSelect">Cognitive Skill Domain</label>
                <select class="bm-select" id="mcqSkillSelect">
                  ${ALL_COGNITIVE_SKILLS.map(
                    (sk) =>
                      `<option value="${sk}" ${defaultSkill === sk ? 'selected' : ''}>${escapeHtml(COGNITIVE_SKILL_LABELS[sk])}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="bm-field ${defaultQType === 'subjective' ? 'hidden' : ''}" id="mcqCorrectIdxField">
                <label class="bm-label" for="mcqCorrectIdx">Correct Answer</label>
                <select class="bm-select" id="mcqCorrectIdx">
                  ${[0, 1, 2, 3]
                    .map(
                      (i) =>
                        `<option value="${i}" ${(editingQ?.correctOptionIndex ?? 0) === i ? 'selected' : ''}>Option ${keys[i]}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="bm-field">
                <label class="bm-label" for="mcqMarks">Marks for Question</label>
                <input class="bm-input bm-mono" type="number" min="1" max="100" step="1" id="mcqMarks" required value="${editingQ?.marks ?? 4}" />
              </div>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="mcqExplanation">Answer Explanation / Evaluation Rubric</label>
              <input class="bm-input" id="mcqExplanation" placeholder="Optional concise explanation or grading rubric..." value="${escapeHtml(editingQ?.explanation ?? '')}" />
            </div>
            <div class="bm-row-actions">
              <button type="submit" class="bm-btn bm-btn-primary">${editingQ ? 'Save Question Changes' : 'Add Question to Test'}</button>
            </div>
          </form>

          <div class="bm-stack" style="gap: 0.75rem;">
            <h3 style="font-size: 1rem; font-weight: 700;">Questions in This Assessment (${asm.questions.length})</h3>
            ${
              asm.questions.length === 0
                ? '<div class="bm-empty-state">No questions added yet. Add at least 1 question above to publish or export this test.</div>'
                : asm.questions
                    .map(
                      (q, idx) => {
                        const isSubj = q.questionType === 'subjective';
                        return `
                  <div class="bm-card-compact">
                    <div class="bm-row-between" style="margin-bottom: 0.4rem;">
                      <div class="bm-meta-line">
                        <span class="bm-mono" style="font-weight: 700; color: var(--bm-ink);">Q${idx + 1} · ${q.marks} marks</span>
                        <span class="bm-meta-sep">·</span>
                        <span class="bm-status-info">${escapeHtml(COGNITIVE_SKILL_LABELS[q.cognitiveSkill])}</span>
                        <span class="bm-meta-sep">·</span>
                        <span class="bm-subtle">${isSubj ? 'Subjective Written' : 'MCQ'}</span>
                      </div>
                      <div class="bm-row-actions">
                        <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-q="${escapeHtml(q.id)}">${icons.edit()} Edit</button>
                        <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-q="${escapeHtml(q.id)}">${icons.trash()}</button>
                      </div>
                    </div>
                    <p style="font-weight: 600; margin-bottom: 0.45rem;">${escapeHtml(q.text)}</p>
                    ${
                      isSubj
                        ? `<div class="bm-subtle" style="font-size: 0.85rem;">Written open-ended response evaluated manually by teacher.</div>`
                        : `<div class="bm-grid-2" style="gap: 0.35rem; font-size: 0.85rem;">
                            ${q.options
                              .map(
                                (opt, oIdx) => `
                              <div class="${oIdx === q.correctOptionIndex ? 'bm-status-good' : 'bm-muted'}">
                                <strong>${keys[oIdx]}.</strong> ${escapeHtml(opt)} ${oIdx === q.correctOptionIndex ? '(Correct)' : ''}
                              </div>`
                              )
                              .join('')}
                          </div>`
                    }
                  </div>`;
                      }
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    const qTypeSelect = document.getElementById('mcqQuestionType') as HTMLSelectElement | null;
    const optsContainer = document.getElementById('mcqOptionsContainer');
    const correctField = document.getElementById('mcqCorrectIdxField');
    const syncQuestionTypeFields = () => {
      const isSubj = qTypeSelect?.value === 'subjective';
      optsContainer?.classList.toggle('hidden', isSubj);
      correctField?.classList.toggle('hidden', isSubj);
      ['mcqOpt0', 'mcqOpt1', 'mcqOpt2', 'mcqOpt3'].forEach((optId) => {
        const inp = document.getElementById(optId) as HTMLInputElement | null;
        if (inp) inp.required = !isSubj;
      });
    };
    qTypeSelect?.addEventListener('change', syncQuestionTypeFields);

    document.getElementById('closeQModalBtn')?.addEventListener('click', () => {
      editingQuestionId = null;
      host.innerHTML = '';
      onDone();
    });

    document.getElementById('cancelEditQBtn')?.addEventListener('click', () => {
      editingQuestionId = null;
      renderModal();
    });

    document.getElementById('mcqQuestionForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const questionType = ((document.getElementById('mcqQuestionType') as HTMLSelectElement)?.value === 'subjective'
        ? 'subjective'
        : 'mcq') as QuestionType;
      const text = (document.getElementById('mcqText') as HTMLTextAreaElement).value;
      const options: [string, string, string, string] = [
        (document.getElementById('mcqOpt0') as HTMLInputElement).value,
        (document.getElementById('mcqOpt1') as HTMLInputElement).value,
        (document.getElementById('mcqOpt2') as HTMLInputElement).value,
        (document.getElementById('mcqOpt3') as HTMLInputElement).value,
      ];
      const cognitiveSkill = (document.getElementById('mcqSkillSelect') as HTMLSelectElement)
        .value as CognitiveSkill;
      const correctOptionIndex = Number(
        (document.getElementById('mcqCorrectIdx') as HTMLSelectElement).value
      ) as 0 | 1 | 2 | 3;
      const marks = Number((document.getElementById('mcqMarks') as HTMLInputElement).value);
      const explanation = (document.getElementById('mcqExplanation') as HTMLInputElement).value;

      const res = editingQuestionId
        ? updateQuestionInAssessment(assessmentId, editingQuestionId, {
            questionType,
            text,
            options,
            correctOptionIndex,
            marks,
            cognitiveSkill,
            explanation,
          })
        : addQuestionToAssessment(assessmentId, {
            questionType,
            text,
            options,
            correctOptionIndex,
            marks,
            cognitiveSkill,
            explanation,
          });

      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      showToast(editingQuestionId ? 'Question updated.' : 'Question added.', 'success');
      editingQuestionId = null;
      renderModal();
    });

    host.querySelectorAll<HTMLButtonElement>('[data-edit-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingQuestionId = btn.getAttribute('data-edit-q');
        renderModal();
      });
    });

    host.querySelectorAll<HTMLButtonElement>('[data-del-q]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const qid = btn.getAttribute('data-del-q')!;
        const ok = await confirmDialog({
          title: 'Delete Question?',
          message: 'Remove this MCQ from future attempts? Existing student submissions will remain intact.',
          confirmLabel: 'Delete Question',
          danger: true,
        });
        if (!ok) return;
        const res = deleteQuestionFromAssessment(assessmentId, qid);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        if (editingQuestionId === qid) editingQuestionId = null;
        showToast('Question removed.', 'success');
        renderModal();
      });
    });
  };

  renderModal();
}

function renderAssessmentsTab(host: HTMLElement): void {
  const store = loadStore();
  const editing = editingAssessmentId
    ? store.assessments.find((a) => a.id === editingAssessmentId) ?? null
    : null;

  const initialSubId = editing?.subjectId ?? store.subjects[0]?.id ?? '';
  const initialScope: AssignmentScope = editing?.assignmentScope ?? 'all';

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div>
        <h1 style="font-size: 1.65rem; font-weight: 700;">Cognitive Assessments &amp; MCQ Builder</h1>
        <p class="bm-muted" style="font-size: 0.94rem;">Author timed tests across Logical Reasoning, Memory, Analytical Thinking, Numerical Ability, Attention, Pattern Recognition, and Problem-Solving, and assign them to individual students or all students.</p>
      </div>

      ${
        store.topics.length === 0
          ? '<div class="bm-alert bm-alert-warn">Add at least one Subject and Topic before creating assessments.</div>'
          : ''
      }

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.32fr); align-items: start;">
        <form class="bm-card bm-stack" id="assessmentForm">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">${editing ? 'Edit Assessment' : 'Create Cognitive Assessment'}</h2>
            ${editing ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditAsmBtn">Cancel</button>' : ''}
          </div>
          <div class="bm-field">
            <label class="bm-label" for="asmTitle">Assessment Title</label>
            <input class="bm-input" id="asmTitle" required placeholder="e.g., Spatial & Pattern Reasoning Check" value="${escapeHtml(editing?.title ?? '')}" />
          </div>
          <div class="bm-grid-2" style="gap: 0.75rem;">
            <div class="bm-field">
              <label class="bm-label" for="asmSubject">Subject</label>
              <select class="bm-select" id="asmSubject" required>
                ${store.subjects
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s.id)}" ${initialSubId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="asmTopic">Topic</label>
              <select class="bm-select" id="asmTopic" required></select>
            </div>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="asmCognitiveSkill">Primary Cognitive Skill Domain</label>
            <select class="bm-select" id="asmCognitiveSkill">
              ${ALL_COGNITIVE_SKILLS.map(
                (sk) =>
                  `<option value="${sk}" ${(editing?.cognitiveSkill ?? 'logical_reasoning') === sk ? 'selected' : ''}>${escapeHtml(COGNITIVE_SKILL_LABELS[sk])}</option>`
              ).join('')}
            </select>
          </div>
          <div class="bm-grid-2" style="gap: 0.75rem;">
            <div class="bm-field">
              <label class="bm-label" for="asmDuration">Duration (minutes)</label>
              <input class="bm-input bm-mono" type="number" min="1" max="240" id="asmDuration" required value="${editing?.durationMinutes ?? 15}" />
            </div>
            <div class="bm-field">
              <label class="bm-label" for="asmTotalMarks">Total Marks</label>
              <input class="bm-input bm-mono" type="number" min="1" max="1000" id="asmTotalMarks" required value="${editing?.totalMarks ?? 20}" />
            </div>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="asmDesc">Instructions / Summary</label>
            <textarea class="bm-textarea" id="asmDesc" placeholder="Brief test instructions for students...">${escapeHtml(editing?.description ?? '')}</textarea>
          </div>

          <div class="bm-surface-inset bm-stack" style="gap: 0.55rem;">
            <div class="bm-label">Assign Assessment To</div>
            <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
              <label style="display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.88rem; cursor: pointer;">
                <input type="radio" name="asmAssignScope" value="all" ${initialScope === 'all' ? 'checked' : ''} />
                <span>All Students</span>
              </label>
              <label style="display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.88rem; cursor: pointer;">
                <input type="radio" name="asmAssignScope" value="selected" ${initialScope === 'selected' ? 'checked' : ''} />
                <span>Individual Students</span>
              </label>
            </div>
            <div id="asmStudentSelectBox" class="${initialScope === 'selected' ? '' : 'hidden'} bm-stack" style="gap: 0.35rem; max-height: 150px; overflow-y: auto; margin-top: 0.25rem;">
              ${
                store.students.length === 0
                  ? '<div class="bm-subtle" style="font-size: 0.82rem;">No students enrolled yet. Add students in Manage Students to assign individually.</div>'
                  : store.students
                      .map(
                        (stu) => `
                    <label style="display: flex; align-items: center; justify-content: space-between; font-size: 0.84rem; cursor: pointer;">
                      <span style="display: flex; align-items: center; gap: 0.45rem;">
                        <input type="checkbox" name="asmAssignedStu" value="${escapeHtml(stu.id)}" ${editing?.assignedStudentIds.includes(stu.id) ? 'checked' : ''} />
                        <span>${escapeHtml(stu.fullName)}</span>
                      </span>
                      <span class="bm-mono bm-subtle" style="font-size: 0.76rem;">${escapeHtml(stu.studentId)}</span>
                    </label>`
                      )
                      .join('')
              }
            </div>
          </div>

          <button type="submit" class="bm-btn bm-btn-primary" ${store.topics.length === 0 ? 'disabled' : ''}>
            ${editing ? 'Update Assessment' : 'Create Assessment & Add Questions'}
          </button>
        </form>

        <div class="bm-card bm-stack">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">All Assessments (${store.assessments.length})</h2>
            <div class="bm-row-actions">
              <select class="bm-select" id="asmStatusFilter" style="width: auto;">
                <option value="all">All Status</option>
                <option value="published">Published Only</option>
                <option value="draft">Drafts Only</option>
              </select>
            </div>
          </div>
          <div id="assessmentsListContainer"></div>
        </div>
      </div>
    </div>
  `;

  const subSelect = document.getElementById('asmSubject') as HTMLSelectElement | null;
  const topSelect = document.getElementById('asmTopic') as HTMLSelectElement | null;

  const populateTopicsForSubject = (subId: string, selectedTopicId?: string) => {
    if (!topSelect) return;
    const topics = loadStore().topics.filter((t) => t.subjectId === subId);
    topSelect.innerHTML =
      topics.length === 0
        ? '<option value="">No topics under this subject</option>'
        : topics
            .map(
              (t) =>
                `<option value="${escapeHtml(t.id)}" ${selectedTopicId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
            )
            .join('');
  };

  if (subSelect) {
    populateTopicsForSubject(subSelect.value, editing?.topicId);
    subSelect.addEventListener('change', () => populateTopicsForSubject(subSelect.value));
  }

  const stuSelectBox = document.getElementById('asmStudentSelectBox');
  document.querySelectorAll<HTMLInputElement>('input[name="asmAssignScope"]').forEach((rad) => {
    rad.addEventListener('change', () => {
      if (stuSelectBox) {
        stuSelectBox.classList.toggle('hidden', rad.value !== 'selected');
      }
    });
  });

  const renderAssessmentsList = (statusFilter = 'all') => {
    const s = loadStore();
    const list = s.assessments.filter((a) => {
      if (statusFilter === 'published') return a.published;
      if (statusFilter === 'draft') return !a.published;
      return true;
    });
    const wrap = document.getElementById('assessmentsListContainer');
    if (!wrap) return;

    if (list.length === 0) {
      wrap.innerHTML = '<div class="bm-empty-state">No assessments match this filter. Create one using the form.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="bm-stack" style="gap: 0.9rem;">
        ${list
          .map((a) => {
            const sub = s.subjects.find((x) => x.id === a.subjectId);
            const top = s.topics.find((x) => x.id === a.topicId);
            const assignedLabel =
              a.assignmentScope === 'all'
                ? 'All Students'
                : `${a.assignedStudentIds.filter((sid) => s.students.some((st) => st.id === sid)).length} Selected Student(s)`;
            return `
            <div class="bm-card-compact">
              <div class="bm-row-between" style="align-items: flex-start; margin-bottom: 0.45rem;">
                <div>
                  <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
                    <span class="${a.published ? 'bm-status-good' : 'bm-status-warn'}">${a.published ? 'Published' : 'Draft'}</span>
                    <span class="bm-meta-sep">·</span>
                    <span class="bm-status-info">${escapeHtml(COGNITIVE_SKILL_LABELS[a.cognitiveSkill])}</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${escapeHtml(sub?.name ?? 'Subject')} / ${escapeHtml(top?.name ?? 'Topic')}</span>
                  </div>
                  <h3 style="font-size: 1.06rem; font-weight: 700;">${escapeHtml(a.title)}</h3>
                </div>
                <div style="text-align: right;">
                  <div class="bm-mono bm-subtle" style="font-size: 0.82rem;">${a.durationMinutes}m · ${a.totalMarks} pts · ${a.questions.length} MCQs</div>
                  <div class="bm-subtle" style="font-size: 0.78rem;">Assigned: <strong>${escapeHtml(assignedLabel)}</strong></div>
                </div>
              </div>
              <p class="bm-muted" style="font-size: 0.87rem; margin-bottom: 0.75rem;">${escapeHtml(a.description)}</p>
              <div class="bm-row-actions">
                <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-manage-q="${escapeHtml(a.id)}">Questions (${a.questions.length})</button>
                <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-assign-asm="${escapeHtml(a.id)}">Assign Students</button>
                <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-export-asm="${escapeHtml(a.id)}">${icons.download()} Export Assignment</button>
                <button type="button" class="bm-btn ${a.published ? 'bm-btn-secondary' : 'bm-btn-success'} bm-btn-sm" data-toggle-pub="${escapeHtml(a.id)}" data-next-pub="${!a.published}">
                  ${a.published ? 'Unpublish' : 'Publish Test'}
                </button>
                <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-asm="${escapeHtml(a.id)}">${icons.edit()} Edit</button>
                <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-asm="${escapeHtml(a.id)}">${icons.trash()}</button>
              </div>
            </div>`;
          })
          .join('')}
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-manage-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-manage-q')!;
        editingQuestionId = null;
        openQuestionManagerModal(id, () => renderAssessmentsTab(host));
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-assign-asm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openAssignmentModal(btn.getAttribute('data-assign-asm')!, () =>
          renderAssessmentsList((document.getElementById('asmStatusFilter') as HTMLSelectElement)?.value)
        );
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-export-asm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openExportAssignmentModal(btn.getAttribute('data-export-asm')!);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-toggle-pub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-pub')!;
        const nextPub = btn.getAttribute('data-next-pub') === 'true';
        const res = togglePublishAssessment(id, nextPub);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        showToast(nextPub ? 'Assessment published to Student Portal.' : 'Assessment unpublished.', 'success');
        renderAssessmentsList((document.getElementById('asmStatusFilter') as HTMLSelectElement)?.value);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-edit-asm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingAssessmentId = btn.getAttribute('data-edit-asm');
        renderAssessmentsTab(host);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-del-asm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-asm')!;
        const ok = await confirmDialog({
          title: 'Delete Assessment?',
          message: 'This deletes the assessment and its questions. Existing student report cards remain saved.',
          confirmLabel: 'Delete Assessment',
          danger: true,
        });
        if (!ok) return;
        const res = deleteAssessment(id);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        if (editingAssessmentId === id) editingAssessmentId = null;
        showToast('Assessment deleted.', 'success');
        renderAssessmentsTab(host);
      });
    });
  };

  renderAssessmentsList();

  document.getElementById('asmStatusFilter')?.addEventListener('change', (e) => {
    renderAssessmentsList((e.target as HTMLSelectElement).value);
  });

  document.getElementById('cancelEditAsmBtn')?.addEventListener('click', () => {
    editingAssessmentId = null;
    renderAssessmentsTab(host);
  });

  document.getElementById('assessmentForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = (document.getElementById('asmTitle') as HTMLInputElement).value;
    const subjectId = (document.getElementById('asmSubject') as HTMLSelectElement).value;
    const topicId = (document.getElementById('asmTopic') as HTMLSelectElement).value;
    const cognitiveSkill = (document.getElementById('asmCognitiveSkill') as HTMLSelectElement)
      .value as CognitiveSkill;
    const durationMinutes = Number((document.getElementById('asmDuration') as HTMLInputElement).value);
    const totalMarks = Number((document.getElementById('asmTotalMarks') as HTMLInputElement).value);
    const description = (document.getElementById('asmDesc') as HTMLTextAreaElement).value;
    const assignmentScope = (
      document.querySelector<HTMLInputElement>('input[name="asmAssignScope"]:checked')?.value ?? 'all'
    ) as AssignmentScope;
    const assignedStudentIds = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[name="asmAssignedStu"]:checked')
    ).map((cb) => cb.value);

    if (editingAssessmentId) {
      const res = updateAssessment(editingAssessmentId, {
        title,
        subjectId,
        topicId,
        cognitiveSkill,
        description,
        durationMinutes,
        totalMarks,
        assignmentScope,
        assignedStudentIds,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      showToast('Assessment updated.', 'success');
      editingAssessmentId = null;
      renderAssessmentsTab(host);
    } else {
      const res = createAssessment({
        title,
        subjectId,
        topicId,
        cognitiveSkill,
        description,
        durationMinutes,
        totalMarks,
        published: false,
        assignmentScope,
        assignedStudentIds,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      showToast('Assessment created! Add cognitive MCQ questions below.', 'success');
      renderAssessmentsTab(host);
      openQuestionManagerModal(res.assessment.id, () => renderAssessmentsTab(host));
    }
  });
}

function openExportAssignmentModal(initialAssessmentId?: string, preselectedStudentRecordId?: string): void {
  const host = document.getElementById('teacherModalHost');
  if (!host) return;
  const store = loadStore();
  const exportableAssessments = store.assessments.filter((a) => a.questions.length > 0);

  if (exportableAssessments.length === 0) {
    showToast('Create an assessment with at least 1 question before exporting.', 'error');
    return;
  }

  const chosenAssessmentId =
    initialAssessmentId && exportableAssessments.some((a) => a.id === initialAssessmentId)
      ? initialAssessmentId
      : exportableAssessments[0].id;

  host.innerHTML = `
    <div class="bm-modal-backdrop" role="dialog" aria-modal="true">
      <div class="bm-modal-dialog bm-stack" style="gap: 1.15rem;">
        <div class="bm-row-between">
          <div>
            <h2 style="font-size: 1.2rem; font-weight: 700;">Export Assignment JSON</h2>
            <p class="bm-subtle" style="font-size: 0.84rem;">Generate a portable assignment JSON package for an individual student to import in the Student Portal.</p>
          </div>
          <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeExportAsmModalBtn">Close</button>
        </div>

        ${
          store.students.length === 0
            ? `<div class="bm-alert bm-alert-warn">
                No students enrolled yet. Add a student profile in Manage Students first so the exported JSON includes the student's ID and name.
              </div>`
            : `<form id="exportAssignmentForm" class="bm-stack" style="gap: 0.9rem;">
                <div class="bm-field">
                  <label class="bm-label" for="exportAsmSelect">Assessment</label>
                  <select class="bm-select" id="exportAsmSelect">
                    ${exportableAssessments
                      .map((a) => {
                        const sub = store.subjects.find((x) => x.id === a.subjectId);
                        return `<option value="${escapeHtml(a.id)}" ${a.id === chosenAssessmentId ? 'selected' : ''}>${escapeHtml(a.title)} (${escapeHtml(sub?.name ?? 'Subject')} · ${a.questions.length} Qs · ${a.totalMarks} marks)</option>`;
                      })
                      .join('')}
                  </select>
                </div>

                <div class="bm-field">
                  <label class="bm-label" for="exportAsmStudentSelect">Target Student</label>
                  <select class="bm-select" id="exportAsmStudentSelect">
                    ${store.students
                      .map((stu) => {
                        const selected = preselectedStudentRecordId === stu.id ? 'selected' : '';
                        return `<option value="${escapeHtml(stu.id)}" ${selected}>${escapeHtml(stu.fullName)} (${escapeHtml(stu.studentId)}) — ${escapeHtml(stu.gradeOrCourse)}</option>`;
                      })
                      .join('')}
                  </select>
                </div>

                <div id="exportAsmPreviewBox" class="bm-surface-inset" style="font-size: 0.84rem;"></div>

                <div class="bm-row-actions" style="justify-content: flex-end;">
                  <button type="button" class="bm-btn bm-btn-secondary" id="cancelExportAsmBtn">Cancel</button>
                  <button type="submit" class="bm-btn bm-btn-primary">${icons.download()} Export Assignment JSON</button>
                </div>
              </form>`
        }
      </div>
    </div>
  `;

  const close = () => {
    host.innerHTML = '';
  };
  document.getElementById('closeExportAsmModalBtn')?.addEventListener('click', close);
  document.getElementById('cancelExportAsmBtn')?.addEventListener('click', close);

  const asmSelect = document.getElementById('exportAsmSelect') as HTMLSelectElement | null;
  const stuSelect = document.getElementById('exportAsmStudentSelect') as HTMLSelectElement | null;
  const previewBox = document.getElementById('exportAsmPreviewBox');

  const updatePreview = () => {
    if (!asmSelect || !stuSelect || !previewBox) return;
    const s = loadStore();
    const asm = s.assessments.find((a) => a.id === asmSelect.value);
    const stu = s.students.find((x) => x.id === stuSelect.value);
    if (!asm || !stu) return;
    const sub = s.subjects.find((x) => x.id === asm.subjectId);
    const top = s.topics.find((x) => x.id === asm.topicId);
    previewBox.innerHTML = `
      <div><strong>Assignment ID:</strong> <span class="bm-mono">${escapeHtml(asm.id)}</span></div>
      <div><strong>Student:</strong> ${escapeHtml(stu.fullName)} (<span class="bm-mono">${escapeHtml(stu.studentId)}</span>)</div>
      <div><strong>Subject / Topic:</strong> ${escapeHtml(sub?.name ?? 'Subject')} / ${escapeHtml(top?.name ?? 'Topic')}</div>
      <div><strong>Includes:</strong> ${asm.questions.length} question(s), ${asm.totalMarks} marks, ${asm.durationMinutes} min timer &amp; instructions</div>
    `;
  };

  if (asmSelect && stuSelect) {
    // Prefer first assigned student when opening for a specific assessment without preselected student
    if (!preselectedStudentRecordId) {
      const asm = store.assessments.find((a) => a.id === asmSelect.value);
      if (asm && asm.assignmentScope === 'selected' && asm.assignedStudentIds.length > 0) {
        const firstAssigned = store.students.find((st) => asm.assignedStudentIds.includes(st.id));
        if (firstAssigned) stuSelect.value = firstAssigned.id;
      }
    }
    updatePreview();
    asmSelect.addEventListener('change', updatePreview);
    stuSelect.addEventListener('change', updatePreview);
  }

  document.getElementById('exportAssignmentForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!asmSelect || !stuSelect) return;
    const asmId = asmSelect.value;
    const stuRecordId = stuSelect.value;
    const currentStore = loadStore();
    const asm = currentStore.assessments.find((a) => a.id === asmId);
    if (asm && asm.assignmentScope === 'selected' && !asm.assignedStudentIds.includes(stuRecordId)) {
      toggleStudentAssignment(asmId, stuRecordId, true);
    }

    const res = buildAssignmentTransferPackage(asmId, stuRecordId);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }

    downloadJsonFile(res.filename, res.data);
    showToast(`Exported assignment JSON for ${res.data.studentName} (${res.data.studentId}).`, 'success');
    close();
  });
}

function triggerTeacherResultImport(onImported: () => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.display = 'none';
  document.body.appendChild(input);

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;

    try {
      const text = await file.text();
      const res = importResultPackage(text);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      showToast(
        res.alreadyExistedLocally
          ? `Result validated for ${res.submission.studentName} (${res.submission.studentId}). Ready for evaluation.`
          : `Imported result for ${res.submission.studentName} (${res.submission.studentId}) — ${res.submission.obtainedMarks}/${res.submission.totalMarks} (${res.submission.percentage}%).`,
        'success'
      );
      onImported();
      openSubmissionEvalModal(res.submission.id, onImported);
    } catch {
      showToast('Unable to read the selected JSON file.', 'error');
    }
  });

  input.click();
}

// ===========================================================================
// 6. SUBMISSIONS & TEACHER EVALUATION TAB
// ===========================================================================
function openSubmissionEvalModal(submissionId: string, onSaved: () => void): void {
  const host = document.getElementById('teacherModalHost');
  const subm = loadStore().submissions.find((s) => s.id === submissionId);
  if (!host || !subm) return;

  const keys = ['A', 'B', 'C', 'D'];
  host.innerHTML = `
    <div class="bm-modal-backdrop" role="dialog" aria-modal="true">
      <div class="bm-modal-dialog bm-modal-lg bm-stack" style="gap: 1.25rem;">
        <div class="bm-row-between">
          <div>
            <h2 style="font-size: 1.22rem; font-weight: 700;">Evaluate Submission — ${escapeHtml(subm.studentName)}</h2>
            <div class="bm-meta-line">
              <span class="bm-mono">${escapeHtml(subm.studentId)}</span>
              <span class="bm-meta-sep">·</span>
              <span>${escapeHtml(subm.assessmentTitle)}</span>
              <span class="bm-meta-sep">·</span>
              <span class="bm-mono">${subm.obtainedMarks}/${subm.totalMarks} (${subm.percentage}%)</span>
            </div>
          </div>
          <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeEvalModalBtn">Close</button>
        </div>

        <form id="evalSubmissionForm" class="bm-stack" style="gap: 1rem;">
          <div class="bm-stack" style="gap: 0.7rem;">
            ${subm.answers
              .map((ans, i) => {
                const isSubj = ans.questionType === 'subjective';
                const hasSubjText = Boolean(ans.subjectiveAnswerText?.trim());
                const badgeClass = isSubj
                  ? (!hasSubjText
                      ? 'bm-status-danger'
                      : ans.awardedMarks > 0
                        ? 'bm-status-good'
                        : 'bm-status-warn')
                  : ans.isCorrect
                    ? 'bm-status-good'
                    : 'bm-status-danger';
                const badgeLabel = isSubj
                  ? (!hasSubjText
                      ? 'Unanswered (Subjective)'
                      : subm.status === 'Teacher Reviewed'
                        ? 'Subjective · Evaluated'
                        : 'Subjective · Manual Review')
                  : ans.selectedOptionIndex === null
                    ? 'Unanswered'
                    : ans.isCorrect
                      ? 'Correct'
                      : 'Incorrect';
                return `
              <div class="bm-card-compact">
                <div class="bm-row-between" style="margin-bottom: 0.35rem;">
                  <div class="bm-meta-line">
                    <span class="${badgeClass}">
                      Q${i + 1} · ${badgeLabel}
                    </span>
                    <span class="bm-meta-sep">·</span>
                    <span class="bm-status-info">${escapeHtml(COGNITIVE_SKILL_LABELS[ans.cognitiveSkill])}</span>
                  </div>
                  <label style="display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.84rem;">
                    <span>Awarded Marks (max ${ans.marks}):</span>
                    <input class="bm-input bm-mono" style="width: 74px; padding: 0.3rem 0.5rem;" type="number" min="0" max="${ans.marks}" step="0.5" data-eval-marks="${escapeHtml(ans.questionId)}" value="${ans.awardedMarks}" />
                  </label>
                </div>
                <p style="font-weight: 600; margin-bottom: 0.35rem;">${escapeHtml(ans.questionText)}</p>
                ${
                  isSubj
                    ? `<div class="bm-surface-inset" style="font-size: 0.88rem; margin-top: 0.35rem;">
                        <strong>Student Written Response:</strong>
                        <p class="bm-muted" style="margin-top: 0.25rem; white-space: pre-wrap;">${escapeHtml(ans.subjectiveAnswerText?.trim() || 'No written response submitted.')}</p>
                      </div>`
                    : `<div class="bm-meta-line">
                        <span>Student Selected: <strong>${ans.selectedOptionIndex !== null ? `${keys[ans.selectedOptionIndex]}. ${escapeHtml(ans.options[ans.selectedOptionIndex])}` : 'None'}</strong></span>
                        <span class="bm-meta-sep">·</span>
                        <span>Correct: <strong>${keys[ans.correctOptionIndex]}. ${escapeHtml(ans.options[ans.correctOptionIndex])}</strong></span>
                      </div>`
                }
              </div>`;
              })
              .join('')}
          </div>

          <div class="bm-field">
            <label class="bm-label" for="evalReportIdInput">Report ID (Teacher Assigned)</label>
            <input class="bm-input bm-mono" id="evalReportIdInput" required placeholder="e.g. REP-2026-001" value="${escapeHtml(subm.reportId)}" />
          </div>

          <div class="bm-field">
            <label class="bm-label" for="teacherEvalRemarks">Teacher Evaluation Remarks (printed on Report Card)</label>
            <textarea class="bm-textarea" id="teacherEvalRemarks" placeholder="Write constructive feedback on strengths and next steps...">${escapeHtml(subm.teacherRemarks)}</textarea>
          </div>

          <div class="bm-row-between">
            <div class="bm-row-actions">
              <a href="/report.html?submissionId=${encodeURIComponent(subm.id)}&from=teacher" class="bm-btn bm-btn-secondary">Open Printable Report Card</a>
              <button type="button" class="bm-btn bm-btn-secondary" id="evalDownloadPdfBtn">${icons.download()} Download PDF</button>
            </div>
            <button type="submit" class="bm-btn bm-btn-primary">Save Evaluation</button>
          </div>
        </form>
      </div>
    </div>
  `;

  document.getElementById('closeEvalModalBtn')?.addEventListener('click', () => {
    host.innerHTML = '';
  });

  document.getElementById('evalDownloadPdfBtn')?.addEventListener('click', () => {
    const latest = loadStore().submissions.find((x) => x.id === submissionId) ?? subm;
    downloadSubmissionPdf(latest);
    showToast('Downloading PDF Report Card...', 'success');
  });

  document.getElementById('evalSubmissionForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const reportId = (document.getElementById('evalReportIdInput') as HTMLInputElement).value;
    const awardedMarksByQuestion: Record<string, number> = {};
    host.querySelectorAll<HTMLInputElement>('[data-eval-marks]').forEach((inp) => {
      awardedMarksByQuestion[inp.getAttribute('data-eval-marks')!] = Number(inp.value);
    });
    const teacherRemarks = (document.getElementById('teacherEvalRemarks') as HTMLTextAreaElement).value;
    const res = updateSubmissionEvaluation(submissionId, { reportId, teacherRemarks, awardedMarksByQuestion });
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    showToast('Evaluation saved and report card updated.', 'success');
    host.innerHTML = '';
    onSaved();
  });
}

function renderSubmissionsTab(host: HTMLElement): void {
  const store = loadStore();

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div class="bm-row-between">
        <div>
          <h1 style="font-size: 1.65rem; font-weight: 700;">Student Submissions &amp; Performance Reports</h1>
          <p class="bm-muted" style="font-size: 0.94rem;">Inspect automated grading results, import student result JSON files, evaluate subjective responses, and export PDF report cards.</p>
        </div>
        <button type="button" class="bm-btn bm-btn-primary" id="importResultBtn">${icons.upload()} Import Result</button>
      </div>

      <div class="bm-card bm-stack">
        <div class="bm-row-between">
          <input class="bm-input" id="submSearchInput" placeholder="Search by student name, ID, or assessment..." style="max-width: 340px;" />
          <div class="bm-row-actions">
            <select class="bm-select" id="submFilterStudent" style="max-width: 220px;">
              <option value="all">All Students</option>
              ${store.students.map((stu) => `<option value="${escapeHtml(stu.id)}">${escapeHtml(stu.fullName)} (${escapeHtml(stu.studentId)})</option>`).join('')}
            </select>
            <select class="bm-select" id="submFilterAssessment" style="max-width: 240px;">
              <option value="all">All Assessments</option>
              ${store.assessments.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.title)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div id="submissionsTableHost"></div>
      </div>
    </div>
  `;

  const renderTable = () => {
    const query = ((document.getElementById('submSearchInput') as HTMLInputElement)?.value ?? '').trim().toLowerCase();
    const stuFilter = (document.getElementById('submFilterStudent') as HTMLSelectElement)?.value ?? 'all';
    const asmFilter = (document.getElementById('submFilterAssessment') as HTMLSelectElement)?.value ?? 'all';
    const list = loadStore()
      .submissions.filter((s) => {
        const matchStu = stuFilter === 'all' || s.studentRecordId === stuFilter;
        const matchAsm = asmFilter === 'all' || s.assessmentId === asmFilter;
        const matchQuery =
          !query ||
          s.studentName.toLowerCase().includes(query) ||
          s.studentId.toLowerCase().includes(query) ||
          s.assessmentTitle.toLowerCase().includes(query) ||
          s.subjectName.toLowerCase().includes(query);
        return matchStu && matchAsm && matchQuery;
      })
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

    const wrap = document.getElementById('submissionsTableHost');
    if (!wrap) return;
    if (list.length === 0) {
      wrap.innerHTML = '<div class="bm-empty-state">No student submissions match your current filter.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="bm-table-wrap">
        <table class="bm-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Assessment &amp; Subject</th>
              <th>Submitted</th>
              <th class="bm-num-col">Marks</th>
              <th class="bm-num-col">%</th>
              <th>Status</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map(
                (s) => `
              <tr>
                <td>
                  <div style="font-weight: 600;">${escapeHtml(s.studentName)}</div>
                  <div class="bm-mono bm-subtle" style="font-size: 0.78rem;">${escapeHtml(s.studentId)}</div>
                </td>
                <td>
                  <div style="font-weight: 500;">${escapeHtml(s.assessmentTitle)}</div>
                  <div class="bm-subtle" style="font-size: 0.78rem;">${escapeHtml(s.subjectName)} · ${escapeHtml(s.topicName)}</div>
                </td>
                <td class="bm-subtle" style="font-size: 0.82rem;">${escapeHtml(formatDateTime(s.submittedAt))} · ${formatDuration(s.durationSecondsUsed)}</td>
                <td class="bm-num-col">${s.obtainedMarks} / ${s.totalMarks}</td>
                <td class="bm-num-col" style="font-weight: 700;">${s.percentage}%</td>
                <td><span class="${s.status === 'Teacher Reviewed' ? 'bm-status-good' : 'bm-status-info'}">${escapeHtml(s.status)}</span></td>
                <td style="text-align: right;">
                  <div class="bm-row-actions" style="justify-content: flex-end;">
                    ${
                      s.studentRecordId
                        ? `<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-stu-perf="${escapeHtml(s.studentRecordId)}">Skill Profile</button>`
                        : ''
                    }
                    <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-eval-subm="${escapeHtml(s.id)}">Evaluate</button>
                    <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-subm-pdf="${escapeHtml(s.id)}">${icons.download()} PDF</button>
                    <a href="/report.html?submissionId=${encodeURIComponent(s.id)}&from=teacher" class="bm-btn bm-btn-primary bm-btn-sm">Report Card</a>
                  </div>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-stu-perf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openStudentReportModal(btn.getAttribute('data-stu-perf')!, () => renderTable());
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-eval-subm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openSubmissionEvalModal(btn.getAttribute('data-eval-subm')!, () => renderTable());
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-subm-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subm = loadStore().submissions.find((x) => x.id === btn.getAttribute('data-subm-pdf'));
        if (subm) {
          downloadSubmissionPdf(subm);
          showToast('Downloading PDF Report Card...', 'success');
        }
      });
    });
  };

  renderTable();
  document.getElementById('importResultBtn')?.addEventListener('click', () => {
    triggerTeacherResultImport(() => renderSubmissionsTab(host));
  });
  document.getElementById('submSearchInput')?.addEventListener('input', renderTable);
  document.getElementById('submFilterStudent')?.addEventListener('change', renderTable);
  document.getElementById('submFilterAssessment')?.addEventListener('change', renderTable);
}

// ===========================================================================
// 7. AR & VR LEARNING STUDIO TAB
// ===========================================================================
function openArVrPreviewModal(activity: ArVrActivity): void {
  const host = document.getElementById('teacherModalHost');
  if (!host) return;
  disposeModalViewer();

  host.innerHTML = `
    <div class="bm-modal-backdrop" role="dialog" aria-modal="true">
      <div class="bm-modal-dialog bm-modal-lg bm-stack" style="gap: 1rem;">
        <div class="bm-row-between">
          <div>
            <h2 style="font-size: 1.2rem; font-weight: 700;">3D Preview — ${escapeHtml(activity.title)}</h2>
            <div class="bm-meta-line">
              <span>${activity.mode === 'ar' ? 'AR 3D Model' : 'VR Environment'}</span>
              <span class="bm-meta-sep">·</span>
              <span>${escapeHtml(AR_VR_SCENE_LABELS[activity.scenePreset])}</span>
            </div>
          </div>
          <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeTeacher3dBtn">Close</button>
        </div>
        <div class="bm-3d-stage" style="height: 360px;">
          <div id="teacher3dPreviewHost" class="bm-3d-canvas-host"></div>
          <div class="bm-3d-top-hud">
            <div class="bm-3d-hud-chip bm-mono">${escapeHtml(activity.scenePreset)}</div>
            <div class="bm-3d-hud-chip">Drag to Orbit · Scroll to Zoom</div>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvasHost = document.getElementById('teacher3dPreviewHost');
  if (canvasHost) {
    previewViewer = mountNative3DViewer(canvasHost, activity.scenePreset);
  }
  document.getElementById('closeTeacher3dBtn')?.addEventListener('click', () => {
    disposeModalViewer();
    host.innerHTML = '';
  });
}

function renderArVrTab(host: HTMLElement): void {
  const store = loadStore();
  const editing = editingArVrId
    ? store.arVrActivities.find((a) => a.id === editingArVrId) ?? null
    : null;

  if (editing && arVrQuizDraft.length === 0 && editing.quizQuestions.length > 0) {
    arVrQuizDraft = editing.quizQuestions.map((q) => ({ ...q, options: [...q.options] as [string, string, string, string] }));
  }

  const initialSub = editing?.subjectId ?? store.subjects[0]?.id ?? '';

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div>
        <h1 style="font-size: 1.65rem; font-weight: 700;">AR &amp; VR Learning Studio</h1>
        <p class="bm-muted" style="font-size: 0.94rem;">Author interactive 3D models, WebXR environments, learning objectives, and spatial quizzes linked to curriculum topics.</p>
      </div>

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); align-items: start;">
        <form class="bm-card bm-stack" id="arVrForm">
          <div class="bm-row-between">
            <h2 style="font-size: 1.12rem; font-weight: 700;">${editing ? 'Edit AR/VR Activity' : 'Create AR/VR Activity'}</h2>
            ${editing ? '<button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="cancelEditArVrBtn">Cancel</button>' : ''}
          </div>
          <div class="bm-field">
            <label class="bm-label" for="arVrTitle">Activity Title</label>
            <input class="bm-input" id="arVrTitle" required placeholder="e.g., Planetary Orbital Mechanics Explorer" value="${escapeHtml(editing?.title ?? '')}" />
          </div>
          <div class="bm-grid-2" style="gap: 0.75rem;">
            <div class="bm-field">
              <label class="bm-label" for="arVrMode">Experience Mode</label>
              <select class="bm-select" id="arVrMode">
                <option value="ar" ${(editing?.mode ?? 'ar') === 'ar' ? 'selected' : ''}>AR Interactive 3D Model</option>
                <option value="vr" ${editing?.mode === 'vr' ? 'selected' : ''}>VR Immersive Environment</option>
              </select>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="arVrPreset">3D Scene / Model</label>
              <select class="bm-select" id="arVrPreset">
                ${(Object.keys(AR_VR_SCENE_LABELS) as ArVrScenePreset[])
                  .map(
                    (key) =>
                      `<option value="${key}" ${(editing?.scenePreset ?? 'polyhedron_euler') === key ? 'selected' : ''}>${escapeHtml(AR_VR_SCENE_LABELS[key])}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>
          <div class="bm-grid-2" style="gap: 0.75rem;">
            <div class="bm-field">
              <label class="bm-label" for="arVrSubject">Subject</label>
              <select class="bm-select" id="arVrSubject" required>
                ${store.subjects
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s.id)}" ${initialSub === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="arVrTopic">Topic</label>
              <select class="bm-select" id="arVrTopic" required></select>
            </div>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="arVrDesc">Description</label>
            <textarea class="bm-textarea" id="arVrDesc" placeholder="What concept will students visualize?">${escapeHtml(editing?.description ?? '')}</textarea>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="arVrObjectives">Learning Objectives (one per line)</label>
            <textarea class="bm-textarea" id="arVrObjectives" placeholder="Verify Euler formula&#10;Explore 3D symmetry">${escapeHtml(editing ? editing.learningObjectives.join('\n') : '')}</textarea>
          </div>
          <div class="bm-field">
            <label class="bm-label" for="arVrInstructions">Student Instructions</label>
            <input class="bm-input" id="arVrInstructions" placeholder="Orbit the model and complete the check quiz..." value="${escapeHtml(editing?.instructions ?? '')}" />
          </div>

          <div class="bm-surface-inset bm-stack" style="gap: 0.65rem;">
            <div class="bm-row-between">
              <strong style="font-size: 0.9rem;">Associated Check Quiz (${arVrQuizDraft.length} questions)</strong>
              <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="addArVrQuizQBtn">${icons.plus()} Add Quiz Question</button>
            </div>
            <div id="arVrQuizDraftList"></div>
          </div>

          <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.9rem; cursor: pointer;">
            <input type="checkbox" id="arVrPublished" ${editing ? (editing.published ? 'checked' : '') : 'checked'} />
            <span>Publish immediately to Student Portal</span>
          </label>

          <button type="submit" class="bm-btn bm-btn-primary" ${store.topics.length === 0 ? 'disabled' : ''}>
            ${editing ? 'Save AR/VR Activity' : 'Create AR/VR Activity'}
          </button>
        </form>

        <div class="bm-card bm-stack">
          <h2 style="font-size: 1.12rem; font-weight: 700;">AR &amp; VR Activities (${store.arVrActivities.length})</h2>
          <div id="arVrActivitiesList"></div>
        </div>
      </div>
    </div>
  `;

  const subSelect = document.getElementById('arVrSubject') as HTMLSelectElement | null;
  const topSelect = document.getElementById('arVrTopic') as HTMLSelectElement | null;
  const syncTopics = (subId: string, selectedTop?: string) => {
    if (!topSelect) return;
    const topics = loadStore().topics.filter((t) => t.subjectId === subId);
    topSelect.innerHTML =
      topics.length === 0
        ? '<option value="">No topics under subject</option>'
        : topics
            .map(
              (t) =>
                `<option value="${escapeHtml(t.id)}" ${selectedTop === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
            )
            .join('');
  };
  if (subSelect) {
    syncTopics(subSelect.value, editing?.topicId);
    subSelect.addEventListener('change', () => syncTopics(subSelect.value));
  }

  const renderQuizDraft = () => {
    const qHost = document.getElementById('arVrQuizDraftList');
    if (!qHost) return;
    if (arVrQuizDraft.length === 0) {
      qHost.innerHTML = '<div class="bm-subtle" style="font-size: 0.83rem;">No quiz questions attached yet (optional).</div>';
      return;
    }
    qHost.innerHTML = arVrQuizDraft
      .map(
        (q, idx) => `
      <div class="bm-card-compact bm-stack" style="gap: 0.45rem; padding: 0.75rem;">
        <div class="bm-row-between">
          <span class="bm-mono" style="font-size: 0.8rem; font-weight: 700;">Quiz Q${idx + 1}</span>
          <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-rm-draft-q="${idx}">Remove</button>
        </div>
        <input class="bm-input" placeholder="Quiz question..." value="${escapeHtml(q.text)}" data-draft-q-text="${idx}" />
        <div class="bm-grid-2" style="gap: 0.4rem;">
          ${[0, 1, 2, 3]
            .map(
              (oIdx) =>
                `<input class="bm-input" placeholder="Option ${['A', 'B', 'C', 'D'][oIdx]}" value="${escapeHtml(q.options[oIdx])}" data-draft-q-opt="${idx}:${oIdx}" />`
            )
            .join('')}
        </div>
        <select class="bm-select" data-draft-q-ans="${idx}">
          ${[0, 1, 2, 3]
            .map((oIdx) => `<option value="${oIdx}" ${q.correctOptionIndex === oIdx ? 'selected' : ''}>Correct: Option ${['A', 'B', 'C', 'D'][oIdx]}</option>`)
            .join('')}
        </select>
      </div>`
      )
      .join('');

    qHost.querySelectorAll<HTMLButtonElement>('[data-rm-draft-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-rm-draft-q'));
        arVrQuizDraft.splice(idx, 1);
        renderQuizDraft();
      });
    });
    qHost.querySelectorAll<HTMLInputElement>('[data-draft-q-text]').forEach((inp) => {
      inp.addEventListener('input', () => {
        arVrQuizDraft[Number(inp.getAttribute('data-draft-q-text'))].text = inp.value;
      });
    });
    qHost.querySelectorAll<HTMLInputElement>('[data-draft-q-opt]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const [qi, oi] = inp.getAttribute('data-draft-q-opt')!.split(':').map(Number);
        arVrQuizDraft[qi].options[oi] = inp.value;
      });
    });
    qHost.querySelectorAll<HTMLSelectElement>('[data-draft-q-ans]').forEach((sel) => {
      sel.addEventListener('change', () => {
        arVrQuizDraft[Number(sel.getAttribute('data-draft-q-ans'))].correctOptionIndex = Number(
          sel.value
        ) as 0 | 1 | 2 | 3;
      });
    });
  };

  renderQuizDraft();

  document.getElementById('addArVrQuizQBtn')?.addEventListener('click', () => {
    arVrQuizDraft.push({
      id: `aq-${Date.now().toString(36)}`,
      text: '',
      options: ['', '', '', ''],
      correctOptionIndex: 0,
    });
    renderQuizDraft();
  });

  document.getElementById('cancelEditArVrBtn')?.addEventListener('click', () => {
    editingArVrId = null;
    arVrQuizDraft = [];
    renderArVrTab(host);
  });

  document.getElementById('arVrForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = (document.getElementById('arVrTitle') as HTMLInputElement).value;
    const mode = (document.getElementById('arVrMode') as HTMLSelectElement).value as ArVrMode;
    const scenePreset = (document.getElementById('arVrPreset') as HTMLSelectElement).value as ArVrScenePreset;
    const subjectId = (document.getElementById('arVrSubject') as HTMLSelectElement).value;
    const topicId = (document.getElementById('arVrTopic') as HTMLSelectElement).value;
    const description = (document.getElementById('arVrDesc') as HTMLTextAreaElement).value;
    const objectivesText = (document.getElementById('arVrObjectives') as HTMLTextAreaElement).value;
    const instructions = (document.getElementById('arVrInstructions') as HTMLInputElement).value;
    const published = (document.getElementById('arVrPublished') as HTMLInputElement).checked;

    const validQuiz = arVrQuizDraft.filter(
      (q) => q.text.trim().length > 0 && q.options.every((o) => o.trim().length > 0)
    );

    const res = editingArVrId
      ? updateArVrActivity(editingArVrId, {
          title,
          mode,
          scenePreset,
          subjectId,
          topicId,
          description,
          objectivesText,
          instructions,
          quizQuestions: validQuiz,
        })
      : createArVrActivity({
          title,
          mode,
          scenePreset,
          subjectId,
          topicId,
          description,
          objectivesText,
          instructions,
          published,
          quizQuestions: validQuiz,
        });

    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    if (editingArVrId) {
      togglePublishArVrActivity(editingArVrId, published);
    }

    showToast(editingArVrId ? 'AR/VR activity updated.' : 'AR/VR activity created.', 'success');
    editingArVrId = null;
    arVrQuizDraft = [];
    renderArVrTab(host);
  });

  const listHost = document.getElementById('arVrActivitiesList');
  if (listHost) {
    const s = loadStore();
    if (s.arVrActivities.length === 0) {
      listHost.innerHTML = '<div class="bm-empty-state">No AR/VR activities created yet.</div>';
    } else {
      listHost.innerHTML = `
        <div class="bm-stack" style="gap: 0.85rem;">
          ${s.arVrActivities
            .map((act) => {
              const sub = s.subjects.find((x) => x.id === act.subjectId);
              const top = s.topics.find((x) => x.id === act.topicId);
              return `
              <div class="bm-card-compact">
                <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
                  <span class="${act.published ? 'bm-status-good' : 'bm-status-warn'}">${act.published ? 'Published' : 'Draft'}</span>
                  <span class="bm-meta-sep">·</span>
                  <span>${act.mode === 'ar' ? 'AR Model' : 'VR Environment'}</span>
                  <span class="bm-meta-sep">·</span>
                  <span>${escapeHtml(sub?.name ?? 'Subject')} / ${escapeHtml(top?.name ?? 'Topic')}</span>
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 700; margin-bottom: 0.25rem;">${escapeHtml(act.title)}</h3>
                <p class="bm-muted" style="font-size: 0.86rem; margin-bottom: 0.65rem;">${escapeHtml(act.description)}</p>
                <div class="bm-row-actions">
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-preview-arvr="${escapeHtml(act.id)}">Preview 3D</button>
                  <button type="button" class="bm-btn ${act.published ? 'bm-btn-secondary' : 'bm-btn-success'} bm-btn-sm" data-pub-arvr="${escapeHtml(act.id)}" data-next="${!act.published}">
                    ${act.published ? 'Unpublish' : 'Publish'}
                  </button>
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-edit-arvr="${escapeHtml(act.id)}">${icons.edit()} Edit</button>
                  <button type="button" class="bm-btn bm-btn-danger bm-btn-sm" data-del-arvr="${escapeHtml(act.id)}">${icons.trash()}</button>
                </div>
              </div>`;
            })
            .join('')}
        </div>
      `;

      listHost.querySelectorAll<HTMLButtonElement>('[data-preview-arvr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = loadStore().arVrActivities.find((a) => a.id === btn.getAttribute('data-preview-arvr'));
          if (act) openArVrPreviewModal(act);
        });
      });

      listHost.querySelectorAll<HTMLButtonElement>('[data-pub-arvr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-pub-arvr')!;
          const next = btn.getAttribute('data-next') === 'true';
          togglePublishArVrActivity(id, next);
          showToast(next ? 'AR/VR activity published.' : 'AR/VR activity unpublished.', 'success');
          renderArVrTab(host);
        });
      });

      listHost.querySelectorAll<HTMLButtonElement>('[data-edit-arvr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          editingArVrId = btn.getAttribute('data-edit-arvr');
          arVrQuizDraft = [];
          renderArVrTab(host);
        });
      });

      listHost.querySelectorAll<HTMLButtonElement>('[data-del-arvr]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-arvr')!;
          const ok = await confirmDialog({
            title: 'Delete AR/VR Activity?',
            message: 'Students will no longer see this 3D/AR/VR experience.',
            confirmLabel: 'Delete Activity',
            danger: true,
          });
          if (!ok) return;
          deleteArVrActivity(id);
          if (editingArVrId === id) editingArVrId = null;
          showToast('AR/VR activity deleted.', 'success');
          renderArVrTab(host);
        });
      });
    }
  }
}

function renderTeacherWorkspace(): void {
  if (!checkTeacherAccessGate()) return;
  renderNav();
  const host = document.getElementById('teacherMainContent');
  if (!host) return;
  disposeModalViewer();

  switch (activeTab) {
    case 'students':
      renderStudentsTab(host);
      break;
    case 'subjects':
      renderSubjectsTab(host);
      break;
    case 'topics':
      renderTopicsTab(host);
      break;
    case 'assessments':
      renderAssessmentsTab(host);
      break;
    case 'submissions':
      renderSubmissionsTab(host);
      break;
    case 'arvr':
      renderArVrTab(host);
      break;
    default:
      renderOverviewTab(host);
  }
}

function attachPasswordToggles(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('[data-toggle-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-pass');
      if (!targetId) return;
      const inp = container.querySelector<HTMLInputElement>(`#${targetId}`);
      if (!inp) return;
      const isPass = inp.type === 'password';
      inp.type = isPass ? 'text' : 'password';
      btn.innerHTML = isPass ? icons.eyeOff() : icons.eye();
    });
  });
}

function renderOwnerSetupScreen(gateHost: HTMLElement): void {
  gateHost.innerHTML = `
    <div class="bm-modal-backdrop" style="background: var(--bm-canvas); overflow-y: auto; display: flex; align-items: center; justify-content: center; padding: 1.5rem; z-index: 9999;">
      <div class="bm-card" style="max-width: 500px; width: 100%; box-shadow: var(--bm-shadow-lg); border: 1px solid var(--bm-border); padding: 2rem;">
        <div style="display: flex; align-items: center; gap: 0.75rem; margin-bottom: 1.25rem;">
          <div style="width: 44px; height: 44px; border-radius: 10px; background: rgba(30, 64, 175, 0.1); color: var(--bm-accent); display: flex; align-items: center; justify-content: center;">
            ${icons.shield()}
          </div>
          <div>
            <div class="bm-status-info" style="font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.2rem;">Owner Initial Setup</div>
            <h1 style="font-size: 1.35rem; font-weight: 700; line-height: 1.2;">Create Teacher Access Key</h1>
          </div>
        </div>

        <p class="bm-muted" style="font-size: 0.92rem; margin-bottom: 1rem;">
          Set up your private Teacher Access Key to prevent students from accessing curriculum authoring, student profiles, and grading records on this device.
        </p>

        <div class="bm-surface-inset" style="padding: 0.85rem 1rem; border-radius: 8px; margin-bottom: 1.5rem; font-size: 0.82rem; line-height: 1.45; color: var(--bm-ink-muted); border-left: 3px solid var(--bm-accent);">
          <strong>Frontend Protection Notice:</strong> This provides basic client-side access protection for classroom privacy to keep students from navigating into teacher controls. It does not replace cryptographic server-side authentication.
        </div>

        <form id="ownerSetupForm" class="bm-stack" style="gap: 1.15rem;">
          <div id="setupErrorMsg" class="bm-status-danger" style="display: none; padding: 0.6rem 0.8rem; font-size: 0.85rem; border-radius: 6px;"></div>

          <div class="bm-form-group">
            <label class="bm-label" for="newAccessKey">New Teacher Access Key</label>
            <div style="position: relative; display: flex; align-items: center;">
              <input
                type="password"
                id="newAccessKey"
                class="bm-input"
                required
                minlength="4"
                placeholder="Enter access key (min 4 characters)"
                style="padding-right: 2.75rem; width: 100%;"
                autocomplete="new-password"
                autofocus
              />
              <button type="button" class="bm-btn-ghost" data-toggle-pass="newAccessKey" style="position: absolute; right: 0.5rem; background: none; border: none; cursor: pointer; color: var(--bm-ink-subtle); padding: 0.25rem;" title="Show/Hide Key">
                ${icons.eye()}
              </button>
            </div>
            <span class="bm-subtle" style="font-size: 0.78rem;">Choose any combination of letters, numbers, hyphens, or symbols.</span>
          </div>

          <div class="bm-form-group">
            <label class="bm-label" for="confirmAccessKey">Confirm Teacher Access Key</label>
            <div style="position: relative; display: flex; align-items: center;">
              <input
                type="password"
                id="confirmAccessKey"
                class="bm-input"
                required
                minlength="4"
                placeholder="Re-enter access key"
                style="padding-right: 2.75rem; width: 100%;"
                autocomplete="new-password"
              />
              <button type="button" class="bm-btn-ghost" data-toggle-pass="confirmAccessKey" style="position: absolute; right: 0.5rem; background: none; border: none; cursor: pointer; color: var(--bm-ink-subtle); padding: 0.25rem;" title="Show/Hide Key">
                ${icons.eye()}
              </button>
            </div>
          </div>

          <div class="bm-stack" style="gap: 0.65rem; margin-top: 0.5rem;">
            <button type="submit" class="bm-btn bm-btn-primary" style="width: 100%; justify-content: center; padding: 0.65rem 1rem;">
              ${icons.key()} Save Key &amp; Enter Teacher Portal
            </button>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.5rem;">
              <a href="/student.html" class="bm-nav-link" style="font-size: 0.85rem;">Go to Student Portal (No Key Required)</a>
              <a href="/index.html" class="bm-nav-link" style="font-size: 0.85rem;">Home</a>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;

  attachPasswordToggles(gateHost);

  const form = gateHost.querySelector('#ownerSetupForm') as HTMLFormElement;
  const errorBox = gateHost.querySelector('#setupErrorMsg') as HTMLElement;

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = (gateHost.querySelector('#newAccessKey') as HTMLInputElement).value;
    const confirmKey = (gateHost.querySelector('#confirmAccessKey') as HTMLInputElement).value;

    if (key !== confirmKey) {
      errorBox.textContent = 'Teacher Access Keys do not match. Please verify and re-enter.';
      errorBox.style.display = 'block';
      return;
    }

    const res = setupTeacherAccessKey(key);
    if (!res.ok) {
      errorBox.textContent = res.error ?? 'Failed to save access key.';
      errorBox.style.display = 'block';
      return;
    }

    showToast('Teacher Access Key created! Welcome to Teacher Portal.', 'success');
    if (checkTeacherAccessGate()) {
      activeTab = getInitialTab();
      renderTeacherWorkspace();
    }
  });
}

function renderTeacherUnlockScreen(gateHost: HTMLElement): void {
  gateHost.innerHTML = `
    <div class="bm-modal-backdrop" style="background: var(--bm-canvas); overflow-y: auto; display: flex; align-items: center; justify-content: center; padding: 1.5rem; z-index: 9999;">
      <div class="bm-card" style="max-width: 460px; width: 100%; box-shadow: var(--bm-shadow-lg); border: 1px solid var(--bm-border); padding: 2rem;">
        <div style="display: flex; align-items: center; gap: 0.75rem; margin-bottom: 1.25rem;">
          <div style="width: 44px; height: 44px; border-radius: 10px; background: rgba(30, 64, 175, 0.1); color: var(--bm-accent); display: flex; align-items: center; justify-content: center;">
            ${icons.lock()}
          </div>
          <div>
            <div class="bm-status-info" style="font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.2rem;">Protected Area</div>
            <h1 style="font-size: 1.35rem; font-weight: 700; line-height: 1.2;">Teacher Access Key Required</h1>
          </div>
        </div>

        <p class="bm-muted" style="font-size: 0.92rem; margin-bottom: 1.25rem;">
          Enter your Teacher Access Key to manage curriculum chapters, student profiles, cognitive assessments, and report cards.
        </p>

        <form id="unlockTeacherForm" class="bm-stack" style="gap: 1.15rem;">
          <div id="unlockErrorMsg" class="bm-status-danger" style="display: none; padding: 0.6rem 0.8rem; font-size: 0.85rem; border-radius: 6px;"></div>

          <div class="bm-form-group">
            <label class="bm-label" for="enteredAccessKey">Teacher Access Key</label>
            <div style="position: relative; display: flex; align-items: center;">
              <input
                type="password"
                id="enteredAccessKey"
                class="bm-input"
                required
                placeholder="Enter your access key"
                style="padding-right: 2.75rem; width: 100%;"
                autocomplete="current-password"
                autofocus
              />
              <button type="button" class="bm-btn-ghost" data-toggle-pass="enteredAccessKey" style="position: absolute; right: 0.5rem; background: none; border: none; cursor: pointer; color: var(--bm-ink-subtle); padding: 0.25rem;" title="Show/Hide Key">
                ${icons.eye()}
              </button>
            </div>
          </div>

          <div class="bm-stack" style="gap: 0.65rem; margin-top: 0.5rem;">
            <button type="submit" class="bm-btn bm-btn-primary" style="width: 100%; justify-content: center; padding: 0.65rem 1rem;">
              ${icons.unlock()} Unlock Teacher Portal
            </button>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.5rem;">
              <a href="/student.html" class="bm-nav-link" style="font-size: 0.85rem;">Switch to Student Portal (No Key Needed)</a>
              <a href="/index.html" class="bm-nav-link" style="font-size: 0.85rem;">Return Home</a>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;

  attachPasswordToggles(gateHost);

  const form = gateHost.querySelector('#unlockTeacherForm') as HTMLFormElement;
  const errorBox = gateHost.querySelector('#unlockErrorMsg') as HTMLElement;
  const input = gateHost.querySelector('#enteredAccessKey') as HTMLInputElement;

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const entered = input.value;
    if (!verifyTeacherAccessKey(entered)) {
      errorBox.textContent = 'Incorrect Teacher Access Key. Please try again.';
      errorBox.style.display = 'block';
      input.value = '';
      input.focus();
      return;
    }

    setTeacherSessionUnlocked(true);
    showToast('Teacher Portal unlocked.', 'success');
    if (checkTeacherAccessGate()) {
      activeTab = getInitialTab();
      renderTeacherWorkspace();
    }
  });
}

function checkTeacherAccessGate(): boolean {
  const gateHost = document.getElementById('teacherGateHost');
  const appShell = document.getElementById('teacherAppShell');

  if (!isTeacherKeyConfigured()) {
    if (appShell) appShell.style.display = 'none';
    if (gateHost) renderOwnerSetupScreen(gateHost);
    return false;
  }

  if (!isTeacherSessionUnlocked()) {
    if (appShell) appShell.style.display = 'none';
    if (gateHost) renderTeacherUnlockScreen(gateHost);
    return false;
  }

  if (gateHost) gateHost.innerHTML = '';
  if (appShell) appShell.style.display = 'flex';
  return true;
}

function openChangeKeyModal(): void {
  const host = document.getElementById('teacherModalHost');
  if (!host) return;

  host.innerHTML = `
    <div class="bm-modal-backdrop" id="changeKeyModalBackdrop" role="dialog" aria-modal="true">
      <div class="bm-modal-dialog" style="max-width: 480px;">
        <div class="bm-row-between" style="margin-bottom: 1rem;">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <span style="color: var(--bm-accent);">${icons.key()}</span>
            <h3 style="font-size: 1.15rem; font-weight: 700;">Change Teacher Access Key</h3>
          </div>
          <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="closeChangeKeyModalBtn">Close</button>
        </div>

        <p class="bm-muted" style="font-size: 0.88rem; margin-bottom: 1.15rem;">
          Verify your current key first, then enter a new Teacher Access Key.
        </p>

        <form id="changeKeyForm" class="bm-stack" style="gap: 1rem;">
          <div id="changeKeyErrorMsg" class="bm-status-danger" style="display: none; padding: 0.6rem 0.8rem; font-size: 0.85rem; border-radius: 6px;"></div>

          <div class="bm-form-group">
            <label class="bm-label" for="currentKeyInput">Current Teacher Access Key</label>
            <div style="position: relative; display: flex; align-items: center;">
              <input
                type="password"
                id="currentKeyInput"
                class="bm-input"
                required
                placeholder="Enter current key"
                style="padding-right: 2.75rem; width: 100%;"
                autocomplete="current-password"
                autofocus
              />
              <button type="button" class="bm-btn-ghost" data-toggle-pass="currentKeyInput" style="position: absolute; right: 0.5rem; background: none; border: none; cursor: pointer; color: var(--bm-ink-subtle); padding: 0.25rem;">
                ${icons.eye()}
              </button>
            </div>
          </div>

          <div class="bm-form-group">
            <label class="bm-label" for="newKeyInput">New Teacher Access Key</label>
            <div style="position: relative; display: flex; align-items: center;">
              <input
                type="password"
                id="newKeyInput"
                class="bm-input"
                required
                minlength="4"
                placeholder="Enter new key (minimum 4 characters)"
                style="padding-right: 2.75rem; width: 100%;"
                autocomplete="new-password"
              />
              <button type="button" class="bm-btn-ghost" data-toggle-pass="newKeyInput" style="position: absolute; right: 0.5rem; background: none; border: none; cursor: pointer; color: var(--bm-ink-subtle); padding: 0.25rem;">
                ${icons.eye()}
              </button>
            </div>
          </div>

          <div class="bm-form-group">
            <label class="bm-label" for="confirmNewKeyInput">Confirm New Access Key</label>
            <div style="position: relative; display: flex; align-items: center;">
              <input
                type="password"
                id="confirmNewKeyInput"
                class="bm-input"
                required
                minlength="4"
                placeholder="Re-enter new key to confirm"
                style="padding-right: 2.75rem; width: 100%;"
                autocomplete="new-password"
              />
              <button type="button" class="bm-btn-ghost" data-toggle-pass="confirmNewKeyInput" style="position: absolute; right: 0.5rem; background: none; border: none; cursor: pointer; color: var(--bm-ink-subtle); padding: 0.25rem;">
                ${icons.eye()}
              </button>
            </div>
          </div>

          <div class="bm-row-actions" style="justify-content: flex-end; margin-top: 0.5rem;">
            <button type="button" class="bm-btn bm-btn-secondary" id="cancelChangeKeyBtn">Cancel</button>
            <button type="submit" class="bm-btn bm-btn-primary">Update Access Key</button>
          </div>
        </form>
      </div>
    </div>
  `;

  attachPasswordToggles(host);

  const closeModal = () => {
    host.innerHTML = '';
  };

  host.querySelector('#closeChangeKeyModalBtn')?.addEventListener('click', closeModal);
  host.querySelector('#cancelChangeKeyBtn')?.addEventListener('click', closeModal);

  const form = host.querySelector('#changeKeyForm') as HTMLFormElement;
  const errorBox = host.querySelector('#changeKeyErrorMsg') as HTMLElement;

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const current = (host.querySelector('#currentKeyInput') as HTMLInputElement).value;
    const nextKey = (host.querySelector('#newKeyInput') as HTMLInputElement).value;
    const confirmNext = (host.querySelector('#confirmNewKeyInput') as HTMLInputElement).value;

    if (nextKey !== confirmNext) {
      errorBox.textContent = 'New Teacher Access Keys do not match.';
      errorBox.style.display = 'block';
      return;
    }

    const res = changeTeacherAccessKey(current, nextKey);
    if (!res.ok) {
      errorBox.textContent = res.error ?? 'Failed to update access key.';
      errorBox.style.display = 'block';
      return;
    }

    closeModal();
    showToast('Teacher Access Key updated successfully.', 'success');
  });
}

function initTeacherPortal(): void {
  // Wire topbar and sidebar buttons
  document.getElementById('teacherChangeKeyBtn')?.addEventListener('click', () => {
    openChangeKeyModal();
  });
  document.getElementById('teacherSidebarChangeKeyBtn')?.addEventListener('click', () => {
    openChangeKeyModal();
  });

  const handleLock = () => {
    setTeacherSessionUnlocked(false);
    showToast('Teacher Portal session locked.', 'info');
    checkTeacherAccessGate();
  };

  document.getElementById('teacherLockPortalBtn')?.addEventListener('click', handleLock);
  document.getElementById('teacherSidebarLockBtn')?.addEventListener('click', handleLock);

  document.getElementById('teacherResetDemoBtn')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Reset Curriculum to Initial State?',
      message:
        'This restores the default curriculum subjects, topics, learning materials, cognitive assessment templates, and AR/VR modules, and clears enrolled students and submissions.',
      confirmLabel: 'Reset Curriculum',
      danger: true,
    });
    if (!ok) return;
    resetStoreToDefaults();
    editingStudentId = null;
    editingSubjectId = null;
    editingTopicId = null;
    editingMaterialId = null;
    editingAssessmentId = null;
    editingQuestionId = null;
    editingArVrId = null;
    arVrQuizDraft = [];
    showToast('Curriculum templates restored (no demo student accounts).', 'success');
    renderTeacherWorkspace();
  });

  if (checkTeacherAccessGate()) {
    activeTab = getInitialTab();
    renderTeacherWorkspace();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTeacherPortal);
} else {
  initTeacherPortal();
}
