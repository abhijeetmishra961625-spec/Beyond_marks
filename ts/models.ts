export type CognitiveSkill =
  | 'logical_reasoning'
  | 'memory'
  | 'analytical_thinking'
  | 'numerical_ability'
  | 'attention'
  | 'pattern_recognition'
  | 'problem_solving';

export const COGNITIVE_SKILL_LABELS: Record<CognitiveSkill, string> = {
  logical_reasoning: 'Logical Reasoning',
  memory: 'Memory',
  analytical_thinking: 'Analytical Thinking',
  numerical_ability: 'Numerical Ability',
  attention: 'Attention',
  pattern_recognition: 'Pattern Recognition',
  problem_solving: 'Problem-Solving',
};

export const ALL_COGNITIVE_SKILLS: CognitiveSkill[] = [
  'logical_reasoning',
  'memory',
  'analytical_thinking',
  'numerical_ability',
  'attention',
  'pattern_recognition',
  'problem_solving',
];

export interface Subject {
  id: string;
  name: string;
  code: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface Topic {
  id: string;
  subjectId: string;
  name: string;
  subtopics: string[];
  description: string;
  createdAt: string;
  updatedAt: string;
}

export type LearningMaterialType =
  | 'Reading Note'
  | 'Formula Sheet'
  | 'Worked Example'
  | 'Reference Guide';

export interface LearningMaterial {
  id: string;
  subjectId: string;
  topicId: string;
  subtopic: string;
  title: string;
  materialType: LearningMaterialType;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type QuestionType = 'mcq' | 'subjective';

export interface McqQuestion {
  id: string;
  assessmentId: string;
  questionType?: QuestionType;
  text: string;
  options: [string, string, string, string];
  correctOptionIndex: 0 | 1 | 2 | 3;
  marks: number;
  cognitiveSkill: CognitiveSkill;
  explanation?: string;
}

export type AssignmentScope = 'all' | 'selected';

export interface Assessment {
  id: string;
  title: string;
  subjectId: string;
  topicId: string;
  cognitiveSkill: CognitiveSkill;
  description: string;
  durationMinutes: number;
  totalMarks: number;
  published: boolean;
  assignmentScope: AssignmentScope;
  assignedStudentIds: string[]; // StudentProfile.id list when assignmentScope === 'selected'
  questions: McqQuestion[];
  createdAt: string;
  updatedAt: string;
}

export interface StudentProfile {
  id: string;
  studentId: string; // Teacher-assigned unique Student ID
  fullName: string;
  gradeOrCourse: string;
  email: string;
  institution: string;
  bio: string;
  avatarUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubmittedAnswerRecord {
  questionId: string;
  questionType?: QuestionType;
  questionText: string;
  options: [string, string, string, string];
  correctOptionIndex: number;
  selectedOptionIndex: number | null;
  subjectiveAnswerText?: string;
  marks: number;
  awardedMarks: number;
  isCorrect: boolean;
  cognitiveSkill: CognitiveSkill;
  explanation: string;
  timeSpentSeconds: number;
}

export interface SkillScoreBreakdown {
  skill: CognitiveSkill;
  label: string;
  earnedMarks: number;
  maxMarks: number;
  percentage: number;
  questionCount: number;
  correctCount: number;
}

export interface TestSubmission {
  id: string;
  reportId: string; // Teacher-assigned Report ID
  assessmentId: string;
  assessmentTitle: string;
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicName: string;
  studentRecordId: string; // StudentProfile.id
  studentId: string; // StudentProfile.studentId
  studentName: string;
  studentCourse: string;
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  durationSecondsUsed: number;
  totalAllocatedSeconds: number;
  submittedAt: string;
  autoSubmitted: boolean;
  status: 'Auto-Evaluated' | 'Teacher Reviewed';
  teacherRemarks: string;
  skillBreakdown: SkillScoreBreakdown[];
  answers: SubmittedAnswerRecord[];
}

export type ArVrMode = 'ar' | 'vr';

export type ArVrScenePreset =
  | 'polyhedron_euler'
  | 'molecule_tetrahedral'
  | 'solar_orrery'
  | 'dna_helix'
  | 'vr_classroom_lab'
  | 'vr_physics_optics';

export interface ArVrQuizQuestion {
  id: string;
  text: string;
  options: [string, string, string, string];
  correctOptionIndex: 0 | 1 | 2 | 3;
}

export interface ArVrActivity {
  id: string;
  title: string;
  mode: ArVrMode;
  scenePreset: ArVrScenePreset;
  subjectId: string;
  topicId: string;
  description: string;
  learningObjectives: string[];
  instructions: string;
  published: boolean;
  quizQuestions: ArVrQuizQuestion[];
  createdAt: string;
  updatedAt: string;
}

export interface ArVrProgressRecord {
  activityId: string;
  studentRecordId: string;
  launchedCount: number;
  completed: boolean;
  completedAt?: string;
  lastVisitedAt: string;
  quizScore?: number;
  quizTotal?: number;
}

export interface ImportedAssignmentRecord {
  assignmentId: string;
  studentRecordId: string;
  studentId: string;
  title: string;
  importedAt: string;
}

export interface AssignmentTransferPackage {
  packageType: 'beyond_marks_assignment';
  schemaVersion: 1;
  exportedAt: string;
  assignmentId: string;
  title: string;
  studentId: string;
  studentRecordId: string;
  studentName: string;
  studentCourse: string;
  subject: {
    id: string;
    name: string;
    code: string;
    description: string;
  };
  topic: {
    id: string;
    subjectId: string;
    name: string;
    subtopics: string[];
    description: string;
  };
  cognitiveSkill: CognitiveSkill;
  durationMinutes: number;
  totalMarks: number;
  instructions: string;
  questions: Array<{
    id: string;
    questionType: QuestionType;
    text: string;
    options: [string, string, string, string];
    correctOptionIndex: 0 | 1 | 2 | 3;
    marks: number;
    cognitiveSkill: CognitiveSkill;
    explanation: string;
  }>;
}

export interface ResultTransferPackage {
  packageType: 'beyond_marks_result';
  schemaVersion: 1;
  exportedAt: string;
  submissionId: string;
  reportId: string;
  assignmentId: string;
  assignmentTitle: string;
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicName: string;
  studentId: string;
  studentRecordId: string;
  studentName: string;
  studentCourse: string;
  answers: SubmittedAnswerRecord[];
  submittedAt: string;
  durationSecondsUsed: number;
  totalAllocatedSeconds: number;
  obtainedMarks: number;
  totalMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  completionStatus: 'Completed';
  status: 'Auto-Evaluated' | 'Teacher Reviewed';
  autoSubmitted: boolean;
  skillBreakdown: SkillScoreBreakdown[];
  teacherRemarks: string;
}

export interface BeyondMarksStore {
  version: number;
  students: StudentProfile[];
  activeStudentId: string | null;
  subjects: Subject[];
  topics: Topic[];
  learningMaterials: LearningMaterial[];
  assessments: Assessment[];
  submissions: TestSubmission[];
  arVrActivities: ArVrActivity[];
  arVrProgress: Record<string, ArVrProgressRecord>;
  importedAssignments?: ImportedAssignmentRecord[];
  importedResultIds?: string[];
}

export const AR_VR_SCENE_LABELS: Record<ArVrScenePreset, string> = {
  polyhedron_euler: 'AR 3D Platonic Polyhedra (Euler Geometry)',
  molecule_tetrahedral: 'AR 3D Molecular Lattice (Tetrahedral Carbon)',
  solar_orrery: 'AR 3D Planetary Mechanics Orrery',
  dna_helix: 'AR 3D Double-Helix Biomolecule',
  vr_classroom_lab: 'VR Virtual Geometry & Spatial Classroom',
  vr_physics_optics: 'VR Virtual Optics & Prism Laboratory',
};
