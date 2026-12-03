import {
  ALL_COGNITIVE_SKILLS,
  COGNITIVE_SKILL_LABELS,
  type ArVrActivity,
  type ArVrMode,
  type ArVrProgressRecord,
  type ArVrQuizQuestion,
  type ArVrScenePreset,
  type Assessment,
  type AssignmentScope,
  type AssignmentTransferPackage,
  type BeyondMarksStore,
  type CognitiveSkill,
  type ImportedAssignmentRecord,
  type LearningMaterial,
  type LearningMaterialType,
  type McqQuestion,
  type QuestionType,
  type ResultTransferPackage,
  type SkillScoreBreakdown,
  type StudentProfile,
  type Subject,
  type SubmittedAnswerRecord,
  type TestSubmission,
  type Topic,
} from './models.ts';
import { buildInitialSeedStore, DEFAULT_AVATAR_URL } from './seed.ts';

const STORAGE_KEY = 'bm_lms_store_v1';

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function sanitizeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function isCognitiveSkill(value: unknown): value is CognitiveSkill {
  return typeof value === 'string' && ALL_COGNITIVE_SKILLS.includes(value as CognitiveSkill);
}

export function computeSkillBreakdown(
  answers: SubmittedAnswerRecord[],
  fallbackSkill: CognitiveSkill = 'analytical_thinking'
): SkillScoreBreakdown[] {
  const bucket = new Map<
    CognitiveSkill,
    { earnedMarks: number; maxMarks: number; questionCount: number; correctCount: number }
  >();

  for (const ans of answers) {
    const skill = isCognitiveSkill(ans.cognitiveSkill) ? ans.cognitiveSkill : fallbackSkill;
    const prev = bucket.get(skill) ?? {
      earnedMarks: 0,
      maxMarks: 0,
      questionCount: 0,
      correctCount: 0,
    };
    prev.earnedMarks += ans.awardedMarks;
    prev.maxMarks += ans.marks;
    prev.questionCount += 1;
    if (ans.isCorrect) prev.correctCount += 1;
    bucket.set(skill, prev);
  }

  return ALL_COGNITIVE_SKILLS.filter((skill) => bucket.has(skill)).map((skill) => {
    const entry = bucket.get(skill)!;
    const percentage =
      entry.maxMarks > 0 ? Math.min(100, Math.round((entry.earnedMarks / entry.maxMarks) * 100)) : 0;
    return {
      skill,
      label: COGNITIVE_SKILL_LABELS[skill],
      earnedMarks: Math.round(entry.earnedMarks * 10) / 10,
      maxMarks: Math.round(entry.maxMarks * 10) / 10,
      percentage,
      questionCount: entry.questionCount,
      correctCount: entry.correctCount,
    };
  });
}

function validateAndRepairStore(raw: unknown): BeyondMarksStore {
  const seed = buildInitialSeedStore();
  if (!raw || typeof raw !== 'object') {
    return seed;
  }

  const obj = raw as Record<string, unknown>;
  const subjects = Array.isArray(obj.subjects) ? (obj.subjects as Subject[]) : seed.subjects;
  const topics = Array.isArray(obj.topics) ? (obj.topics as Topic[]) : seed.topics;
  const learningMaterials = Array.isArray(obj.learningMaterials)
    ? (obj.learningMaterials as LearningMaterial[])
    : seed.learningMaterials;

  const rawAssessments = Array.isArray(obj.assessments)
    ? (obj.assessments as Partial<Assessment>[])
    : seed.assessments;

  const assessments: Assessment[] = rawAssessments.map((a) => {
    const primarySkill: CognitiveSkill = isCognitiveSkill(a.cognitiveSkill)
      ? a.cognitiveSkill
      : 'analytical_thinking';
    const questions: McqQuestion[] = Array.isArray(a.questions)
      ? a.questions.map((q) => {
          const qType: QuestionType = q.questionType === 'subjective' ? 'subjective' : 'mcq';
          return {
            id: sanitizeString(q.id, generateId('q')),
            assessmentId: sanitizeString(q.assessmentId, a.id ?? ''),
            questionType: qType,
            text: sanitizeString(q.text),
            options: (Array.isArray(q.options) && q.options.length === 4
              ? q.options
              : qType === 'subjective'
                ? ['', '', '', '']
                : ['Option A', 'Option B', 'Option C', 'Option D']) as [string, string, string, string],
            correctOptionIndex:
              q.correctOptionIndex === 0 ||
              q.correctOptionIndex === 1 ||
              q.correctOptionIndex === 2 ||
              q.correctOptionIndex === 3
                ? q.correctOptionIndex
                : 0,
            marks: typeof q.marks === 'number' && q.marks > 0 ? q.marks : 1,
            cognitiveSkill: isCognitiveSkill(q.cognitiveSkill) ? q.cognitiveSkill : primarySkill,
            explanation: sanitizeString(q.explanation, ''),
          };
        })
      : [];
    const scope: AssignmentScope = a.assignmentScope === 'selected' ? 'selected' : 'all';
    const assignedStudentIds = Array.isArray(a.assignedStudentIds)
      ? a.assignedStudentIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];

    return {
      id: sanitizeString(a.id, generateId('asm')),
      title: sanitizeString(a.title, 'Untitled Assessment'),
      subjectId: sanitizeString(a.subjectId, subjects[0]?.id ?? ''),
      topicId: sanitizeString(a.topicId, topics[0]?.id ?? ''),
      cognitiveSkill: primarySkill,
      description: sanitizeString(a.description, ''),
      durationMinutes: typeof a.durationMinutes === 'number' && a.durationMinutes > 0 ? a.durationMinutes : 15,
      totalMarks: typeof a.totalMarks === 'number' && a.totalMarks > 0 ? a.totalMarks : 10,
      published: Boolean(a.published),
      assignmentScope: scope,
      assignedStudentIds,
      questions,
      createdAt: sanitizeString(a.createdAt, nowIso()),
      updatedAt: sanitizeString(a.updatedAt, nowIso()),
    };
  });

  // Cleanly strip any legacy v1 hardcoded demo student or demo submission if upgrading
  let students: StudentProfile[] = [];
  if (Array.isArray(obj.students)) {
    students = (obj.students as Partial<StudentProfile>[])
      .filter((s) => s && typeof s === 'object')
      .filter((s) => s.studentId !== 'BM-2026-101' && s.fullName !== 'Aarav Sharma')
      .map((s) => ({
        id: sanitizeString(s.id, generateId('stu')),
        studentId: sanitizeString(s.studentId, ''),
        fullName: sanitizeString(s.fullName, 'Student'),
        gradeOrCourse: sanitizeString(s.gradeOrCourse, 'General Cohort'),
        email: sanitizeString(s.email, ''),
        institution: sanitizeString(s.institution, 'Beyond Marks Academy'),
        bio: sanitizeString(s.bio, ''),
        avatarUrl: sanitizeString(s.avatarUrl, DEFAULT_AVATAR_URL) || DEFAULT_AVATAR_URL,
        createdAt: sanitizeString(s.createdAt, nowIso()),
        updatedAt: sanitizeString(s.updatedAt, nowIso()),
      }));
  }

  const validStudentIds = new Set(students.map((s) => s.id));
  const rawActive = typeof obj.activeStudentId === 'string' ? obj.activeStudentId : null;
  const activeStudentId = rawActive && validStudentIds.has(rawActive) ? rawActive : null;

  const rawSubmissions = Array.isArray(obj.submissions)
    ? (obj.submissions as Partial<TestSubmission>[])
    : [];
  const submissions: TestSubmission[] = rawSubmissions
    .filter((sub) => sub && sub.id !== 'subm-demo-1' && sub.studentId !== 'BM-2026-101')
    .map((sub) => {
      const answers: SubmittedAnswerRecord[] = Array.isArray(sub.answers)
        ? sub.answers.map((ans) => ({
            ...ans,
            cognitiveSkill: isCognitiveSkill(ans.cognitiveSkill)
              ? ans.cognitiveSkill
              : 'analytical_thinking',
          }))
        : [];
      const skillBreakdown =
        Array.isArray(sub.skillBreakdown) && sub.skillBreakdown.length > 0
          ? sub.skillBreakdown
          : computeSkillBreakdown(answers);

      const matchedStudent =
        students.find((s) => s.id === sub.studentRecordId) ??
        students.find((s) => s.studentId.toUpperCase() === sanitizeString(sub.studentId).toUpperCase());

      return {
        id: sanitizeString(sub.id, generateId('subm')),
        reportId: sanitizeString(sub.reportId, sanitizeString(sub.id, generateId('subm'))),
        assessmentId: sanitizeString(sub.assessmentId),
        assessmentTitle: sanitizeString(sub.assessmentTitle, 'Assessment'),
        subjectId: sanitizeString(sub.subjectId),
        subjectName: sanitizeString(sub.subjectName, 'Subject'),
        topicId: sanitizeString(sub.topicId),
        topicName: sanitizeString(sub.topicName, 'Topic'),
        studentRecordId: sanitizeString(sub.studentRecordId, matchedStudent?.id ?? ''),
        studentId: matchedStudent ? matchedStudent.studentId : sanitizeString(sub.studentId, ''),
        studentName: sanitizeString(sub.studentName, matchedStudent?.fullName ?? 'Student'),
        studentCourse: sanitizeString(sub.studentCourse, matchedStudent?.gradeOrCourse ?? ''),
        totalMarks: typeof sub.totalMarks === 'number' ? sub.totalMarks : 0,
        obtainedMarks: typeof sub.obtainedMarks === 'number' ? sub.obtainedMarks : 0,
        percentage: typeof sub.percentage === 'number' ? sub.percentage : 0,
        correctCount: typeof sub.correctCount === 'number' ? sub.correctCount : 0,
        incorrectCount: typeof sub.incorrectCount === 'number' ? sub.incorrectCount : 0,
        unansweredCount: typeof sub.unansweredCount === 'number' ? sub.unansweredCount : 0,
        durationSecondsUsed: typeof sub.durationSecondsUsed === 'number' ? sub.durationSecondsUsed : 1,
        totalAllocatedSeconds: typeof sub.totalAllocatedSeconds === 'number' ? sub.totalAllocatedSeconds : 60,
        submittedAt: sanitizeString(sub.submittedAt, nowIso()),
        autoSubmitted: Boolean(sub.autoSubmitted),
        status: sub.status === 'Teacher Reviewed' ? 'Teacher Reviewed' : 'Auto-Evaluated',
        teacherRemarks: sanitizeString(sub.teacherRemarks, ''),
        skillBreakdown,
        answers,
      };
    });

  const arVrActivities = Array.isArray(obj.arVrActivities)
    ? (obj.arVrActivities as ArVrActivity[])
    : seed.arVrActivities;

  const arVrProgress: Record<string, ArVrProgressRecord> = {};
  if (obj.arVrProgress && typeof obj.arVrProgress === 'object' && obj.version === 2) {
    Object.assign(arVrProgress, obj.arVrProgress as Record<string, ArVrProgressRecord>);
  }

  const importedAssignments: ImportedAssignmentRecord[] = Array.isArray(obj.importedAssignments)
    ? (obj.importedAssignments as Partial<ImportedAssignmentRecord>[])
        .filter((item) => item && typeof item.assignmentId === 'string' && typeof item.studentRecordId === 'string')
        .map((item) => ({
          assignmentId: sanitizeString(item.assignmentId),
          studentRecordId: sanitizeString(item.studentRecordId),
          studentId: sanitizeString(item.studentId),
          title: sanitizeString(item.title, 'Imported Assignment'),
          importedAt: sanitizeString(item.importedAt, nowIso()),
        }))
    : [];

  const importedResultIds: string[] = Array.isArray(obj.importedResultIds)
    ? obj.importedResultIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  return {
    version: 2,
    students,
    activeStudentId,
    subjects,
    topics,
    learningMaterials,
    assessments,
    submissions,
    arVrActivities,
    arVrProgress,
    importedAssignments,
    importedResultIds,
  };
}

export function loadStore(): BeyondMarksStore {
  try {
    const rawText = window.localStorage.getItem(STORAGE_KEY);
    if (!rawText) {
      const seed = buildInitialSeedStore();
      saveStore(seed);
      return seed;
    }
    const parsed = JSON.parse(rawText);
    const repaired = validateAndRepairStore(parsed);
    if ((parsed as { version?: number })?.version !== 2) {
      saveStore(repaired);
    }
    return repaired;
  } catch (err) {
    console.warn('Recovering Beyond Marks Local Storage after parse error:', err);
    const seed = buildInitialSeedStore();
    saveStore(seed);
    return seed;
  }
}

export function saveStore(store: BeyondMarksStore): { ok: true } | { ok: false; error: string } {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    return { ok: true };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Browser Local Storage quota exceeded or disabled.';
    return { ok: false, error: msg };
  }
}

export function resetStoreToDefaults(): BeyondMarksStore {
  const seed = buildInitialSeedStore();
  saveStore(seed);
  return seed;
}

// ===========================================================================
// STUDENT PROFILE MANAGEMENT (TEACHER CRUD + PASSWORDLESS STUDENT SELECTION)
// ===========================================================================
export function listStudents(): StudentProfile[] {
  return [...loadStore().students].sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function getStudentById(id: string): StudentProfile | null {
  return loadStore().students.find((s) => s.id === id) ?? null;
}

export function getActiveStudent(): StudentProfile | null {
  const store = loadStore();
  if (!store.activeStudentId) return null;
  return store.students.find((s) => s.id === store.activeStudentId) ?? null;
}

export function setActiveStudentId(id: string | null): { ok: true; student: StudentProfile | null } | { ok: false; error: string } {
  const store = loadStore();
  if (id === null) {
    store.activeStudentId = null;
    const saved = saveStore(store);
    return saved.ok ? { ok: true, student: null } : saved;
  }
  const found = store.students.find((s) => s.id === id) ?? null;
  if (!found) {
    return { ok: false, error: 'Selected student profile no longer exists.' };
  }
  store.activeStudentId = found.id;
  const saved = saveStore(store);
  return saved.ok ? { ok: true, student: found } : saved;
}

export function createStudent(input: {
  studentId: string;
  fullName: string;
  gradeOrCourse: string;
  email?: string;
  institution?: string;
  bio?: string;
}): { ok: true; student: StudentProfile } | { ok: false; error: string } {
  const studentId = (input.studentId ?? '').trim();
  const fullName = (input.fullName ?? '').trim();
  const gradeOrCourse = (input.gradeOrCourse ?? '').trim();
  const email = (input.email ?? '').trim();
  const institution = (input.institution ?? '').trim() || 'Beyond Marks Academy';
  const bio = (input.bio ?? '').trim();

  if (!studentId) return { ok: false, error: 'Student ID is required.' };
  if (fullName.length < 2) return { ok: false, error: 'Student full name must be at least 2 characters.' };
  if (gradeOrCourse.length < 2) return { ok: false, error: 'Class / Course is required.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }

  const store = loadStore();
  if (store.students.some((s) => s.studentId.trim().toLowerCase() === studentId.toLowerCase())) {
    return { ok: false, error: 'A student with that Student ID already exists.' };
  }
  if (email && store.students.some((s) => s.email.toLowerCase() === email.toLowerCase())) {
    return { ok: false, error: 'A student with that email address already exists.' };
  }

  const ts = nowIso();
  const student: StudentProfile = {
    id: generateId('stu'),
    studentId,
    fullName,
    gradeOrCourse,
    email,
    institution,
    bio,
    avatarUrl: DEFAULT_AVATAR_URL,
    createdAt: ts,
    updatedAt: ts,
  };

  store.students.push(student);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, student } : saved;
}

export function updateStudent(
  id: string,
  input: {
    studentId: string;
    fullName: string;
    gradeOrCourse: string;
    email?: string;
    institution?: string;
    bio?: string;
  }
): { ok: true; student: StudentProfile } | { ok: false; error: string } {
  const studentId = (input.studentId ?? '').trim();
  const fullName = (input.fullName ?? '').trim();
  const gradeOrCourse = (input.gradeOrCourse ?? '').trim();
  const email = (input.email ?? '').trim();

  if (!studentId) return { ok: false, error: 'Student ID is required.' };
  if (fullName.length < 2) return { ok: false, error: 'Student full name must be at least 2 characters.' };
  if (gradeOrCourse.length < 2) return { ok: false, error: 'Class / Course is required.' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }

  const store = loadStore();
  const idx = store.students.findIndex((s) => s.id === id);
  if (idx === -1) return { ok: false, error: 'Student profile not found.' };

  if (
    store.students.some(
      (s) => s.id !== id && s.studentId.trim().toLowerCase() === studentId.toLowerCase()
    )
  ) {
    return { ok: false, error: 'Another student already uses that Student ID.' };
  }

  if (
    email &&
    store.students.some((s) => s.id !== id && s.email.toLowerCase() === email.toLowerCase())
  ) {
    return { ok: false, error: 'Another student already uses that email address.' };
  }

  const previousStudentId = store.students[idx].studentId;
  const updated: StudentProfile = {
    ...store.students[idx],
    studentId,
    fullName,
    gradeOrCourse,
    email,
    institution: (input.institution ?? '').trim() || store.students[idx].institution,
    bio: input.bio !== undefined ? input.bio.trim() : store.students[idx].bio,
    updatedAt: nowIso(),
  };

  store.students[idx] = updated;
  // Sync updated Student ID, name, and course onto stored submissions/reports belonging to this student record
  store.submissions = store.submissions.map((sub) =>
    sub.studentRecordId === id ||
    (!sub.studentRecordId &&
      previousStudentId &&
      sub.studentId.trim().toLowerCase() === previousStudentId.trim().toLowerCase())
      ? {
          ...sub,
          studentRecordId: id,
          studentId: updated.studentId,
          studentName: updated.fullName,
          studentCourse: updated.gradeOrCourse,
        }
      : sub
  );

  // Normalize any assessment assignments that may reference the old studentId
  if (previousStudentId && previousStudentId !== updated.studentId) {
    store.assessments = store.assessments.map((asm) => ({
      ...asm,
      assignedStudentIds: asm.assignedStudentIds.map((assignedId) =>
        assignedId === previousStudentId ? id : assignedId
      ),
    }));
  }

  const saved = saveStore(store);
  return saved.ok ? { ok: true, student: updated } : saved;
}

export function deleteStudent(id: string): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  if (!store.students.some((s) => s.id === id)) {
    return { ok: false, error: 'Student profile not found.' };
  }

  store.students = store.students.filter((s) => s.id !== id);
  if (store.activeStudentId === id) {
    store.activeStudentId = null;
  }

  // Unassign from individual assessments
  store.assessments = store.assessments.map((asm) => ({
    ...asm,
    assignedStudentIds: asm.assignedStudentIds.filter((sid) => sid !== id),
  }));

  // Remove student's AR/VR progress records
  for (const key of Object.keys(store.arVrProgress)) {
    if (key.startsWith(`${id}:`) || store.arVrProgress[key]?.studentRecordId === id) {
      delete store.arVrProgress[key];
    }
  }

  return saveStore(store);
}

// ===========================================================================
// SUBJECT CRUD
// ===========================================================================
export function listSubjects(): Subject[] {
  return loadStore().subjects;
}

export function createSubject(input: {
  name: string;
  code: string;
  description: string;
}): { ok: true; subject: Subject } | { ok: false; error: string } {
  const name = input.name.trim();
  const code = input.code.trim().toUpperCase();
  const description = input.description.trim();

  if (name.length < 2) return { ok: false, error: 'Subject name must be at least 2 characters.' };
  if (code.length < 2) return { ok: false, error: 'Subject code must be at least 2 characters.' };

  const store = loadStore();
  if (store.subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: 'A subject with that name already exists.' };
  }

  const ts = nowIso();
  const subject: Subject = {
    id: generateId('sub'),
    name,
    code,
    description: description || 'Structured curriculum domain.',
    createdAt: ts,
    updatedAt: ts,
  };
  store.subjects.push(subject);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, subject } : saved;
}

export function updateSubject(
  id: string,
  input: { name: string; code: string; description: string }
): { ok: true; subject: Subject } | { ok: false; error: string } {
  const name = input.name.trim();
  const code = input.code.trim().toUpperCase();
  const description = input.description.trim();

  if (name.length < 2) return { ok: false, error: 'Subject name must be at least 2 characters.' };
  if (code.length < 2) return { ok: false, error: 'Subject code must be at least 2 characters.' };

  const store = loadStore();
  const idx = store.subjects.findIndex((s) => s.id === id);
  if (idx === -1) return { ok: false, error: 'Subject not found.' };

  if (store.subjects.some((s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: 'Another subject already uses that name.' };
  }

  store.subjects[idx] = {
    ...store.subjects[idx],
    name,
    code,
    description: description || store.subjects[idx].description,
    updatedAt: nowIso(),
  };

  const saved = saveStore(store);
  return saved.ok ? { ok: true, subject: store.subjects[idx] } : saved;
}

export function deleteSubject(id: string): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  if (!store.subjects.some((s) => s.id === id)) {
    return { ok: false, error: 'Subject not found.' };
  }
  store.subjects = store.subjects.filter((s) => s.id !== id);
  const removedTopicIds = new Set(store.topics.filter((t) => t.subjectId === id).map((t) => t.id));
  store.topics = store.topics.filter((t) => t.subjectId !== id);
  store.learningMaterials = store.learningMaterials.filter(
    (m) => m.subjectId !== id && !removedTopicIds.has(m.topicId)
  );
  store.assessments = store.assessments.filter(
    (a) => a.subjectId !== id && !removedTopicIds.has(a.topicId)
  );
  store.arVrActivities = store.arVrActivities.filter(
    (act) => act.subjectId !== id && !removedTopicIds.has(act.topicId)
  );
  return saveStore(store);
}

// ===========================================================================
// TOPIC & SUBTOPIC CRUD
// ===========================================================================
export function listTopics(subjectId?: string): Topic[] {
  const all = loadStore().topics;
  return subjectId ? all.filter((t) => t.subjectId === subjectId) : all;
}

export function createTopic(input: {
  subjectId: string;
  name: string;
  subtopicsText: string;
  description: string;
}): { ok: true; topic: Topic } | { ok: false; error: string } {
  const name = input.name.trim();
  if (!input.subjectId) return { ok: false, error: 'Select a parent subject.' };
  if (name.length < 2) return { ok: false, error: 'Topic name must be at least 2 characters.' };

  const store = loadStore();
  if (!store.subjects.some((s) => s.id === input.subjectId)) {
    return { ok: false, error: 'Parent subject no longer exists.' };
  }

  const subtopics = input.subtopicsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const ts = nowIso();
  const topic: Topic = {
    id: generateId('top'),
    subjectId: input.subjectId,
    name,
    subtopics,
    description: input.description.trim() || 'Core curriculum unit.',
    createdAt: ts,
    updatedAt: ts,
  };
  store.topics.push(topic);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, topic } : saved;
}

export function updateTopic(
  id: string,
  input: { subjectId: string; name: string; subtopicsText: string; description: string }
): { ok: true; topic: Topic } | { ok: false; error: string } {
  const name = input.name.trim();
  if (!input.subjectId) return { ok: false, error: 'Select a parent subject.' };
  if (name.length < 2) return { ok: false, error: 'Topic name must be at least 2 characters.' };

  const store = loadStore();
  const idx = store.topics.findIndex((t) => t.id === id);
  if (idx === -1) return { ok: false, error: 'Topic not found.' };

  const subtopics = input.subtopicsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  store.topics[idx] = {
    ...store.topics[idx],
    subjectId: input.subjectId,
    name,
    subtopics,
    description: input.description.trim() || store.topics[idx].description,
    updatedAt: nowIso(),
  };

  const saved = saveStore(store);
  return saved.ok ? { ok: true, topic: store.topics[idx] } : saved;
}

export function deleteTopic(id: string): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  if (!store.topics.some((t) => t.id === id)) {
    return { ok: false, error: 'Topic not found.' };
  }
  store.topics = store.topics.filter((t) => t.id !== id);
  store.learningMaterials = store.learningMaterials.filter((m) => m.topicId !== id);
  store.assessments = store.assessments.filter((a) => a.topicId !== id);
  store.arVrActivities = store.arVrActivities.filter((act) => act.topicId !== id);
  return saveStore(store);
}

// ===========================================================================
// LEARNING MATERIALS CRUD
// ===========================================================================
export function listLearningMaterials(subjectId?: string, topicId?: string): LearningMaterial[] {
  return loadStore().learningMaterials.filter((m) => {
    if (subjectId && m.subjectId !== subjectId) return false;
    if (topicId && m.topicId !== topicId) return false;
    return true;
  });
}

export function createLearningMaterial(input: {
  subjectId: string;
  topicId: string;
  subtopic?: string;
  title: string;
  materialType: LearningMaterialType;
  content: string;
}): { ok: true; material: LearningMaterial } | { ok: false; error: string } {
  const title = input.title.trim();
  const content = input.content.trim();
  if (!input.subjectId || !input.topicId) {
    return { ok: false, error: 'Select both a Subject and Topic for this learning material.' };
  }
  if (title.length < 3) return { ok: false, error: 'Material title must be at least 3 characters.' };
  if (content.length < 10) return { ok: false, error: 'Material content must be at least 10 characters.' };

  const store = loadStore();
  const ts = nowIso();
  const material: LearningMaterial = {
    id: generateId('mat'),
    subjectId: input.subjectId,
    topicId: input.topicId,
    subtopic: (input.subtopic ?? '').trim(),
    title,
    materialType: input.materialType,
    content,
    createdAt: ts,
    updatedAt: ts,
  };
  store.learningMaterials.unshift(material);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, material } : saved;
}

export function updateLearningMaterial(
  id: string,
  input: {
    subjectId: string;
    topicId: string;
    subtopic?: string;
    title: string;
    materialType: LearningMaterialType;
    content: string;
  }
): { ok: true; material: LearningMaterial } | { ok: false; error: string } {
  const title = input.title.trim();
  const content = input.content.trim();
  if (!input.subjectId || !input.topicId) {
    return { ok: false, error: 'Select both a Subject and Topic.' };
  }
  if (title.length < 3) return { ok: false, error: 'Material title must be at least 3 characters.' };
  if (content.length < 10) return { ok: false, error: 'Material content must be at least 10 characters.' };

  const store = loadStore();
  const idx = store.learningMaterials.findIndex((m) => m.id === id);
  if (idx === -1) return { ok: false, error: 'Learning material not found.' };

  store.learningMaterials[idx] = {
    ...store.learningMaterials[idx],
    subjectId: input.subjectId,
    topicId: input.topicId,
    subtopic: (input.subtopic ?? '').trim(),
    title,
    materialType: input.materialType,
    content,
    updatedAt: nowIso(),
  };

  const saved = saveStore(store);
  return saved.ok ? { ok: true, material: store.learningMaterials[idx] } : saved;
}

export function deleteLearningMaterial(id: string): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  if (!store.learningMaterials.some((m) => m.id === id)) {
    return { ok: false, error: 'Learning material not found.' };
  }
  store.learningMaterials = store.learningMaterials.filter((m) => m.id !== id);
  return saveStore(store);
}

// ===========================================================================
// ASSESSMENTS, COGNITIVE DOMAINS, STUDENT ASSIGNMENT & MCQ CRUD
// ===========================================================================
export function listAssessments(onlyPublished = false): Assessment[] {
  const all = loadStore().assessments;
  return onlyPublished ? all.filter((a) => a.published) : all;
}

export function isAssessmentAssignedToStudent(asm: Assessment, studentRecordId: string): boolean {
  if (asm.assignmentScope === 'all') return true;
  return asm.assignedStudentIds.includes(studentRecordId);
}

export function listAssessmentsForStudent(studentRecordId: string): Assessment[] {
  return loadStore().assessments.filter(
    (a) => a.published && isAssessmentAssignedToStudent(a, studentRecordId)
  );
}

export function getAssessmentById(id: string): Assessment | null {
  return loadStore().assessments.find((a) => a.id === id) ?? null;
}

export function createAssessment(input: {
  title: string;
  subjectId: string;
  topicId: string;
  cognitiveSkill?: CognitiveSkill;
  description: string;
  durationMinutes: number;
  totalMarks: number;
  published?: boolean;
  assignmentScope?: AssignmentScope;
  assignedStudentIds?: string[];
}): { ok: true; assessment: Assessment } | { ok: false; error: string } {
  const title = input.title.trim();
  if (title.length < 3) return { ok: false, error: 'Assessment title must be at least 3 characters.' };
  if (!input.subjectId || !input.topicId) {
    return { ok: false, error: 'Please select both a Subject and Topic.' };
  }
  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 240) {
    return { ok: false, error: 'Test duration must be between 1 and 240 minutes.' };
  }
  if (!Number.isFinite(input.totalMarks) || input.totalMarks < 1 || input.totalMarks > 1000) {
    return { ok: false, error: 'Total marks must be between 1 and 1000.' };
  }

  const scope: AssignmentScope = input.assignmentScope === 'selected' ? 'selected' : 'all';
  const assignedStudentIds =
    scope === 'selected' ? [...new Set(input.assignedStudentIds ?? [])] : [];

  const store = loadStore();
  const ts = nowIso();
  const assessment: Assessment = {
    id: generateId('asm'),
    title,
    subjectId: input.subjectId,
    topicId: input.topicId,
    cognitiveSkill: input.cognitiveSkill ?? 'analytical_thinking',
    description: input.description.trim() || 'Objective cognitive evaluation.',
    durationMinutes: Math.round(input.durationMinutes),
    totalMarks: Math.round(input.totalMarks),
    published: Boolean(input.published),
    assignmentScope: scope,
    assignedStudentIds,
    questions: [],
    createdAt: ts,
    updatedAt: ts,
  };
  store.assessments.unshift(assessment);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, assessment } : saved;
}

export function updateAssessment(
  id: string,
  input: {
    title: string;
    subjectId: string;
    topicId: string;
    cognitiveSkill?: CognitiveSkill;
    description: string;
    durationMinutes: number;
    totalMarks: number;
    assignmentScope?: AssignmentScope;
    assignedStudentIds?: string[];
  }
): { ok: true; assessment: Assessment } | { ok: false; error: string } {
  const title = input.title.trim();
  if (title.length < 3) return { ok: false, error: 'Assessment title must be at least 3 characters.' };
  if (!input.subjectId || !input.topicId) {
    return { ok: false, error: 'Please select both a Subject and Topic.' };
  }
  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes < 1) {
    return { ok: false, error: 'Duration must be at least 1 minute.' };
  }
  if (!Number.isFinite(input.totalMarks) || input.totalMarks < 1) {
    return { ok: false, error: 'Total marks must be at least 1.' };
  }

  const store = loadStore();
  const idx = store.assessments.findIndex((a) => a.id === id);
  if (idx === -1) return { ok: false, error: 'Assessment not found.' };

  const nextScope: AssignmentScope =
    input.assignmentScope !== undefined
      ? input.assignmentScope
      : store.assessments[idx].assignmentScope;
  const nextAssigned =
    nextScope === 'all'
      ? []
      : input.assignedStudentIds !== undefined
        ? [...new Set(input.assignedStudentIds)]
        : store.assessments[idx].assignedStudentIds;

  store.assessments[idx] = {
    ...store.assessments[idx],
    title,
    subjectId: input.subjectId,
    topicId: input.topicId,
    cognitiveSkill: input.cognitiveSkill ?? store.assessments[idx].cognitiveSkill,
    description: input.description.trim() || store.assessments[idx].description,
    durationMinutes: Math.round(input.durationMinutes),
    totalMarks: Math.round(input.totalMarks),
    assignmentScope: nextScope,
    assignedStudentIds: nextAssigned,
    updatedAt: nowIso(),
  };

  const saved = saveStore(store);
  return saved.ok ? { ok: true, assessment: store.assessments[idx] } : saved;
}

export function assignAssessmentToStudents(
  assessmentId: string,
  assignmentScope: AssignmentScope,
  assignedStudentIds: string[]
): { ok: true; assessment: Assessment } | { ok: false; error: string } {
  const store = loadStore();
  const idx = store.assessments.findIndex((a) => a.id === assessmentId);
  if (idx === -1) return { ok: false, error: 'Assessment not found.' };

  store.assessments[idx].assignmentScope = assignmentScope;
  store.assessments[idx].assignedStudentIds =
    assignmentScope === 'selected' ? [...new Set(assignedStudentIds)] : [];
  store.assessments[idx].updatedAt = nowIso();

  const saved = saveStore(store);
  return saved.ok ? { ok: true, assessment: store.assessments[idx] } : saved;
}

export function toggleStudentAssignment(
  assessmentId: string,
  studentRecordId: string,
  assigned: boolean
): { ok: true; assessment: Assessment } | { ok: false; error: string } {
  const store = loadStore();
  const idx = store.assessments.findIndex((a) => a.id === assessmentId);
  if (idx === -1) return { ok: false, error: 'Assessment not found.' };

  const asm = store.assessments[idx];
  if (asm.assignmentScope === 'all' && !assigned) {
    // Convert from 'all' to all-except-this-student so individual control works smoothly
    asm.assignmentScope = 'selected';
    asm.assignedStudentIds = store.students
      .map((s) => s.id)
      .filter((id) => id !== studentRecordId);
  } else if (assigned) {
    if (asm.assignmentScope === 'selected' && !asm.assignedStudentIds.includes(studentRecordId)) {
      asm.assignedStudentIds.push(studentRecordId);
    }
  } else {
    asm.assignedStudentIds = asm.assignedStudentIds.filter((id) => id !== studentRecordId);
  }

  asm.updatedAt = nowIso();
  const saved = saveStore(store);
  return saved.ok ? { ok: true, assessment: asm } : saved;
}

export function togglePublishAssessment(
  id: string,
  published: boolean
): { ok: true; assessment: Assessment } | { ok: false; error: string } {
  const store = loadStore();
  const idx = store.assessments.findIndex((a) => a.id === id);
  if (idx === -1) return { ok: false, error: 'Assessment not found.' };

  if (published && store.assessments[idx].questions.length === 0) {
    return {
      ok: false,
      error: 'Add at least 1 MCQ question before publishing this assessment to students.',
    };
  }

  store.assessments[idx].published = published;
  store.assessments[idx].updatedAt = nowIso();
  const saved = saveStore(store);
  return saved.ok ? { ok: true, assessment: store.assessments[idx] } : saved;
}

export function deleteAssessment(id: string): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  if (!store.assessments.some((a) => a.id === id)) {
    return { ok: false, error: 'Assessment not found.' };
  }
  store.assessments = store.assessments.filter((a) => a.id !== id);
  return saveStore(store);
}

export function addQuestionToAssessment(
  assessmentId: string,
  input: {
    questionType?: QuestionType;
    text: string;
    options: [string, string, string, string];
    correctOptionIndex: 0 | 1 | 2 | 3;
    marks: number;
    cognitiveSkill?: CognitiveSkill;
    explanation?: string;
    syncTotalMarks?: boolean;
  }
): { ok: true; question: McqQuestion } | { ok: false; error: string } {
  const questionType: QuestionType = input.questionType === 'subjective' ? 'subjective' : 'mcq';
  const text = input.text.trim();
  const cleanOpts = (
    questionType === 'subjective'
      ? ['', '', '', '']
      : input.options.map((o) => o.trim())
  ) as [string, string, string, string];
  if (text.length < 4) return { ok: false, error: 'Question text must be at least 4 characters.' };
  if (questionType === 'mcq' && cleanOpts.some((o) => o.length === 0)) {
    return { ok: false, error: 'All four answer options (A, B, C, D) are required.' };
  }
  if (!Number.isFinite(input.marks) || input.marks <= 0) {
    return { ok: false, error: 'Question marks must be a positive number.' };
  }

  const store = loadStore();
  const asm = store.assessments.find((a) => a.id === assessmentId);
  if (!asm) return { ok: false, error: 'Assessment not found.' };

  const previousQuestionSum = asm.questions.reduce((s, q) => s + q.marks, 0);
  const question: McqQuestion = {
    id: generateId('q'),
    assessmentId,
    questionType,
    text,
    options: cleanOpts,
    correctOptionIndex: questionType === 'subjective' ? 0 : input.correctOptionIndex,
    marks: Number(input.marks),
    cognitiveSkill: input.cognitiveSkill ?? asm.cognitiveSkill,
    explanation: input.explanation?.trim() || '',
  };

  asm.questions.push(question);
  const newSum = previousQuestionSum + question.marks;
  if (input.syncTotalMarks || asm.totalMarks === previousQuestionSum) {
    asm.totalMarks = newSum;
  }
  asm.updatedAt = nowIso();

  const saved = saveStore(store);
  return saved.ok ? { ok: true, question } : saved;
}

export function updateQuestionInAssessment(
  assessmentId: string,
  questionId: string,
  input: {
    questionType?: QuestionType;
    text: string;
    options: [string, string, string, string];
    correctOptionIndex: 0 | 1 | 2 | 3;
    marks: number;
    cognitiveSkill?: CognitiveSkill;
    explanation?: string;
  }
): { ok: true; question: McqQuestion } | { ok: false; error: string } {
  const questionType: QuestionType = input.questionType === 'subjective' ? 'subjective' : 'mcq';
  const text = input.text.trim();
  const cleanOpts = (
    questionType === 'subjective'
      ? ['', '', '', '']
      : input.options.map((o) => o.trim())
  ) as [string, string, string, string];
  if (text.length < 4) return { ok: false, error: 'Question text must be at least 4 characters.' };
  if (questionType === 'mcq' && cleanOpts.some((o) => o.length === 0)) {
    return { ok: false, error: 'All four answer options (A, B, C, D) are required.' };
  }
  if (!Number.isFinite(input.marks) || input.marks <= 0) {
    return { ok: false, error: 'Question marks must be a positive number.' };
  }

  const store = loadStore();
  const asm = store.assessments.find((a) => a.id === assessmentId);
  if (!asm) return { ok: false, error: 'Assessment not found.' };

  const previousQuestionSum = asm.questions.reduce((s, q) => s + q.marks, 0);
  const qIdx = asm.questions.findIndex((q) => q.id === questionId);
  if (qIdx === -1) return { ok: false, error: 'Question not found.' };

  asm.questions[qIdx] = {
    ...asm.questions[qIdx],
    questionType,
    text,
    options: cleanOpts,
    correctOptionIndex: questionType === 'subjective' ? 0 : input.correctOptionIndex,
    marks: Number(input.marks),
    cognitiveSkill: input.cognitiveSkill ?? asm.questions[qIdx].cognitiveSkill,
    explanation: input.explanation?.trim() || '',
  };

  const newSum = asm.questions.reduce((s, q) => s + q.marks, 0);
  if (asm.totalMarks === previousQuestionSum) {
    asm.totalMarks = newSum;
  }
  asm.updatedAt = nowIso();

  const saved = saveStore(store);
  return saved.ok ? { ok: true, question: asm.questions[qIdx] } : saved;
}

export function deleteQuestionFromAssessment(
  assessmentId: string,
  questionId: string
): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  const asm = store.assessments.find((a) => a.id === assessmentId);
  if (!asm) return { ok: false, error: 'Assessment not found.' };

  const previousSum = asm.questions.reduce((s, q) => s + q.marks, 0);
  asm.questions = asm.questions.filter((q) => q.id !== questionId);
  const newSum = asm.questions.reduce((s, q) => s + q.marks, 0);
  if (asm.totalMarks === previousSum && newSum > 0) {
    asm.totalMarks = newSum;
  }
  if (asm.questions.length === 0) {
    asm.published = false;
  }
  asm.updatedAt = nowIso();
  return saveStore(store);
}

// ===========================================================================
// SUBMISSIONS, AUTOMATIC SKILL EVALUATION & TEACHER EVALUATION
// ===========================================================================
export function listSubmissions(studentRecordId?: string): TestSubmission[] {
  const all = loadStore().submissions;
  const filtered = studentRecordId
    ? all.filter((s) => s.studentRecordId === studentRecordId)
    : all;
  return [...filtered].sort(
    (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
  );
}

export function getSubmissionById(id: string): TestSubmission | null {
  return loadStore().submissions.find((s) => s.id === id) ?? null;
}

export function getLatestSubmissionForTest(
  assessmentId: string,
  studentRecordId?: string
): TestSubmission | null {
  const activeId = studentRecordId ?? loadStore().activeStudentId;
  if (!activeId) return null;
  return (
    listSubmissions(activeId).find((s) => s.assessmentId === assessmentId) ?? null
  );
}

export function getStudentSkillSummary(studentRecordId: string): SkillScoreBreakdown[] {
  const subs = listSubmissions(studentRecordId);
  const allAnswers: SubmittedAnswerRecord[] = subs.flatMap((s) => s.answers);
  const aggregated = new Map<
    CognitiveSkill,
    { earnedMarks: number; maxMarks: number; questionCount: number; correctCount: number }
  >();

  for (const skill of ALL_COGNITIVE_SKILLS) {
    aggregated.set(skill, { earnedMarks: 0, maxMarks: 0, questionCount: 0, correctCount: 0 });
  }

  for (const ans of allAnswers) {
    const skill = isCognitiveSkill(ans.cognitiveSkill) ? ans.cognitiveSkill : 'analytical_thinking';
    const entry = aggregated.get(skill)!;
    entry.earnedMarks += ans.awardedMarks;
    entry.maxMarks += ans.marks;
    entry.questionCount += 1;
    if (ans.isCorrect) entry.correctCount += 1;
  }

  return ALL_COGNITIVE_SKILLS.map((skill) => {
    const entry = aggregated.get(skill)!;
    return {
      skill,
      label: COGNITIVE_SKILL_LABELS[skill],
      earnedMarks: Math.round(entry.earnedMarks * 10) / 10,
      maxMarks: Math.round(entry.maxMarks * 10) / 10,
      percentage:
        entry.maxMarks > 0 ? Math.min(100, Math.round((entry.earnedMarks / entry.maxMarks) * 100)) : 0,
      questionCount: entry.questionCount,
      correctCount: entry.correctCount,
    };
  });
}

export function submitTestAttempt(params: {
  assessmentId: string;
  studentRecordId?: string;
  selectedAnswers: Record<string, number | null>;
  subjectiveAnswers?: Record<string, string>;
  questionTimes: Record<string, number>;
  durationSecondsUsed: number;
  autoSubmitted: boolean;
  submissionToken?: string;
  customReportId?: string;
}): { ok: true; submission: TestSubmission } | { ok: false; error: string } {
  const store = loadStore();
  const assessment = store.assessments.find((a) => a.id === params.assessmentId);
  if (!assessment) return { ok: false, error: 'Assessment not found.' };
  if (!assessment.published) {
    return { ok: false, error: 'This assessment is unpublished and cannot be submitted.' };
  }

  const targetStudentId = params.studentRecordId ?? store.activeStudentId;
  const student = targetStudentId
    ? store.students.find((s) => s.id === targetStudentId) ?? null
    : null;
  if (!student) {
    return {
      ok: false,
      error: 'No student profile selected. Select your student profile in the Student Portal first.',
    };
  }

  if (!isAssessmentAssignedToStudent(assessment, student.id)) {
    return {
      ok: false,
      error: 'This assessment is not assigned to the selected student profile.',
    };
  }

  if (params.submissionToken && store.submissions.some((s) => s.id === params.submissionToken)) {
    const existing = store.submissions.find((s) => s.id === params.submissionToken)!;
    return { ok: true, submission: existing };
  }

  const subject = store.subjects.find((s) => s.id === assessment.subjectId);
  const topic = store.topics.find((t) => t.id === assessment.topicId);

  let rawEarned = 0;
  let questionMaxSum = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;

  const answerRecords: SubmittedAnswerRecord[] = assessment.questions.map((q) => {
    const qType: QuestionType = q.questionType === 'subjective' ? 'subjective' : 'mcq';
    questionMaxSum += q.marks;

    if (qType === 'subjective') {
      const subjText = (params.subjectiveAnswers?.[q.id] ?? '').trim();
      if (!subjText) {
        unansweredCount++;
      }
      return {
        questionId: q.id,
        questionType: 'subjective',
        questionText: q.text,
        options: ['', '', '', ''],
        correctOptionIndex: 0,
        selectedOptionIndex: null,
        subjectiveAnswerText: subjText,
        marks: q.marks,
        awardedMarks: 0,
        isCorrect: false,
        cognitiveSkill: isCognitiveSkill(q.cognitiveSkill)
          ? q.cognitiveSkill
          : assessment.cognitiveSkill,
        explanation: q.explanation ?? '',
        timeSpentSeconds: Math.max(0, Math.round(params.questionTimes[q.id] ?? 0)),
      };
    }

    const rawSelected = params.selectedAnswers[q.id];
    const selectedOptionIndex =
      typeof rawSelected === 'number' && rawSelected >= 0 && rawSelected <= 3 ? rawSelected : null;
    const isCorrect = selectedOptionIndex !== null && selectedOptionIndex === q.correctOptionIndex;
    const awardedMarks = isCorrect ? q.marks : 0;

    rawEarned += awardedMarks;

    if (selectedOptionIndex === null) {
      unansweredCount++;
    } else if (isCorrect) {
      correctCount++;
    } else {
      incorrectCount++;
    }

    return {
      questionId: q.id,
      questionType: 'mcq',
      questionText: q.text,
      options: [...q.options] as [string, string, string, string],
      correctOptionIndex: q.correctOptionIndex,
      selectedOptionIndex,
      marks: q.marks,
      awardedMarks,
      isCorrect,
      cognitiveSkill: isCognitiveSkill(q.cognitiveSkill)
        ? q.cognitiveSkill
        : assessment.cognitiveSkill,
      explanation: q.explanation ?? '',
      timeSpentSeconds: Math.max(0, Math.round(params.questionTimes[q.id] ?? 0)),
    };
  });

  const configuredTotal = assessment.totalMarks > 0 ? assessment.totalMarks : questionMaxSum;
  const obtainedMarks =
    questionMaxSum > 0 && configuredTotal !== questionMaxSum
      ? Math.round((rawEarned / questionMaxSum) * configuredTotal * 10) / 10
      : Math.round(rawEarned * 10) / 10;

  const percentage =
    configuredTotal > 0 ? Math.min(100, Math.round((obtainedMarks / configuredTotal) * 100)) : 0;

  const skillBreakdown = computeSkillBreakdown(answerRecords, assessment.cognitiveSkill);

  const subId = params.submissionToken || generateId('subm');
  const customRep = (params.customReportId ?? '').trim();
  const reportId = customRep || subId;

  if (store.submissions.some((s) => s.id === subId)) {
    return { ok: false, error: 'A submission with that ID already exists.' };
  }

  const submission: TestSubmission = {
    id: subId,
    reportId,
    assessmentId: assessment.id,
    assessmentTitle: assessment.title,
    subjectId: assessment.subjectId,
    subjectName: subject?.name ?? 'General Subject',
    topicId: assessment.topicId,
    topicName: topic?.name ?? 'Core Topic',
    studentRecordId: student.id,
    studentId: student.studentId,
    studentName: student.fullName,
    studentCourse: student.gradeOrCourse,
    totalMarks: configuredTotal,
    obtainedMarks,
    percentage,
    correctCount,
    incorrectCount,
    unansweredCount,
    durationSecondsUsed: Math.max(1, Math.round(params.durationSecondsUsed)),
    totalAllocatedSeconds: assessment.durationMinutes * 60,
    submittedAt: nowIso(),
    autoSubmitted: params.autoSubmitted,
    status: 'Auto-Evaluated',
    teacherRemarks: '',
    skillBreakdown,
    answers: answerRecords,
  };

  store.submissions.unshift(submission);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, submission } : saved;
}

export function updateSubmissionEvaluation(
  submissionId: string,
  input: {
    teacherRemarks: string;
    reportId?: string;
    awardedMarksByQuestion?: Record<string, number>;
  }
): { ok: true; submission: TestSubmission } | { ok: false; error: string } {
  const store = loadStore();
  const idx = store.submissions.findIndex((s) => s.id === submissionId);
  if (idx === -1) return { ok: false, error: 'Submission not found.' };

  const subm = store.submissions[idx];
  const newReportId = input.reportId !== undefined ? input.reportId.trim() : subm.reportId;
  if (!newReportId) {
    return { ok: false, error: 'Report ID cannot be empty.' };
  }
  if (
    store.submissions.some(
      (s) => s.id !== submissionId && s.reportId.trim().toLowerCase() === newReportId.toLowerCase()
    )
  ) {
    return { ok: false, error: 'Another submission already uses that Report ID.' };
  }

  subm.reportId = newReportId;
  if (input.awardedMarksByQuestion) {
    subm.answers = subm.answers.map((ans) => {
      const override = input.awardedMarksByQuestion?.[ans.questionId];
      if (typeof override === 'number' && Number.isFinite(override)) {
        const clamped = Math.max(0, Math.min(ans.marks, override));
        return {
          ...ans,
          awardedMarks: clamped,
          isCorrect: ans.questionType === 'subjective' ? clamped >= ans.marks : clamped > 0 && ans.isCorrect,
        };
      }
      return ans;
    });
    const rawSum = subm.answers.reduce((s, a) => s + a.awardedMarks, 0);
    const questionMax = subm.answers.reduce((s, a) => s + a.marks, 0);
    subm.obtainedMarks =
      questionMax > 0 && subm.totalMarks !== questionMax
        ? Math.round((rawSum / questionMax) * subm.totalMarks * 10) / 10
        : Math.round(rawSum * 10) / 10;
    subm.percentage =
      subm.totalMarks > 0
        ? Math.min(100, Math.round((subm.obtainedMarks / subm.totalMarks) * 100))
        : 0;
    subm.correctCount = subm.answers.filter((a) => a.isCorrect).length;
    subm.skillBreakdown = computeSkillBreakdown(subm.answers);
  }

  subm.teacherRemarks = input.teacherRemarks.trim();
  subm.status = 'Teacher Reviewed';
  store.submissions[idx] = subm;

  const saved = saveStore(store);
  return saved.ok ? { ok: true, submission: subm } : saved;
}

// ===========================================================================
// AR & VR ACTIVITIES & STUDENT-SCOPED PROGRESS CRUD
// ===========================================================================
export function listArVrActivities(onlyPublished = false): ArVrActivity[] {
  const all = loadStore().arVrActivities;
  return onlyPublished ? all.filter((a) => a.published) : all;
}

export function createArVrActivity(input: {
  title: string;
  mode: ArVrMode;
  scenePreset: ArVrScenePreset;
  subjectId: string;
  topicId: string;
  description: string;
  objectivesText: string;
  instructions: string;
  published: boolean;
  quizQuestions: ArVrQuizQuestion[];
}): { ok: true; activity: ArVrActivity } | { ok: false; error: string } {
  const title = input.title.trim();
  if (title.length < 3) return { ok: false, error: 'Activity title must be at least 3 characters.' };
  if (!input.subjectId || !input.topicId) {
    return { ok: false, error: 'Select both a Subject and Topic for this AR/VR activity.' };
  }

  const objectives = input.objectivesText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const store = loadStore();
  const ts = nowIso();
  const activity: ArVrActivity = {
    id: generateId('arvr'),
    title,
    mode: input.mode,
    scenePreset: input.scenePreset,
    subjectId: input.subjectId,
    topicId: input.topicId,
    description: input.description.trim() || 'Interactive 3D & WebXR learning experience.',
    learningObjectives: objectives.length ? objectives : ['Explore interactive 3D spatial model'],
    instructions:
      input.instructions.trim() ||
      'Drag to orbit the 3D scene, inspect components, or launch WebXR where supported.',
    published: input.published,
    quizQuestions: input.quizQuestions,
    createdAt: ts,
    updatedAt: ts,
  };

  store.arVrActivities.unshift(activity);
  const saved = saveStore(store);
  return saved.ok ? { ok: true, activity } : saved;
}

export function updateArVrActivity(
  id: string,
  input: {
    title: string;
    mode: ArVrMode;
    scenePreset: ArVrScenePreset;
    subjectId: string;
    topicId: string;
    description: string;
    objectivesText: string;
    instructions: string;
    quizQuestions?: ArVrQuizQuestion[];
  }
): { ok: true; activity: ArVrActivity } | { ok: false; error: string } {
  const title = input.title.trim();
  if (title.length < 3) return { ok: false, error: 'Activity title must be at least 3 characters.' };

  const store = loadStore();
  const idx = store.arVrActivities.findIndex((a) => a.id === id);
  if (idx === -1) return { ok: false, error: 'AR/VR activity not found.' };

  const objectives = input.objectivesText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  store.arVrActivities[idx] = {
    ...store.arVrActivities[idx],
    title,
    mode: input.mode,
    scenePreset: input.scenePreset,
    subjectId: input.subjectId,
    topicId: input.topicId,
    description: input.description.trim() || store.arVrActivities[idx].description,
    learningObjectives: objectives.length
      ? objectives
      : store.arVrActivities[idx].learningObjectives,
    instructions: input.instructions.trim() || store.arVrActivities[idx].instructions,
    quizQuestions: input.quizQuestions ?? store.arVrActivities[idx].quizQuestions,
    updatedAt: nowIso(),
  };

  const saved = saveStore(store);
  return saved.ok ? { ok: true, activity: store.arVrActivities[idx] } : saved;
}

export function togglePublishArVrActivity(
  id: string,
  published: boolean
): { ok: true; activity: ArVrActivity } | { ok: false; error: string } {
  const store = loadStore();
  const idx = store.arVrActivities.findIndex((a) => a.id === id);
  if (idx === -1) return { ok: false, error: 'AR/VR activity not found.' };

  store.arVrActivities[idx].published = published;
  store.arVrActivities[idx].updatedAt = nowIso();
  const saved = saveStore(store);
  return saved.ok ? { ok: true, activity: store.arVrActivities[idx] } : saved;
}

export function deleteArVrActivity(id: string): { ok: true } | { ok: false; error: string } {
  const store = loadStore();
  if (!store.arVrActivities.some((a) => a.id === id)) {
    return { ok: false, error: 'AR/VR activity not found.' };
  }
  store.arVrActivities = store.arVrActivities.filter((a) => a.id !== id);
  for (const key of Object.keys(store.arVrProgress)) {
    if (key === id || key.endsWith(`:${id}`)) {
      delete store.arVrProgress[key];
    }
  }
  return saveStore(store);
}

function arVrKey(studentRecordId: string, activityId: string): string {
  return `${studentRecordId}:${activityId}`;
}

export function getArVrProgressForStudent(
  studentRecordId: string
): Record<string, ArVrProgressRecord> {
  const store = loadStore();
  const map: Record<string, ArVrProgressRecord> = {};
  for (const [key, rec] of Object.entries(store.arVrProgress)) {
    if (rec.studentRecordId === studentRecordId || key.startsWith(`${studentRecordId}:`)) {
      map[rec.activityId] = rec;
    }
  }
  return map;
}

export function recordArVrLaunch(
  activityId: string,
  studentRecordId?: string
): ArVrProgressRecord | null {
  const store = loadStore();
  const sid = studentRecordId ?? store.activeStudentId;
  if (!sid) return null;

  const key = arVrKey(sid, activityId);
  const existing = store.arVrProgress[key];
  const next: ArVrProgressRecord = {
    activityId,
    studentRecordId: sid,
    launchedCount: (existing?.launchedCount ?? 0) + 1,
    completed: existing?.completed ?? false,
    completedAt: existing?.completedAt,
    lastVisitedAt: nowIso(),
    quizScore: existing?.quizScore,
    quizTotal: existing?.quizTotal,
  };
  store.arVrProgress[key] = next;
  saveStore(store);
  return next;
}

// ===========================================================================
// JSON ASSIGNMENT & RESULT TRANSFER (PORTABLE TEACHER <-> STUDENT EXCHANGE)
// ===========================================================================
export function isAssignmentImportedForStudent(
  assessmentId: string,
  studentRecordId: string
): boolean {
  const imported = loadStore().importedAssignments ?? [];
  return imported.some(
    (rec) => rec.assignmentId === assessmentId && rec.studentRecordId === studentRecordId
  );
}

export function downloadJsonFile(filename: string, payload: unknown): void {
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildAssignmentTransferPackage(
  assessmentId: string,
  studentRecordId: string
): { ok: true; data: AssignmentTransferPackage; filename: string } | { ok: false; error: string } {
  const store = loadStore();
  const assessment = store.assessments.find((a) => a.id === assessmentId);
  if (!assessment) {
    return { ok: false, error: 'Selected assessment was not found.' };
  }
  if (assessment.questions.length === 0) {
    return { ok: false, error: 'Add at least 1 question before exporting this assignment.' };
  }

  const student = store.students.find((s) => s.id === studentRecordId);
  if (!student) {
    return { ok: false, error: 'Select a valid student profile before exporting the assignment.' };
  }

  const subject = store.subjects.find((s) => s.id === assessment.subjectId);
  const topic = store.topics.find((t) => t.id === assessment.topicId);

  const pkg: AssignmentTransferPackage = {
    packageType: 'beyond_marks_assignment',
    schemaVersion: 1,
    exportedAt: nowIso(),
    assignmentId: assessment.id,
    title: assessment.title,
    studentId: student.studentId,
    studentRecordId: student.id,
    studentName: student.fullName,
    studentCourse: student.gradeOrCourse,
    subject: {
      id: subject?.id ?? assessment.subjectId,
      name: subject?.name ?? 'General Subject',
      code: subject?.code ?? 'GEN-101',
      description: subject?.description ?? '',
    },
    topic: {
      id: topic?.id ?? assessment.topicId,
      subjectId: topic?.subjectId ?? assessment.subjectId,
      name: topic?.name ?? 'Core Topic',
      subtopics: topic?.subtopics ?? [],
      description: topic?.description ?? '',
    },
    cognitiveSkill: assessment.cognitiveSkill,
    durationMinutes: assessment.durationMinutes,
    totalMarks: assessment.totalMarks,
    instructions: assessment.description,
    questions: assessment.questions.map((q) => ({
      id: q.id,
      questionType: q.questionType === 'subjective' ? 'subjective' : 'mcq',
      text: q.text,
      options: [...q.options] as [string, string, string, string],
      correctOptionIndex: q.correctOptionIndex,
      marks: q.marks,
      cognitiveSkill: q.cognitiveSkill,
      explanation: q.explanation ?? '',
    })),
  };

  const safeStudent = student.studentId.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 24);
  const safeTitle = assessment.title.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 32);
  const filename = `BeyondMarks_Assignment_${safeStudent}_${safeTitle}.json`;

  return { ok: true, data: pkg, filename };
}

export function importAssignmentPackage(
  rawJsonText: string,
  activeStudentRecordId: string
): { ok: true; assessment: Assessment; title: string } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Please select a valid assignment JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid assignment file structure.' };
  }

  const pkg = parsed as Partial<AssignmentTransferPackage>;
  if (pkg.packageType !== 'beyond_marks_assignment') {
    return {
      ok: false,
      error: 'Unsupported file type. Please select an Assignment JSON file exported from Teacher Portal.',
    };
  }

  const assignmentId = sanitizeString(pkg.assignmentId);
  const title = sanitizeString(pkg.title);
  const assignedStudentId = sanitizeString(pkg.studentId);
  if (!assignmentId || !title || !assignedStudentId) {
    return { ok: false, error: 'Assignment JSON is missing required assignmentId, title, or studentId.' };
  }

  if (
    typeof pkg.durationMinutes !== 'number' ||
    !Number.isFinite(pkg.durationMinutes) ||
    pkg.durationMinutes <= 0 ||
    typeof pkg.totalMarks !== 'number' ||
    !Number.isFinite(pkg.totalMarks) ||
    pkg.totalMarks <= 0
  ) {
    return { ok: false, error: 'Assignment JSON has invalid duration or total marks.' };
  }

  if (!Array.isArray(pkg.questions) || pkg.questions.length === 0) {
    return { ok: false, error: 'Assignment JSON contains no questions.' };
  }

  const validatedQuestions: McqQuestion[] = [];
  for (const rawQ of pkg.questions) {
    if (!rawQ || typeof rawQ !== 'object') {
      return { ok: false, error: 'Assignment JSON contains a malformed question entry.' };
    }
    const qId = sanitizeString(rawQ.id);
    const qText = sanitizeString(rawQ.text);
    const qType: QuestionType = rawQ.questionType === 'subjective' ? 'subjective' : 'mcq';
    const qMarks = typeof rawQ.marks === 'number' && Number.isFinite(rawQ.marks) && rawQ.marks > 0 ? rawQ.marks : 0;
    if (!qId || !qText || qMarks <= 0) {
      return { ok: false, error: 'Every question in the assignment JSON must include id, text, and positive marks.' };
    }
    if (qType === 'mcq') {
      if (
        !Array.isArray(rawQ.options) ||
        rawQ.options.length !== 4 ||
        rawQ.options.some((opt) => typeof opt !== 'string' || opt.trim().length === 0)
      ) {
        return { ok: false, error: `Question "${qText.slice(0, 40)}" must provide 4 non-empty options.` };
      }
      if (
        rawQ.correctOptionIndex !== 0 &&
        rawQ.correctOptionIndex !== 1 &&
        rawQ.correctOptionIndex !== 2 &&
        rawQ.correctOptionIndex !== 3
      ) {
        return { ok: false, error: `Question "${qText.slice(0, 40)}" has an invalid correct answer index.` };
      }
    }
    validatedQuestions.push({
      id: qId,
      assessmentId: assignmentId,
      questionType: qType,
      text: qText,
      options: (
        qType === 'subjective'
          ? ['', '', '', '']
          : rawQ.options.map((opt) => String(opt).trim())
      ) as [string, string, string, string],
      correctOptionIndex: qType === 'subjective' ? 0 : rawQ.correctOptionIndex,
      marks: qMarks,
      cognitiveSkill: isCognitiveSkill(rawQ.cognitiveSkill)
        ? rawQ.cognitiveSkill
        : isCognitiveSkill(pkg.cognitiveSkill)
          ? pkg.cognitiveSkill
          : 'analytical_thinking',
      explanation: sanitizeString(rawQ.explanation, ''),
    });
  }

  const store = loadStore();
  const activeStudent = store.students.find((s) => s.id === activeStudentRecordId);
  if (!activeStudent) {
    return { ok: false, error: 'Select a valid student profile before importing an assignment.' };
  }

  if (assignedStudentId.toLowerCase() !== activeStudent.studentId.trim().toLowerCase()) {
    return {
      ok: false,
      error: `Student ID mismatch: this assignment is assigned to "${assignedStudentId}", but your active profile ID is "${activeStudent.studentId}".`,
    };
  }

  const importedList = store.importedAssignments ?? [];
  if (
    importedList.some(
      (rec) => rec.studentRecordId === activeStudent.id && rec.assignmentId === assignmentId
    )
  ) {
    return {
      ok: false,
      error: `Duplicate import prevented: "${title}" has already been imported for ${activeStudent.fullName}.`,
    };
  }

  const ts = nowIso();
  // Ensure referenced subject & topic exist locally without overwriting existing teacher records
  const subjectId = sanitizeString(pkg.subject?.id, 'sub-imported');
  if (!store.subjects.some((s) => s.id === subjectId)) {
    store.subjects.push({
      id: subjectId,
      name: sanitizeString(pkg.subject?.name, 'Imported Subject'),
      code: sanitizeString(pkg.subject?.code, 'IMP-100'),
      description: sanitizeString(pkg.subject?.description, 'Imported assignment subject.'),
      createdAt: ts,
      updatedAt: ts,
    });
  }

  const topicId = sanitizeString(pkg.topic?.id, 'top-imported');
  if (!store.topics.some((t) => t.id === topicId)) {
    store.topics.push({
      id: topicId,
      subjectId,
      name: sanitizeString(pkg.topic?.name, 'Imported Topic'),
      subtopics: Array.isArray(pkg.topic?.subtopics)
        ? pkg.topic.subtopics.map((x) => String(x)).filter(Boolean)
        : [],
      description: sanitizeString(pkg.topic?.description, ''),
      createdAt: ts,
      updatedAt: ts,
    });
  }

  const existingIndex = store.assessments.findIndex((a) => a.id === assignmentId);
  let targetAssessment: Assessment;
  if (existingIndex === -1) {
    targetAssessment = {
      id: assignmentId,
      title,
      subjectId,
      topicId,
      cognitiveSkill: isCognitiveSkill(pkg.cognitiveSkill)
        ? pkg.cognitiveSkill
        : 'analytical_thinking',
      description: sanitizeString(pkg.instructions, 'Teacher-assigned cognitive assessment.'),
      durationMinutes: Math.round(pkg.durationMinutes),
      totalMarks: Math.round(pkg.totalMarks),
      published: true,
      assignmentScope: 'selected',
      assignedStudentIds: [activeStudent.id],
      questions: validatedQuestions,
      createdAt: ts,
      updatedAt: ts,
    };
    store.assessments.unshift(targetAssessment);
  } else {
    // Existing assessment (e.g. same-browser workflow): preserve teacher data & ensure student has access
    const existing = store.assessments[existingIndex];
    if (
      existing.assignmentScope === 'selected' &&
      !existing.assignedStudentIds.includes(activeStudent.id)
    ) {
      existing.assignedStudentIds.push(activeStudent.id);
    }
    if (!existing.published) {
      existing.published = true;
    }
    existing.updatedAt = ts;
    targetAssessment = existing;
  }

  importedList.unshift({
    assignmentId,
    studentRecordId: activeStudent.id,
    studentId: activeStudent.studentId,
    title: targetAssessment.title,
    importedAt: ts,
  });
  store.importedAssignments = importedList;

  const saved = saveStore(store);
  return saved.ok
    ? { ok: true, assessment: targetAssessment, title: targetAssessment.title }
    : saved;
}

export function buildResultTransferPackage(
  submissionId: string
): { ok: true; data: ResultTransferPackage; filename: string } | { ok: false; error: string } {
  const store = loadStore();
  const subm = store.submissions.find((s) => s.id === submissionId);
  if (!subm) {
    return { ok: false, error: 'Submission record not found.' };
  }

  const pkg: ResultTransferPackage = {
    packageType: 'beyond_marks_result',
    schemaVersion: 1,
    exportedAt: nowIso(),
    submissionId: subm.id,
    reportId: subm.reportId,
    assignmentId: subm.assessmentId,
    assignmentTitle: subm.assessmentTitle,
    subjectId: subm.subjectId,
    subjectName: subm.subjectName,
    topicId: subm.topicId,
    topicName: subm.topicName,
    studentId: subm.studentId,
    studentRecordId: subm.studentRecordId,
    studentName: subm.studentName,
    studentCourse: subm.studentCourse,
    answers: subm.answers,
    submittedAt: subm.submittedAt,
    durationSecondsUsed: subm.durationSecondsUsed,
    totalAllocatedSeconds: subm.totalAllocatedSeconds,
    obtainedMarks: subm.obtainedMarks,
    totalMarks: subm.totalMarks,
    percentage: subm.percentage,
    correctCount: subm.correctCount,
    incorrectCount: subm.incorrectCount,
    unansweredCount: subm.unansweredCount,
    completionStatus: 'Completed',
    status: subm.status,
    autoSubmitted: subm.autoSubmitted,
    skillBreakdown: subm.skillBreakdown,
    teacherRemarks: subm.teacherRemarks,
  };

  const safeStudent = subm.studentId.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 24);
  const safeTitle = subm.assessmentTitle.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 32);
  const filename = `BeyondMarks_Result_${safeStudent}_${safeTitle}.json`;

  return { ok: true, data: pkg, filename };
}

export function importResultPackage(
  rawJsonText: string
): { ok: true; submission: TestSubmission; alreadyExistedLocally: boolean } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Please select a valid result JSON file.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid result file structure.' };
  }

  const pkg = parsed as Partial<ResultTransferPackage>;
  if (pkg.packageType !== 'beyond_marks_result') {
    return {
      ok: false,
      error: 'Unsupported file type. Please select a Result JSON file exported from Student Portal.',
    };
  }

  const submissionId = sanitizeString(pkg.submissionId, generateId('subm'));
  const reportId = sanitizeString(pkg.reportId, submissionId);
  const assignmentId = sanitizeString(pkg.assignmentId);
  const studentId = sanitizeString(pkg.studentId);
  const submittedAt = sanitizeString(pkg.submittedAt);
  if (!submissionId || !assignmentId || !studentId || !submittedAt) {
    return {
      ok: false,
      error: 'Result JSON is missing required submissionId, assignmentId, studentId, or submittedAt.',
    };
  }

  if (
    typeof pkg.obtainedMarks !== 'number' ||
    !Number.isFinite(pkg.obtainedMarks) ||
    typeof pkg.totalMarks !== 'number' ||
    !Number.isFinite(pkg.totalMarks) ||
    pkg.totalMarks <= 0 ||
    typeof pkg.percentage !== 'number' ||
    !Number.isFinite(pkg.percentage)
  ) {
    return { ok: false, error: 'Result JSON contains invalid mark totals or percentage.' };
  }

  if (!Array.isArray(pkg.answers) || pkg.answers.length === 0) {
    return { ok: false, error: 'Result JSON contains no submitted answers.' };
  }

  const store = loadStore();
  const student = store.students.find(
    (s) => s.studentId.trim().toLowerCase() === studentId.toLowerCase()
  );
  if (!student) {
    return {
      ok: false,
      error: `Student ID mismatch: no enrolled student found with ID "${studentId}".`,
    };
  }

  const assessment = store.assessments.find((a) => a.id === assignmentId);
  if (!assessment) {
    return {
      ok: false,
      error: `Assignment ID mismatch: no assessment found matching "${assignmentId}".`,
    };
  }

  const importedResultIds = store.importedResultIds ?? [];
  if (importedResultIds.includes(submissionId) || store.submissions.some((s) => s.id === submissionId)) {
    return {
      ok: false,
      error: 'Duplicate submission rejected: this exact student submission has already been imported.',
    };
  }

  const existingById = store.submissions.find((s) => s.id === submissionId);
  if (existingById) {
    if (
      existingById.studentRecordId === student.id &&
      existingById.assessmentId === assessment.id &&
      existingById.submittedAt === submittedAt
    ) {
      // Same-browser workflow: existing local submission matches this exact file; mark as imported without overwriting
      importedResultIds.push(submissionId);
      store.importedResultIds = importedResultIds;
      const saved = saveStore(store);
      return saved.ok
        ? { ok: true, submission: existingById, alreadyExistedLocally: true }
        : saved;
    }
    return {
      ok: false,
      error: 'Duplicate submission ID conflict: another submission record already uses this ID.',
    };
  }

  // Prevent importing an identical timestamp submission under a different token
  if (
    store.submissions.some(
      (s) =>
        s.studentRecordId === student.id &&
        s.assessmentId === assessment.id &&
        s.submittedAt === submittedAt
    )
  ) {
    return {
      ok: false,
      error: 'Duplicate submission rejected: a result for this attempt is already recorded.',
    };
  }

  const subject = store.subjects.find((s) => s.id === assessment.subjectId);
  const topic = store.topics.find((t) => t.id === assessment.topicId);

  let rawEarned = 0;
  let questionMaxSum = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;

  const verifiedAnswers: SubmittedAnswerRecord[] = assessment.questions.map((origQ, idx) => {
    const incoming =
      pkg.answers!.find((a) => a && a.questionId === origQ.id) ?? pkg.answers![idx];
    const qType: QuestionType = origQ.questionType === 'subjective' ? 'subjective' : 'mcq';
    questionMaxSum += origQ.marks;

    if (qType === 'subjective') {
      const subjText = sanitizeString(incoming?.subjectiveAnswerText, '');
      const awarded =
        typeof incoming?.awardedMarks === 'number' && Number.isFinite(incoming.awardedMarks)
          ? Math.max(0, Math.min(origQ.marks, incoming.awardedMarks))
          : 0;
      const isCorrect = awarded >= origQ.marks;
      if (!subjText) unansweredCount++;
      else if (isCorrect) correctCount++;
      rawEarned += awarded;
      return {
        questionId: origQ.id,
        questionType: 'subjective',
        questionText: origQ.text,
        options: ['', '', '', ''],
        correctOptionIndex: 0,
        selectedOptionIndex: null,
        subjectiveAnswerText: subjText,
        marks: origQ.marks,
        awardedMarks: awarded,
        isCorrect,
        cognitiveSkill: origQ.cognitiveSkill,
        explanation: origQ.explanation ?? '',
        timeSpentSeconds: Math.max(0, Math.round(Number(incoming?.timeSpentSeconds ?? 0))),
      };
    }

    const sel =
      incoming &&
      typeof incoming.selectedOptionIndex === 'number' &&
      incoming.selectedOptionIndex >= 0 &&
      incoming.selectedOptionIndex <= 3
        ? incoming.selectedOptionIndex
        : null;
    const isCorrect = sel !== null && sel === origQ.correctOptionIndex;
    const awardedMarks = isCorrect ? origQ.marks : 0;
    rawEarned += awardedMarks;

    if (sel === null) unansweredCount++;
    else if (isCorrect) correctCount++;
    else incorrectCount++;

    return {
      questionId: origQ.id,
      questionType: 'mcq',
      questionText: origQ.text,
      options: [...origQ.options] as [string, string, string, string],
      correctOptionIndex: origQ.correctOptionIndex,
      selectedOptionIndex: sel,
      marks: origQ.marks,
      awardedMarks,
      isCorrect,
      cognitiveSkill: origQ.cognitiveSkill,
      explanation: origQ.explanation ?? '',
      timeSpentSeconds: Math.max(0, Math.round(Number(incoming?.timeSpentSeconds ?? 0))),
    };
  });

  const configuredTotal = assessment.totalMarks > 0 ? assessment.totalMarks : questionMaxSum;
  const obtainedMarks =
    questionMaxSum > 0 && configuredTotal !== questionMaxSum
      ? Math.round((rawEarned / questionMaxSum) * configuredTotal * 10) / 10
      : Math.round(rawEarned * 10) / 10;
  const percentage =
    configuredTotal > 0 ? Math.min(100, Math.round((obtainedMarks / configuredTotal) * 100)) : 0;

  const submission: TestSubmission = {
    id: submissionId,
    reportId,
    assessmentId: assessment.id,
    assessmentTitle: assessment.title,
    subjectId: assessment.subjectId,
    subjectName: subject?.name ?? sanitizeString(pkg.subjectName, 'General Subject'),
    topicId: assessment.topicId,
    topicName: topic?.name ?? sanitizeString(pkg.topicName, 'Core Topic'),
    studentRecordId: student.id,
    studentId: student.studentId,
    studentName: student.fullName,
    studentCourse: student.gradeOrCourse,
    totalMarks: configuredTotal,
    obtainedMarks,
    percentage,
    correctCount,
    incorrectCount,
    unansweredCount,
    durationSecondsUsed: Math.max(1, Math.round(Number(pkg.durationSecondsUsed ?? 1))),
    totalAllocatedSeconds: assessment.durationMinutes * 60,
    submittedAt,
    autoSubmitted: Boolean(pkg.autoSubmitted),
    status: pkg.status === 'Teacher Reviewed' ? 'Teacher Reviewed' : 'Auto-Evaluated',
    teacherRemarks: sanitizeString(pkg.teacherRemarks, ''),
    skillBreakdown: computeSkillBreakdown(verifiedAnswers, assessment.cognitiveSkill),
    answers: verifiedAnswers,
  };

  store.submissions.unshift(submission);
  importedResultIds.push(submissionId);
  store.importedResultIds = importedResultIds;

  const saved = saveStore(store);
  return saved.ok ? { ok: true, submission, alreadyExistedLocally: false } : saved;
}

export function completeArVrLesson(params: {
  activityId: string;
  studentRecordId?: string;
  quizScore?: number;
  quizTotal?: number;
}): ArVrProgressRecord | null {
  const store = loadStore();
  const sid = params.studentRecordId ?? store.activeStudentId;
  if (!sid) return null;

  const key = arVrKey(sid, params.activityId);
  const existing = store.arVrProgress[key];
  const ts = nowIso();
  const next: ArVrProgressRecord = {
    activityId: params.activityId,
    studentRecordId: sid,
    launchedCount: Math.max(1, existing?.launchedCount ?? 1),
    completed: true,
    completedAt: ts,
    lastVisitedAt: ts,
    quizScore: params.quizScore ?? existing?.quizScore,
    quizTotal: params.quizTotal ?? existing?.quizTotal,
  };
  store.arVrProgress[key] = next;
  saveStore(store);
  return next;
}

// ===========================================================================
// TEACHER ACCESS KEY (FRONTEND-ONLY ACCESS PROTECTION)
// ===========================================================================
const TEACHER_ACCESS_KEY_STORAGE = 'bm_teacher_access_key';
const TEACHER_SESSION_UNLOCKED = 'bm_teacher_session_unlocked';

export function isTeacherKeyConfigured(): boolean {
  try {
    const key = window.localStorage.getItem(TEACHER_ACCESS_KEY_STORAGE);
    return Boolean(key && key.trim().length > 0);
  } catch {
    return false;
  }
}

export function setupTeacherAccessKey(key: string): { ok: boolean; error?: string } {
  const trimmed = key.trim();
  if (trimmed.length < 4) {
    return { ok: false, error: 'Access Key must be at least 4 characters long.' };
  }
  try {
    window.localStorage.setItem(TEACHER_ACCESS_KEY_STORAGE, trimmed);
    setTeacherSessionUnlocked(true);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Failed to save access key to browser local storage.' };
  }
}

export function verifyTeacherAccessKey(enteredKey: string): boolean {
  try {
    const saved = window.localStorage.getItem(TEACHER_ACCESS_KEY_STORAGE);
    if (!saved) return false;
    return saved.trim() === enteredKey.trim();
  } catch {
    return false;
  }
}

export function isTeacherSessionUnlocked(): boolean {
  try {
    return window.sessionStorage.getItem(TEACHER_SESSION_UNLOCKED) === '1';
  } catch {
    return false;
  }
}

export function setTeacherSessionUnlocked(unlocked: boolean): void {
  try {
    if (unlocked) {
      window.sessionStorage.setItem(TEACHER_SESSION_UNLOCKED, '1');
    } else {
      window.sessionStorage.removeItem(TEACHER_SESSION_UNLOCKED);
    }
  } catch {
    // ignore
  }
}

export function changeTeacherAccessKey(
  currentKey: string,
  newKey: string
): { ok: boolean; error?: string } {
  if (!verifyTeacherAccessKey(currentKey)) {
    return { ok: false, error: 'Current Teacher Access Key is incorrect.' };
  }
  const trimmedNew = newKey.trim();
  if (trimmedNew.length < 4) {
    return { ok: false, error: 'New Access Key must be at least 4 characters long.' };
  }
  try {
    window.localStorage.setItem(TEACHER_ACCESS_KEY_STORAGE, trimmedNew);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Failed to update access key in browser local storage.' };
  }
}

