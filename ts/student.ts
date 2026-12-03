import { renderRadarChart, renderTrendLineChart } from './charts.ts';
import {
  AR_VR_SCENE_LABELS,
  COGNITIVE_SKILL_LABELS,
  type ArVrActivity,
  type StudentProfile,
} from './models.ts';
import { downloadSubmissionPdf } from './pdfExport.ts';
import {
  buildResultTransferPackage,
  completeArVrLesson,
  downloadJsonFile,
  getActiveStudent,
  getArVrProgressForStudent,
  getLatestSubmissionForTest,
  getStudentSkillSummary,
  importAssignmentPackage,
  isAssignmentImportedForStudent,
  listAssessmentsForStudent,
  listSubmissions,
  loadStore,
  recordArVrLaunch,
  setActiveStudentId,
  updateStudent,
} from './storage.ts';
import { escapeHtml, formatDateTime, formatDuration, icons, showToast } from './ui.ts';
import { mountNative3DViewer, type SpatialViewerController } from './webglXr.ts';

function exportStudentSubmissionJson(submissionId: string): void {
  const res = buildResultTransferPackage(submissionId);
  if (!res.ok) {
    showToast(res.error, 'error');
    return;
  }
  downloadJsonFile(res.filename, res.data);
  showToast(`Exported result JSON for ${res.data.assignmentTitle}.`, 'success');
}

function triggerStudentAssignmentImport(studentRecordId: string, onImported: () => void): void {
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
      const res = importAssignmentPackage(text, studentRecordId);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      showToast(`Imported assignment "${res.title}" into your dashboard.`, 'success');
      onImported();
    } catch {
      showToast('Unable to read the selected JSON file.', 'error');
    }
  });

  input.click();
}

type StudentTab = 'overview' | 'curriculum' | 'arvr' | 'history';

const NAV_ITEMS: { key: StudentTab; label: string; icon: () => string }[] = [
  { key: 'overview', label: 'Dashboard & Skills', icon: icons.dashboard },
  { key: 'curriculum', label: 'Materials & Tests', icon: icons.book },
  { key: 'arvr', label: 'AR & VR Lab', icon: icons.cube },
  { key: 'history', label: 'History & Reports', icon: icons.award },
];

let activeTab: StudentTab = 'overview';
let editingProfile = false;
let activeArVrViewer: SpatialViewerController | null = null;
let activeArVrId: string | null = null;

function disposeActiveArVrViewer(): void {
  if (activeArVrViewer) {
    activeArVrViewer.dispose();
    activeArVrViewer = null;
  }
}

function getInitialTab(): StudentTab {
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param && NAV_ITEMS.some((n) => n.key === param)) {
    return param as StudentTab;
  }
  return 'overview';
}

function renderNav(activeStudent: StudentProfile | null): void {
  const sidebar = document.getElementById('studentSidebarNav');
  const mobile = document.getElementById('studentMobileTabs');
  const breadcrumb = document.getElementById('studentBreadcrumb');
  const topName = document.getElementById('topbarStudentName');
  const switchBtn = document.getElementById('topbarSwitchStudentBtn');

  if (topName) {
    topName.textContent = activeStudent
      ? `${activeStudent.fullName} · ${activeStudent.studentId}`
      : 'Select Student Profile';
  }
  if (switchBtn) {
    switchBtn.classList.toggle('hidden', !activeStudent);
  }

  const current = NAV_ITEMS.find((n) => n.key === activeTab);
  if (breadcrumb) {
    breadcrumb.textContent = activeStudent ? (current?.label ?? 'Dashboard') : 'Profile Selection';
  }

  if (sidebar) {
    sidebar.innerHTML = NAV_ITEMS.map(
      (item) => `
      <button type="button" class="bm-sidebar-btn ${activeStudent && item.key === activeTab ? 'active' : ''}" data-student-tab="${item.key}" ${!activeStudent ? 'disabled' : ''}>
        ${item.icon()}
        <span>${escapeHtml(item.label)}</span>
      </button>`
    ).join('');
  }

  if (mobile) {
    mobile.innerHTML = NAV_ITEMS.map(
      (item) => `
      <button type="button" class="bm-segmented-btn ${activeStudent && item.key === activeTab ? 'active' : ''}" data-student-tab="${item.key}" ${!activeStudent ? 'disabled' : ''}>
        ${escapeHtml(item.label)}
      </button>`
    ).join('');
  }

  document.querySelectorAll<HTMLButtonElement>('[data-student-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!getActiveStudent()) return;
      activeTab = btn.getAttribute('data-student-tab') as StudentTab;
      activeArVrId = null;
      renderStudentWorkspace();
    });
  });
}

// ===========================================================================
// 0. PASSWORDLESS STUDENT PROFILE SELECTOR (NO LOGIN / NO PASSWORD)
// ===========================================================================
function renderStudentSelectorScreen(host: HTMLElement): void {
  const store = loadStore();
  const students = [...store.students].sort((a, b) => a.fullName.localeCompare(b.fullName));

  if (students.length === 0) {
    host.innerHTML = `
      <div class="bm-card bm-stack" style="max-width: 680px; margin: 2rem auto; text-align: center; gap: 1rem;">
        <div class="bm-role-icon-box" style="margin: 0 auto;">${icons.users()}</div>
        <h1 style="font-size: 1.55rem; font-weight: 700;">No Student Profiles Available Yet</h1>
        <p class="bm-muted" style="font-size: 0.96rem;">
          All hardcoded demo student accounts have been removed. Add student profiles in the Teacher Portal first—each student receives a unique Student ID and can open their dashboard directly with one click.
        </p>
        <div class="bm-row-actions" style="justify-content: center;">
          <a href="/teacher.html?tab=students" class="bm-btn bm-btn-primary">Add Students in Teacher Portal</a>
          <a href="/index.html" class="bm-btn bm-btn-secondary">Back to Home</a>
        </div>
      </div>
    `;
    return;
  }

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem; max-width: 980px; margin: 0 auto;">
      <div class="bm-row-between">
        <div>
          <h1 style="font-size: 1.65rem; font-weight: 700;">Select Your Student Profile</h1>
          <p class="bm-muted" style="font-size: 0.94rem;">Choose your profile below to access assigned cognitive assessments, learning materials, AR/VR labs, and performance reports. No login or password required.</p>
        </div>
        <input class="bm-input" id="profileSelectorSearch" placeholder="Search by name or Student ID..." style="max-width: 260px;" />
      </div>

      <div id="profileSelectorGrid" class="bm-grid-2"></div>
    </div>
  `;

  const renderCards = (query = '') => {
    const q = query.trim().toLowerCase();
    const filtered = students.filter(
      (stu) =>
        !q ||
        stu.fullName.toLowerCase().includes(q) ||
        stu.studentId.toLowerCase().includes(q) ||
        stu.gradeOrCourse.toLowerCase().includes(q)
    );
    const grid = document.getElementById('profileSelectorGrid');
    if (!grid) return;

    if (filtered.length === 0) {
      grid.innerHTML = '<div class="bm-empty-state" style="grid-column: 1 / -1;">No enrolled student matches your search.</div>';
      return;
    }

    grid.innerHTML = filtered
      .map((stu) => {
        const assignedCount = listAssessmentsForStudent(stu.id).length;
        const doneCount = listSubmissions(stu.id).length;
        return `
        <div class="bm-card bm-stack" style="gap: 0.9rem; justify-content: space-between;">
          <div class="bm-stack" style="gap: 0.3rem; width: 100%;">
            <h2 style="font-size: 1.15rem; font-weight: 700;">${escapeHtml(stu.fullName)}</h2>
            <div class="bm-meta-line">
              <span class="bm-mono">${escapeHtml(stu.studentId)}</span>
              <span class="bm-meta-sep">·</span>
              <span>${escapeHtml(stu.gradeOrCourse)}</span>
            </div>
            <div class="bm-subtle" style="font-size: 0.82rem;">${escapeHtml(stu.institution)}</div>
          </div>
          <div class="bm-row-between" style="padding-top: 0.75rem; border-top: 1px solid var(--bm-border);">
            <span class="bm-subtle bm-mono" style="font-size: 0.82rem;">${assignedCount} assigned · ${doneCount} completed</span>
            <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-select-stu="${escapeHtml(stu.id)}">Select Profile</button>
          </div>
        </div>`;
      })
      .join('');

    grid.querySelectorAll<HTMLButtonElement>('[data-select-stu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-select-stu')!;
        const res = setActiveStudentId(sid);
        if (!res.ok) {
          showToast(res.error, 'error');
          return;
        }
        editingProfile = false;
        showToast(`Active student profile: ${res.student?.fullName ?? ''}`, 'success');
        renderStudentWorkspace();
      });
    });
  };

  renderCards();
  document.getElementById('profileSelectorSearch')?.addEventListener('input', (e) => {
    renderCards((e.target as HTMLInputElement).value);
  });
}

// ===========================================================================
// 1. OVERVIEW, COGNITIVE SKILL PROFILE & ASSIGNED TESTS TAB
// ===========================================================================
function renderOverviewTab(host: HTMLElement, p: StudentProfile): void {
  const store = loadStore();
  const assignedTests = listAssessmentsForStudent(p.id);
  const publishedArVr = store.arVrActivities.filter((a) => a.published);
  const arVrProg = getArVrProgressForStudent(p.id);
  const completedArVrCount = publishedArVr.filter((a) => arVrProg[a.id]?.completed).length;

  const mySubs = listSubmissions(p.id);
  const avgPct =
    mySubs.length > 0
      ? Math.round(mySubs.reduce((sum, s) => sum + s.percentage, 0) / mySubs.length)
      : 0;
  const skillSummary = getStudentSkillSummary(p.id);

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div class="bm-card">
        <div class="bm-row-between" style="align-items: flex-start; gap: 1rem;">
          <div>
            <h1 style="font-size: 1.45rem; font-weight: 700;">Welcome, ${escapeHtml(p.fullName)}</h1>
            <div class="bm-meta-line" style="margin-top: 0.3rem;">
              <span class="bm-mono">${escapeHtml(p.studentId)}</span>
              <span class="bm-meta-sep">·</span>
              <span>${escapeHtml(p.gradeOrCourse)}</span>
              <span class="bm-meta-sep">·</span>
              <span>${escapeHtml(p.institution)}</span>
            </div>
            <p class="bm-muted" style="font-size: 0.88rem; margin-top: 0.4rem;">${escapeHtml(p.bio || 'Cognitive assessment & interactive learning workspace.')}</p>
          </div>
          <div class="bm-row-actions">
            <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="switchStudentInlineBtn">Switch Profile</button>
            <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="toggleEditProfileBtn">
              ${editingProfile ? 'Close Editor' : `${icons.edit()} Edit Details`}
            </button>
            <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-jump-student="curriculum">Materials &amp; Tests</button>
          </div>
        </div>

        ${
          editingProfile
            ? `
          <hr class="bm-divider" />
          <form id="studentProfileForm" class="bm-stack" style="gap: 0.85rem;">
            <div class="bm-grid-3" style="gap: 0.75rem;">
              <div class="bm-field">
                <label class="bm-label" for="profFullName">Full Name</label>
                <input class="bm-input" id="profFullName" required value="${escapeHtml(p.fullName)}" />
              </div>
              <div class="bm-field">
                <label class="bm-label" for="profStudentId">Unique Student ID (Teacher Assigned)</label>
                <input class="bm-input bm-mono" id="profStudentId" required value="${escapeHtml(p.studentId)}" />
              </div>
              <div class="bm-field">
                <label class="bm-label" for="profCourse">Class / Course</label>
                <input class="bm-input" id="profCourse" required value="${escapeHtml(p.gradeOrCourse)}" />
              </div>
            </div>
            <div class="bm-grid-2" style="gap: 0.75rem;">
              <div class="bm-field">
                <label class="bm-label" for="profEmail">Email Address</label>
                <input class="bm-input" type="email" id="profEmail" value="${escapeHtml(p.email)}" />
              </div>
              <div class="bm-field">
                <label class="bm-label" for="profInstitution">School / Institution</label>
                <input class="bm-input" id="profInstitution" value="${escapeHtml(p.institution)}" />
              </div>
            </div>
            <div class="bm-field">
              <label class="bm-label" for="profBio">Learning Focus / Bio</label>
              <input class="bm-input" id="profBio" value="${escapeHtml(p.bio)}" />
            </div>
            <div class="bm-row-actions">
              <button type="submit" class="bm-btn bm-btn-primary bm-btn-sm">Save Profile Details</button>
            </div>
          </form>`
            : ''
        }
      </div>

      <div class="bm-grid-4">
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Assigned Tests</div>
          <div class="bm-metric-value bm-mono">${assignedTests.length}</div>
          <div class="bm-meta-line"><span>Published &amp; assigned to you</span></div>
        </div>
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Completed Tests</div>
          <div class="bm-metric-value bm-mono">${mySubs.length}</div>
          <div class="bm-meta-line"><span>Report cards saved</span></div>
        </div>
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">Average Percentage</div>
          <div class="bm-metric-value bm-mono">${mySubs.length ? `${avgPct}%` : '—'}</div>
          <div class="bm-meta-line"><span>Across your submissions</span></div>
        </div>
        <div class="bm-card-compact">
          <div class="bm-subtle" style="font-size: 0.82rem;">AR &amp; VR Lessons</div>
          <div class="bm-metric-value bm-mono">${completedArVrCount} / ${publishedArVr.length}</div>
          <div class="bm-meta-line"><span>Interactive spatial modules</span></div>
        </div>
      </div>

      <div class="bm-grid-2">
        <div class="bm-card">
          <h2 style="font-size: 1.1rem; font-weight: 700; margin-bottom: 0.25rem;">Assessment Score Progression</h2>
          <p class="bm-subtle" style="font-size: 0.84rem; margin-bottom: 0.85rem;">Percentage trend across your completed attempts</p>
          <div id="studentTrendChart"></div>
        </div>
        <div class="bm-card">
          <h2 style="font-size: 1.1rem; font-weight: 700; margin-bottom: 0.25rem;">7-Domain Cognitive Skill Profile</h2>
          <p class="bm-subtle" style="font-size: 0.84rem; margin-bottom: 0.85rem;">Accuracy across all seven cognitive intelligence skills</p>
          <div id="studentSkillRadarChart"></div>
        </div>
      </div>

      <div class="bm-card bm-stack" style="gap: 0.85rem;">
        <div>
          <h2 style="font-size: 1.1rem; font-weight: 700;">Skill-Wise Cognitive Score Breakdown</h2>
          <p class="bm-subtle" style="font-size: 0.84rem;">Scores calculated automatically across Logical Reasoning, Memory, Analytical Thinking, Numerical Ability, Attention, Pattern Recognition, and Problem-Solving.</p>
        </div>
        <div class="bm-grid-2" style="gap: 0.75rem;">
          ${skillSummary
            .map(
              (sk) => `
            <div class="bm-surface-inset" style="padding: 0.75rem 0.95rem;">
              <div class="bm-row-between" style="margin-bottom: 0.35rem;">
                <span style="font-weight: 600; font-size: 0.9rem;">${escapeHtml(sk.label)}</span>
                <span class="bm-mono" style="font-size: 0.84rem; font-weight: 700;">
                  ${sk.maxMarks > 0 ? `${sk.percentage}% (${sk.earnedMarks}/${sk.maxMarks})` : 'Not Tested Yet'}
                </span>
              </div>
              <div style="height: 7px; background: var(--bm-border); border-radius: 99px; overflow: hidden;">
                <div style="height: 100%; width: ${sk.maxMarks > 0 ? sk.percentage : 0}%; background: var(--bm-accent);"></div>
              </div>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="bm-card">
        <div class="bm-row-between" style="margin-bottom: 1rem;">
          <div>
            <h2 style="font-size: 1.1rem; font-weight: 700;">Assigned Cognitive Assessments</h2>
            <p class="bm-subtle" style="font-size: 0.84rem;">Published and imported assessments assigned to ${escapeHtml(p.fullName)}</p>
          </div>
          <div class="bm-row-actions">
            <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" id="overviewImportAssignmentBtn">${icons.upload()} Import Assignment</button>
            <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-jump-student="curriculum">All Materials &amp; Tests</button>
          </div>
        </div>
        ${
          assignedTests.length === 0
            ? '<div class="bm-empty-state">No assessments are currently published or assigned to your profile. Use Import Assignment above to load a teacher assignment JSON file.</div>'
            : `<div class="bm-grid-2">
                ${assignedTests
                  .slice(0, 6)
                  .map((asm) => {
                    const sub = store.subjects.find((s) => s.id === asm.subjectId);
                    const top = store.topics.find((t) => t.id === asm.topicId);
                    const prev = getLatestSubmissionForTest(asm.id, p.id);
                    const isImported = isAssignmentImportedForStudent(asm.id, p.id);
                    return `
                    <div class="bm-card-compact bm-stack" style="gap: 0.65rem; justify-content: space-between;">
                      <div>
                        <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
                          <span class="bm-status-info">${escapeHtml(COGNITIVE_SKILL_LABELS[asm.cognitiveSkill])}</span>
                          ${isImported ? '<span class="bm-meta-sep">·</span><span class="bm-status-good">Imported JSON</span>' : ''}
                          <span class="bm-meta-sep">·</span>
                          <span>${escapeHtml(sub?.name ?? 'Subject')} / ${escapeHtml(top?.name ?? 'Topic')}</span>
                        </div>
                        <h3 style="font-size: 1.05rem; font-weight: 700;">${escapeHtml(asm.title)}</h3>
                        <div class="bm-meta-line" style="margin-top: 0.25rem;">
                          <span class="bm-mono">${asm.durationMinutes} min</span>
                          <span class="bm-meta-sep">·</span>
                          <span class="bm-mono">${asm.totalMarks} marks</span>
                          <span class="bm-meta-sep">·</span>
                          <span>${asm.questions.length} Questions</span>
                        </div>
                      </div>
                      <div class="bm-row-between">
                        ${
                          prev
                            ? `<span class="bm-status-good bm-mono" style="font-size: 0.82rem;">Last: ${prev.percentage}%</span>`
                            : '<span class="bm-status-info" style="font-size: 0.82rem;">Ready to Start</span>'
                        }
                        <div class="bm-row-actions">
                          ${
                            prev
                              ? `<a href="/report.html?submissionId=${encodeURIComponent(prev.id)}&from=student" class="bm-btn bm-btn-secondary bm-btn-sm">Report Card</a>
                                 <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-export-result="${escapeHtml(prev.id)}">${icons.download()} Export Result</button>`
                              : ''
                          }
                          <a href="/assessment.html?testId=${encodeURIComponent(asm.id)}${prev ? '&retake=1' : ''}" class="bm-btn bm-btn-primary bm-btn-sm">${prev ? 'Retake Test' : 'Start Test'}</a>
                        </div>
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>
    </div>
  `;

  document.getElementById('switchStudentInlineBtn')?.addEventListener('click', () => {
    setActiveStudentId(null);
    editingProfile = false;
    renderStudentWorkspace();
  });

  document.getElementById('toggleEditProfileBtn')?.addEventListener('click', () => {
    editingProfile = !editingProfile;
    renderOverviewTab(host, p);
  });

  document.getElementById('studentProfileForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = updateStudent(p.id, {
      studentId: (document.getElementById('profStudentId') as HTMLInputElement).value,
      fullName: (document.getElementById('profFullName') as HTMLInputElement).value,
      gradeOrCourse: (document.getElementById('profCourse') as HTMLInputElement).value,
      email: (document.getElementById('profEmail') as HTMLInputElement).value,
      institution: (document.getElementById('profInstitution') as HTMLInputElement).value,
      bio: (document.getElementById('profBio') as HTMLInputElement).value,
    });
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    editingProfile = false;
    showToast('Student details updated.', 'success');
    renderStudentWorkspace();
  });

  document.getElementById('overviewImportAssignmentBtn')?.addEventListener('click', () => {
    triggerStudentAssignmentImport(p.id, () => renderStudentWorkspace());
  });

  host.querySelectorAll<HTMLButtonElement>('[data-export-result]').forEach((btn) => {
    btn.addEventListener('click', () => {
      exportStudentSubmissionJson(btn.getAttribute('data-export-result')!);
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-jump-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.getAttribute('data-jump-student') as StudentTab;
      renderStudentWorkspace();
    });
  });

  const chrono = [...mySubs].reverse();
  renderTrendLineChart(
    document.getElementById('studentTrendChart'),
    chrono.map((s, idx) => ({ label: `#${idx + 1} ${s.assessmentTitle}`, value: s.percentage }))
  );

  renderRadarChart(
    document.getElementById('studentSkillRadarChart'),
    skillSummary.map((sk) => ({ label: sk.label, value: sk.percentage }))
  );
}

// ===========================================================================
// 2. SUBJECTS, LEARNING MATERIALS & ASSIGNED TESTS TAB
// ===========================================================================
function renderCurriculumTab(host: HTMLElement, p: StudentProfile): void {
  const store = loadStore();
  const assignedTests = listAssessmentsForStudent(p.id);

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.75rem;">
      <div class="bm-row-between">
        <div>
          <h1 style="font-size: 1.65rem; font-weight: 700;">Subjects, Learning Materials &amp; Assigned Tests</h1>
          <p class="bm-muted" style="font-size: 0.94rem;">Review teacher-published study materials and start any timed cognitive assessment assigned to ${escapeHtml(p.fullName)}.</p>
        </div>
        <div class="bm-row-actions">
          <input class="bm-input" id="studentCurrSearch" placeholder="Search materials, topics, or tests..." style="width: 240px;" />
          <select class="bm-select" id="studentCurrSubjectFilter" style="width: 210px;">
            <option value="all">All Subjects</option>
            ${store.subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="bm-stack" style="gap: 0.75rem;">
        <div class="bm-row-between">
          <h2 style="font-size: 1.2rem; font-weight: 700;">Assigned Cognitive Assessments (${assignedTests.length})</h2>
          <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" id="currImportAssignmentBtn">${icons.upload()} Import Assignment</button>
        </div>
        <div id="publishedTestsGridHost"></div>
      </div>

      <div class="bm-stack" style="gap: 0.75rem;">
        <h2 style="font-size: 1.2rem; font-weight: 700;">Learning Materials &amp; Study Guides (${store.learningMaterials.length})</h2>
        <div id="studentMaterialsGridHost"></div>
      </div>

      <div class="bm-stack" style="gap: 0.75rem;">
        <h2 style="font-size: 1.2rem; font-weight: 700;">Available Subjects &amp; Topics (${store.subjects.length})</h2>
        <div id="studentSubjectsGridHost"></div>
      </div>
    </div>
  `;

  document.getElementById('currImportAssignmentBtn')?.addEventListener('click', () => {
    triggerStudentAssignmentImport(p.id, () => renderCurriculumTab(host, p));
  });

  const renderFiltered = () => {
    const s = loadStore();
    const q = ((document.getElementById('studentCurrSearch') as HTMLInputElement)?.value ?? '').trim().toLowerCase();
    const subFilter = (document.getElementById('studentCurrSubjectFilter') as HTMLSelectElement)?.value ?? 'all';

    // 1. Assigned & Published Tests ONLY
    const filteredTests = listAssessmentsForStudent(p.id).filter((asm) => {
      const matchSub = subFilter === 'all' || asm.subjectId === subFilter;
      const subName = s.subjects.find((x) => x.id === asm.subjectId)?.name.toLowerCase() ?? '';
      const topName = s.topics.find((x) => x.id === asm.topicId)?.name.toLowerCase() ?? '';
      const skillName = COGNITIVE_SKILL_LABELS[asm.cognitiveSkill].toLowerCase();
      const matchQ =
        !q ||
        asm.title.toLowerCase().includes(q) ||
        asm.description.toLowerCase().includes(q) ||
        subName.includes(q) ||
        topName.includes(q) ||
        skillName.includes(q);
      return matchSub && matchQ;
    });

    const testsHost = document.getElementById('publishedTestsGridHost');
    if (testsHost) {
      if (filteredTests.length === 0) {
        testsHost.innerHTML =
          '<div class="bm-empty-state">No published assessments assigned to your profile match this filter.</div>';
      } else {
        testsHost.innerHTML = `<div class="bm-grid-2">
          ${filteredTests
            .map((asm) => {
              const sub = s.subjects.find((x) => x.id === asm.subjectId);
              const top = s.topics.find((x) => x.id === asm.topicId);
              const prev = getLatestSubmissionForTest(asm.id, p.id);
              const isImported = isAssignmentImportedForStudent(asm.id, p.id);
              return `
              <div class="bm-card bm-stack" style="gap: 0.85rem; justify-content: space-between;">
                <div>
                  <div class="bm-meta-line" style="margin-bottom: 0.3rem;">
                    <span class="bm-status-info">${escapeHtml(COGNITIVE_SKILL_LABELS[asm.cognitiveSkill])}</span>
                    ${isImported ? '<span class="bm-meta-sep">·</span><span class="bm-status-good">Imported JSON</span>' : ''}
                    <span class="bm-meta-sep">·</span>
                    <span>${escapeHtml(sub?.name ?? 'Subject')}</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${escapeHtml(top?.name ?? 'Topic')}</span>
                  </div>
                  <h3 style="font-size: 1.12rem; font-weight: 700; margin-bottom: 0.35rem;">${escapeHtml(asm.title)}</h3>
                  <p class="bm-muted" style="font-size: 0.88rem; margin-bottom: 0.6rem;">${escapeHtml(asm.description)}</p>
                  <div class="bm-meta-line">
                    <span class="bm-mono">${asm.durationMinutes} min timer</span>
                    <span class="bm-meta-sep">·</span>
                    <span class="bm-mono">${asm.totalMarks} total marks</span>
                    <span class="bm-meta-sep">·</span>
                    <span class="bm-mono">${asm.questions.length} Questions</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${asm.assignmentScope === 'selected' ? 'Assigned Individually' : 'Cohort-Wide'}</span>
                  </div>
                </div>
                <div class="bm-row-between" style="padding-top: 0.75rem; border-top: 1px solid var(--bm-border);">
                  ${
                    prev
                      ? `<span class="bm-mono bm-status-good" style="font-size: 0.84rem;">Latest: ${prev.obtainedMarks}/${prev.totalMarks} (${prev.percentage}%)</span>`
                      : '<span class="bm-subtle" style="font-size: 0.84rem;">Not yet attempted</span>'
                  }
                  <div class="bm-row-actions">
                    ${
                      prev
                        ? `<a href="/report.html?submissionId=${encodeURIComponent(prev.id)}&from=student" class="bm-btn bm-btn-secondary bm-btn-sm">Report Card</a>
                           <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-curr-export-res="${escapeHtml(prev.id)}">${icons.download()} Export Result</button>`
                        : ''
                    }
                    <a href="/assessment.html?testId=${encodeURIComponent(asm.id)}${prev ? '&retake=1' : ''}" class="bm-btn bm-btn-primary bm-btn-sm">${prev ? 'Retake Test' : 'Start Test'}</a>
                  </div>
                </div>
              </div>`;
            })
            .join('')}
        </div>`;

        testsHost.querySelectorAll<HTMLButtonElement>('[data-curr-export-res]').forEach((btn) => {
          btn.addEventListener('click', () => {
            exportStudentSubmissionJson(btn.getAttribute('data-curr-export-res')!);
          });
        });
      }
    }

    // 2. Learning Materials
    const filteredMats = s.learningMaterials.filter((m) => {
      const matchSub = subFilter === 'all' || m.subjectId === subFilter;
      const subName = s.subjects.find((x) => x.id === m.subjectId)?.name.toLowerCase() ?? '';
      const topName = s.topics.find((x) => x.id === m.topicId)?.name.toLowerCase() ?? '';
      const matchQ =
        !q ||
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        subName.includes(q) ||
        topName.includes(q) ||
        m.subtopic.toLowerCase().includes(q);
      return matchSub && matchQ;
    });

    const matHost = document.getElementById('studentMaterialsGridHost');
    if (matHost) {
      if (filteredMats.length === 0) {
        matHost.innerHTML = '<div class="bm-empty-state">No learning materials match your filter yet.</div>';
      } else {
        matHost.innerHTML = `<div class="bm-grid-2">
          ${filteredMats
            .map((m) => {
              const sub = s.subjects.find((x) => x.id === m.subjectId);
              const top = s.topics.find((x) => x.id === m.topicId);
              return `
              <div class="bm-card-compact bm-stack" style="gap: 0.55rem;">
                <div class="bm-meta-line">
                  <span class="bm-status-info">${escapeHtml(m.materialType)}</span>
                  <span class="bm-meta-sep">·</span>
                  <span>${escapeHtml(sub?.name ?? 'Subject')} / ${escapeHtml(top?.name ?? 'Topic')}</span>
                  ${m.subtopic ? `<span class="bm-meta-sep">·</span><span>${escapeHtml(m.subtopic)}</span>` : ''}
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 700;">${escapeHtml(m.title)}</h3>
                <p class="bm-muted" style="font-size: 0.89rem; line-height: 1.6;">${escapeHtml(m.content)}</p>
              </div>`;
            })
            .join('')}
        </div>`;
      }
    }

    // 3. Subjects & Topics
    const filteredSubjects = s.subjects.filter((sub) => {
      const matchSub = subFilter === 'all' || sub.id === subFilter;
      const subTopics = s.topics.filter((t) => t.subjectId === sub.id);
      const matchQ =
        !q ||
        sub.name.toLowerCase().includes(q) ||
        sub.code.toLowerCase().includes(q) ||
        subTopics.some((t) => t.name.toLowerCase().includes(q));
      return matchSub && matchQ;
    });

    const subHost = document.getElementById('studentSubjectsGridHost');
    if (subHost) {
      if (filteredSubjects.length === 0) {
        subHost.innerHTML = '<div class="bm-empty-state">No subjects match your search.</div>';
      } else {
        subHost.innerHTML = `<div class="bm-grid-3">
          ${filteredSubjects
            .map((sub) => {
              const topics = s.topics.filter((t) => t.subjectId === sub.id);
              const pubCount = listAssessmentsForStudent(p.id).filter((a) => a.subjectId === sub.id).length;
              return `
              <div class="bm-card-compact bm-stack" style="gap: 0.65rem;">
                <div>
                  <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
                    <span class="bm-mono">${escapeHtml(sub.code)}</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${topics.length} Topics</span>
                    <span class="bm-meta-sep">·</span>
                    <span>${pubCount} Assigned Tests</span>
                  </div>
                  <h3 style="font-size: 1.06rem; font-weight: 700;">${escapeHtml(sub.name)}</h3>
                  <p class="bm-muted" style="font-size: 0.85rem; margin-top: 0.25rem;">${escapeHtml(sub.description)}</p>
                </div>
                ${
                  topics.length === 0
                    ? '<div class="bm-subtle" style="font-size: 0.82rem;">No topics added yet.</div>'
                    : `<div class="bm-surface-inset bm-stack" style="gap: 0.45rem; padding: 0.75rem;">
                        ${topics
                          .map(
                            (t) => `
                          <div style="font-size: 0.84rem;">
                            <div style="font-weight: 600;">${escapeHtml(t.name)}</div>
                            ${
                              t.subtopics.length
                                ? `<div class="bm-subtle" style="font-size: 0.78rem;">${escapeHtml(t.subtopics.join(' · '))}</div>`
                                : ''
                            }
                          </div>`
                          )
                          .join('')}
                      </div>`
                }
              </div>`;
            })
            .join('')}
        </div>`;
      }
    }
  };

  renderFiltered();
  document.getElementById('studentCurrSearch')?.addEventListener('input', renderFiltered);
  document.getElementById('studentCurrSubjectFilter')?.addEventListener('change', renderFiltered);
}

// ===========================================================================
// 3. AR & VR LEARNING LAB TAB
// ===========================================================================
async function launchArVrExperience(
  host: HTMLElement,
  activity: ArVrActivity,
  p: StudentProfile
): Promise<void> {
  disposeActiveArVrViewer();
  activeArVrId = activity.id;
  recordArVrLaunch(activity.id, p.id);

  const store = loadStore();
  const sub = store.subjects.find((s) => s.id === activity.subjectId);
  const top = store.topics.find((t) => t.id === activity.topicId);
  const progMap = getArVrProgressForStudent(p.id);
  const prog = progMap[activity.id];
  const quizAnswers: Record<string, number> = {};

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.35rem;">
      <div class="bm-row-between">
        <div>
          <div class="bm-meta-line" style="margin-bottom: 0.25rem;">
            <span class="bm-status-info">${activity.mode === 'ar' ? 'AR Interactive 3D Experience' : 'VR Virtual Learning Environment'}</span>
            <span class="bm-meta-sep">·</span>
            <span>${escapeHtml(sub?.name ?? 'Subject')} / ${escapeHtml(top?.name ?? 'Topic')}</span>
          </div>
          <h1 style="font-size: 1.55rem; font-weight: 700;">${escapeHtml(activity.title)}</h1>
        </div>
        <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" id="backToArVrCatalogBtn">Back to AR/VR Catalog</button>
      </div>

      <div class="bm-grid-split" style="grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.9fr); align-items: start;">
        <div class="bm-stack" style="gap: 1rem;">
          <div class="bm-3d-stage" style="height: 450px;">
            <div id="studentArVrCanvasHost" class="bm-3d-canvas-host"></div>
            <div class="bm-3d-top-hud">
              <div class="bm-3d-hud-chip bm-mono" id="xrCapabilityHud">Detecting WebGL / WebXR...</div>
              <div class="bm-3d-hud-chip">Drag to Orbit · Scroll to Zoom</div>
            </div>
            <div id="student3dDock" class="bm-3d-dock-wrap">
              <button type="button" id="student3dDockToggle" class="bm-3d-dock-toggle">Hide 3D Controls</button>
              <div class="bm-3d-dock-body">
                <label style="display: flex; align-items: center; gap: 0.6rem; font-size: 0.8rem; min-width: 170px; flex: 1;">
                  <span>Explode</span>
                  <input type="range" id="studentExplodeRange" min="0" max="1.2" step="0.05" value="0" style="flex: 1;" />
                </label>
                <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; cursor: pointer;">
                  <input type="checkbox" id="studentWireCheck" />
                  <span>Wireframe</span>
                </label>
                <div class="bm-row-actions" style="gap: 0.35rem;">
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-cam-view="iso">Iso</button>
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-cam-view="front">Front</button>
                  <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-cam-view="top">Top</button>
                </div>
              </div>
            </div>
          </div>

          <div class="bm-card-compact bm-stack" style="gap: 0.75rem;">
            <div class="bm-row-between">
              <div>
                <h2 style="font-size: 1rem; font-weight: 700;">Immersive AR / VR Launch Controls</h2>
                <p class="bm-subtle" id="xrSupportStatusText" style="font-size: 0.83rem;">Checking device WebXR and Camera AR support...</p>
              </div>
              <div class="bm-row-actions">
                <button type="button" id="launchCameraArBtn" class="bm-btn bm-btn-secondary bm-btn-sm" disabled>Camera AR Mode</button>
                <button type="button" id="launchWebXrArBtn" class="bm-btn bm-btn-secondary bm-btn-sm" disabled>Enter WebXR AR</button>
                <button type="button" id="launchWebXrVrBtn" class="bm-btn bm-btn-secondary bm-btn-sm" disabled>Enter WebXR VR</button>
              </div>
            </div>
            <div class="bm-alert bm-alert-info" id="xrFallbackBanner" style="font-size: 0.84rem;">
              Interactive 3D WebGL Fallback is active and works smoothly across all desktop and mobile browsers.
            </div>
          </div>
        </div>

        <div class="bm-stack" style="gap: 1rem;">
          <div class="bm-card-compact bm-stack" style="gap: 0.7rem;">
            <h2 style="font-size: 1.08rem; font-weight: 700;">Lesson Guide &amp; Objectives</h2>
            <p class="bm-muted" style="font-size: 0.9rem;">${escapeHtml(activity.description)}</p>
            <div class="bm-surface-inset" style="font-size: 0.85rem;">
              <strong>Instructions:</strong> ${escapeHtml(activity.instructions)}
            </div>
            <div>
              <div style="font-size: 0.85rem; font-weight: 700; margin-bottom: 0.35rem;">Learning Objectives</div>
              <ul class="bm-role-list" style="font-size: 0.86rem;">
                ${activity.learningObjectives.map((obj) => `<li>${escapeHtml(obj)}</li>`).join('')}
              </ul>
            </div>
          </div>

          <div class="bm-card-compact bm-stack" style="gap: 0.85rem;">
            <div class="bm-row-between">
              <h2 style="font-size: 1.08rem; font-weight: 700;">Knowledge Check &amp; Progress</h2>
              <span class="${prog?.completed ? 'bm-status-good' : 'bm-status-warn'}" style="font-size: 0.84rem;">
                ${prog?.completed ? `Completed${typeof prog.quizScore === 'number' ? ` (${prog.quizScore}/${prog.quizTotal})` : ''}` : 'In Progress'}
              </span>
            </div>

            ${
              activity.quizQuestions.length === 0
                ? `
                <p class="bm-muted" style="font-size: 0.88rem;">Explore the 3D/AR/VR scene and mark this module completed to update your learning progress.</p>
                <button type="button" id="markLessonCompleteBtn" class="bm-btn bm-btn-primary">Mark Lesson Completed</button>`
                : `
                <form id="arVrQuizForm" class="bm-stack" style="gap: 0.85rem;">
                  ${activity.quizQuestions
                    .map(
                      (q, idx) => `
                    <div class="bm-surface-inset bm-stack" style="gap: 0.45rem; padding: 0.85rem;">
                      <div style="font-weight: 600; font-size: 0.9rem;">Q${idx + 1}. ${escapeHtml(q.text)}</div>
                      ${q.options
                        .map(
                          (opt, oIdx) => `
                        <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.86rem; cursor: pointer;">
                          <input type="radio" name="arvr_q_${escapeHtml(q.id)}" value="${oIdx}" required data-arvr-qid="${escapeHtml(q.id)}" />
                          <span>${['A', 'B', 'C', 'D'][oIdx]}. ${escapeHtml(opt)}</span>
                        </label>`
                        )
                        .join('')}
                    </div>`
                    )
                    .join('')}
                  <button type="submit" class="bm-btn bm-btn-primary">Submit Quiz &amp; Complete Lesson</button>
                </form>
                <div id="arVrQuizResult" class="hidden"></div>`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('backToArVrCatalogBtn')?.addEventListener('click', () => {
    disposeActiveArVrViewer();
    activeArVrId = null;
    renderArVrTab(host, p);
  });

  const canvasHost = document.getElementById('studentArVrCanvasHost');
  if (canvasHost) {
    activeArVrViewer = mountNative3DViewer(canvasHost, activity.scenePreset);

    document.getElementById('studentExplodeRange')?.addEventListener('input', (e) => {
      activeArVrViewer?.setExplodeFactor(Number((e.target as HTMLInputElement).value));
    });
    document.getElementById('studentWireCheck')?.addEventListener('change', (e) => {
      activeArVrViewer?.setWireframe(Boolean((e.target as HTMLInputElement).checked));
    });
    document.querySelectorAll<HTMLButtonElement>('[data-cam-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeArVrViewer?.setCameraView(btn.getAttribute('data-cam-view') as 'iso' | 'front' | 'top');
      });
    });

    const dockWrap = document.getElementById('student3dDock');
    const dockToggle = document.getElementById('student3dDockToggle');
    dockToggle?.addEventListener('click', () => {
      if (!dockWrap) return;
      const collapsed = dockWrap.classList.toggle('collapsed');
      dockToggle.textContent = collapsed ? 'Show 3D Controls' : 'Hide 3D Controls';
    });

    const caps = await activeArVrViewer.getCapabilities();
    const hud = document.getElementById('xrCapabilityHud');
    const statusText = document.getElementById('xrSupportStatusText');
    const camBtn = document.getElementById('launchCameraArBtn') as HTMLButtonElement | null;
    const xrArBtn = document.getElementById('launchWebXrArBtn') as HTMLButtonElement | null;
    const xrVrBtn = document.getElementById('launchWebXrVrBtn') as HTMLButtonElement | null;

    if (hud) {
      hud.textContent = caps.webglSupported
        ? `WebGL Active · ${AR_VR_SCENE_LABELS[activity.scenePreset].split(' ')[0]}`
        : '2D Fallback Active';
    }

    if (camBtn) {
      if (caps.cameraSupported) {
        camBtn.disabled = false;
        camBtn.textContent = 'Camera AR Overlay';
        camBtn.addEventListener('click', async () => {
          if (!activeArVrViewer) return;
          const res = await activeArVrViewer.toggleCameraAr();
          camBtn.textContent = res.active ? 'Stop Camera AR' : 'Camera AR Overlay';
          showToast(res.message, res.active ? 'success' : 'info');
        });
      } else {
        camBtn.disabled = true;
        camBtn.textContent = 'Camera Unavailable';
      }
    }

    if (xrArBtn) {
      if (caps.xrArSupported) {
        xrArBtn.disabled = false;
        xrArBtn.addEventListener('click', async () => {
          const res = await activeArVrViewer?.startWebXr('immersive-ar');
          if (res) showToast(res.message, res.ok ? 'success' : 'error');
        });
      } else {
        xrArBtn.disabled = true;
        xrArBtn.textContent = 'WebXR AR Unsupported';
      }
    }

    if (xrVrBtn) {
      if (caps.xrVrSupported) {
        xrVrBtn.disabled = false;
        xrVrBtn.addEventListener('click', async () => {
          const res = await activeArVrViewer?.startWebXr('immersive-vr');
          if (res) showToast(res.message, res.ok ? 'success' : 'error');
        });
      } else {
        xrVrBtn.disabled = true;
        xrVrBtn.textContent = 'WebXR VR Unsupported';
      }
    }

    if (statusText) {
      const supportedParts: string[] = [];
      if (caps.xrArSupported) supportedParts.push('WebXR AR ready');
      if (caps.xrVrSupported) supportedParts.push('WebXR VR ready');
      if (caps.cameraSupported) supportedParts.push('Camera AR overlay ready');
      statusText.textContent =
        supportedParts.length > 0
          ? `Detected: ${supportedParts.join(' · ')}. Unsupported headset modes remain disabled.`
          : 'No WebXR AR/VR headset detected on this browser — Interactive 3D Fallback is active.';
    }
  }

  document.getElementById('markLessonCompleteBtn')?.addEventListener('click', () => {
    completeArVrLesson({ activityId: activity.id, studentRecordId: p.id });
    showToast('AR/VR lesson marked completed!', 'success');
    void launchArVrExperience(host, activity, p);
  });

  host.querySelectorAll<HTMLInputElement>('[data-arvr-qid]').forEach((radio) => {
    radio.addEventListener('change', () => {
      quizAnswers[radio.getAttribute('data-arvr-qid')!] = Number(radio.value);
    });
  });

  document.getElementById('arVrQuizForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    let score = 0;
    for (const q of activity.quizQuestions) {
      if (quizAnswers[q.id] === q.correctOptionIndex) score++;
    }
    completeArVrLesson({
      activityId: activity.id,
      studentRecordId: p.id,
      quizScore: score,
      quizTotal: activity.quizQuestions.length,
    });
    const resBox = document.getElementById('arVrQuizResult');
    if (resBox) {
      resBox.className = 'bm-alert bm-alert-info';
      resBox.textContent = `Quiz submitted: ${score} / ${activity.quizQuestions.length} correct. Lesson progress saved!`;
    }
    showToast(`AR/VR lesson completed (${score}/${activity.quizQuestions.length}).`, 'success');
  });
}

function renderArVrTab(host: HTMLElement, p: StudentProfile): void {
  const store = loadStore();
  if (activeArVrId) {
    const existing = store.arVrActivities.find((a) => a.id === activeArVrId && a.published);
    if (existing) {
      void launchArVrExperience(host, existing, p);
      return;
    }
    activeArVrId = null;
  }

  disposeActiveArVrViewer();
  const published = store.arVrActivities.filter((a) => a.published);
  const progMap = getArVrProgressForStudent(p.id);
  const completedCount = published.filter((a) => progMap[a.id]?.completed).length;

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div class="bm-row-between">
        <div>
          <h1 style="font-size: 1.65rem; font-weight: 700;">AR &amp; VR Interactive Learning Lab</h1>
          <p class="bm-muted" style="font-size: 0.94rem;">Explore 3D models, camera AR overlays, and virtual laboratories published by your teachers. Completed: <span class="bm-mono">${completedCount} / ${published.length}</span></p>
        </div>
        <div class="bm-segmented" role="group" aria-label="Filter AR or VR lessons">
          <button type="button" class="bm-segmented-btn active" data-arvr-filter="all">All (${published.length})</button>
          <button type="button" class="bm-segmented-btn" data-arvr-filter="ar">AR 3D Models</button>
          <button type="button" class="bm-segmented-btn" data-arvr-filter="vr">VR Environments</button>
        </div>
      </div>

      <div id="studentArVrCardsHost"></div>
    </div>
  `;

  const renderCards = (modeFilter: 'all' | 'ar' | 'vr' = 'all') => {
    const s = loadStore();
    const currentProg = getArVrProgressForStudent(p.id);
    const list = s.arVrActivities.filter(
      (a) => a.published && (modeFilter === 'all' || a.mode === modeFilter)
    );
    const cardsHost = document.getElementById('studentArVrCardsHost');
    if (!cardsHost) return;

    if (list.length === 0) {
      cardsHost.innerHTML =
        '<div class="bm-empty-state">No published AR/VR lessons in this category yet. Publish lessons from the Teacher Portal AR &amp; VR Studio.</div>';
      return;
    }

    cardsHost.innerHTML = `<div class="bm-grid-2">
      ${list
        .map((act) => {
          const sub = s.subjects.find((x) => x.id === act.subjectId);
          const top = s.topics.find((x) => x.id === act.topicId);
          const prog = currentProg[act.id];
          return `
          <div class="bm-card bm-stack" style="gap: 0.85rem; justify-content: space-between;">
            <div>
              <div class="bm-meta-line" style="margin-bottom: 0.3rem;">
                <span class="bm-status-info">${act.mode === 'ar' ? 'AR 3D Model' : 'VR Environment'}</span>
                <span class="bm-meta-sep">·</span>
                <span>${escapeHtml(sub?.name ?? 'Subject')}</span>
                <span class="bm-meta-sep">·</span>
                <span>${escapeHtml(top?.name ?? 'Topic')}</span>
              </div>
              <h2 style="font-size: 1.15rem; font-weight: 700; margin-bottom: 0.35rem;">${escapeHtml(act.title)}</h2>
              <p class="bm-muted" style="font-size: 0.88rem; margin-bottom: 0.65rem;">${escapeHtml(act.description)}</p>
              <div class="bm-meta-line">
                <span>${act.learningObjectives.length} objectives</span>
                <span class="bm-meta-sep">·</span>
                <span>${act.quizQuestions.length} quiz checks</span>
                <span class="bm-meta-sep">·</span>
                <span class="${prog?.completed ? 'bm-status-good' : 'bm-subtle'}">${prog?.completed ? 'Completed' : prog?.launchedCount ? 'In Progress' : 'Not Started'}</span>
              </div>
            </div>
            <div class="bm-row-between" style="padding-top: 0.75rem; border-top: 1px solid var(--bm-border);">
              <span class="bm-subtle" style="font-size: 0.82rem;">${escapeHtml(AR_VR_SCENE_LABELS[act.scenePreset])}</span>
              <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-launch-arvr="${escapeHtml(act.id)}">
                ${prog?.completed ? 'Revisit Experience' : 'Launch Experience'}
              </button>
            </div>
          </div>`;
        })
        .join('')}
    </div>`;

    cardsHost.querySelectorAll<HTMLButtonElement>('[data-launch-arvr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = loadStore().arVrActivities.find((a) => a.id === btn.getAttribute('data-launch-arvr'));
        if (act) void launchArVrExperience(host, act, p);
      });
    });
  };

  renderCards('all');
  host.querySelectorAll<HTMLButtonElement>('[data-arvr-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      host.querySelectorAll('[data-arvr-filter]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderCards(btn.getAttribute('data-arvr-filter') as 'all' | 'ar' | 'vr');
    });
  });
}

// ===========================================================================
// 4. ASSESSMENT HISTORY & REPORT CARDS TAB (SCOPED TO ACTIVE STUDENT)
// ===========================================================================
function renderHistoryTab(host: HTMLElement, p: StudentProfile): void {
  const store = loadStore();

  host.innerHTML = `
    <div class="bm-stack" style="gap: 1.5rem;">
      <div class="bm-row-between">
        <div>
          <h1 style="font-size: 1.65rem; font-weight: 700;">Assessment History &amp; Report Cards</h1>
          <p class="bm-muted" style="font-size: 0.94rem;">Performance history and downloadable PDF report cards for ${escapeHtml(p.fullName)} (${escapeHtml(p.studentId)}).</p>
        </div>
        <select class="bm-select" id="historySubjectFilter" style="max-width: 240px;">
          <option value="all">All Subjects</option>
          ${store.subjects.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('')}
        </select>
      </div>

      <div class="bm-card" id="historyTableHost"></div>
    </div>
  `;

  const renderTable = (subFilter = 'all') => {
    const subs = listSubmissions(p.id).filter(
      (s) => subFilter === 'all' || s.subjectId === subFilter
    );

    const wrap = document.getElementById('historyTableHost');
    if (!wrap) return;
    if (subs.length === 0) {
      wrap.innerHTML =
        '<div class="bm-empty-state">No completed assessments yet for this profile. Go to Materials &amp; Tests to attempt an assigned assessment.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="bm-table-wrap">
        <table class="bm-table">
          <thead>
            <tr>
              <th>Assessment</th>
              <th>Subject &amp; Topic</th>
              <th>Date</th>
              <th class="bm-num-col">Marks</th>
              <th class="bm-num-col">%</th>
              <th class="bm-num-col">Correct</th>
              <th>Time</th>
              <th style="text-align: right;">Report Card</th>
            </tr>
          </thead>
          <tbody>
            ${subs
              .map(
                (s) => `
              <tr>
                <td>
                  <div style="font-weight: 600;">${escapeHtml(s.assessmentTitle)}</div>
                  <div class="bm-subtle" style="font-size: 0.78rem;">${escapeHtml(s.status)}</div>
                </td>
                <td>
                  <div>${escapeHtml(s.subjectName)}</div>
                  <div class="bm-subtle" style="font-size: 0.78rem;">${escapeHtml(s.topicName)}</div>
                </td>
                <td class="bm-subtle" style="font-size: 0.82rem;">${escapeHtml(formatDateTime(s.submittedAt))}</td>
                <td class="bm-num-col">${s.obtainedMarks} / ${s.totalMarks}</td>
                <td class="bm-num-col" style="font-weight: 700;">${s.percentage}%</td>
                <td class="bm-num-col">${s.correctCount}/${s.answers.length}</td>
                <td class="bm-mono" style="font-size: 0.82rem;">${formatDuration(s.durationSecondsUsed)}</td>
                <td style="text-align: right;">
                  <div class="bm-row-actions" style="justify-content: flex-end;">
                    <a href="/report.html?submissionId=${encodeURIComponent(s.id)}&from=student" class="bm-btn bm-btn-secondary bm-btn-sm">View</a>
                    <button type="button" class="bm-btn bm-btn-secondary bm-btn-sm" data-export-subm="${escapeHtml(s.id)}">${icons.download()} Export Result</button>
                    <button type="button" class="bm-btn bm-btn-primary bm-btn-sm" data-pdf-subm="${escapeHtml(s.id)}">${icons.download()} PDF</button>
                  </div>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    wrap.querySelectorAll<HTMLButtonElement>('[data-export-subm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        exportStudentSubmissionJson(btn.getAttribute('data-export-subm')!);
      });
    });

    wrap.querySelectorAll<HTMLButtonElement>('[data-pdf-subm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subm = loadStore().submissions.find((x) => x.id === btn.getAttribute('data-pdf-subm'));
        if (subm) {
          downloadSubmissionPdf(subm);
          showToast('Downloading PDF Report Card...', 'success');
        }
      });
    });
  };

  renderTable('all');
  document.getElementById('historySubjectFilter')?.addEventListener('change', (e) => {
    renderTable((e.target as HTMLSelectElement).value);
  });
}

function renderStudentWorkspace(): void {
  const activeStudent = getActiveStudent();
  renderNav(activeStudent);
  const host = document.getElementById('studentMainContent');
  if (!host) return;
  disposeActiveArVrViewer();

  if (!activeStudent) {
    renderStudentSelectorScreen(host);
    return;
  }

  switch (activeTab) {
    case 'curriculum':
      renderCurriculumTab(host, activeStudent);
      break;
    case 'arvr':
      renderArVrTab(host, activeStudent);
      break;
    case 'history':
      renderHistoryTab(host, activeStudent);
      break;
    default:
      renderOverviewTab(host, activeStudent);
  }
}

function initStudentPortal(): void {
  activeTab = getInitialTab();
  renderStudentWorkspace();

  document.getElementById('topbarSwitchStudentBtn')?.addEventListener('click', () => {
    setActiveStudentId(null);
    editingProfile = false;
    activeArVrId = null;
    renderStudentWorkspace();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initStudentPortal);
} else {
  initStudentPortal();
}
