export type AssessmentCategory =
  | 'math'
  | 'logic'
  | 'conceptual'
  | 'problem'
  | 'spatial';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type QuestionType =
  | 'mcq'
  | 'numerical'
  | 'true_false'
  | 'match'
  | 'sequence'
  | 'scenario'
  | 'conceptual'
  | 'multi_step';

export interface Student {
  id: string;
  fullName: string;
  studentId: string;
  email: string;
  course: string;
  password: string; // Frontend demo persistence only
  avatarUrl: string;
  createdAt: string;
  isDemoSeed?: boolean;
}

export interface MatchPair {
  id: string;
  left: string;
  right: string;
}

export interface MultiStepPart {
  id: string;
  label: string;
  inputType: 'mcq' | 'numerical';
  options?: string[];
  correctAnswer: string | number;
  tolerance?: number;
  unit?: string;
}

export interface RubricCriterion {
  id: string;
  title: string;
  maxPoints: number;
  keywords: string[];
  minMatches: number;
  description: string;
}

export type SpatialSceneMode =
  | 'ar_polyhedron_euler'
  | 'ar_cube_net_section'
  | 'vr_voxel_count'
  | 'vr_vector_target';

export interface Question {
  id: string;
  category: AssessmentCategory;
  subtopic: string;
  difficulty: DifficultyLevel;
  type: QuestionType;
  prompt: string;
  context?: string;
  targetSeconds: number;
  maxMarks: number;
  // Type-specific fields
  options?: string[];
  correctOptionIndex?: number;
  correctNumber?: number;
  tolerance?: number;
  unit?: string;
  correctBoolean?: boolean;
  matchPairs?: MatchPair[];
  sequenceItems?: string[]; // Stored in correct order; shuffled on display
  multiStepParts?: MultiStepPart[];
  rubricCriteria?: RubricCriterion[];
  minWords?: number;
  sampleIdealResponse?: string;
  explanation: string;
  // 3D AR/VR simulation metadata
  spatialScene?: SpatialSceneMode;
  spatialConfig?: {
    shape?: 'dodecahedron' | 'icosahedron' | 'octahedron' | 'tetrahedron' | 'cube';
    voxelGrid?: number[][][];
    targetVector?: [number, number, number];
    hintLabel?: string;
  };
}

export interface RubricCriterionResult {
  criterionId: string;
  title: string;
  earned: number;
  maxPoints: number;
  matchedTerms: string[];
  passed: boolean;
}

export interface StudentAnswerPayload {
  selectedOptionIndex?: number;
  numericValue?: number | null;
  booleanValue?: boolean | null;
  matchedMap?: Record<string, string>; // leftId -> rightText
  sequenceOrder?: string[];
  multiStepAnswers?: Record<string, string | number>;
  writtenExplanation?: string;
}

export interface QuestionEvaluation {
  questionId: string;
  category: AssessmentCategory;
  difficulty: DifficultyLevel;
  type: QuestionType;
  prompt: string;
  answered: boolean;
  earnedMarks: number;
  maxMarks: number;
  accuracyRatio: number; // 0..1
  isFullyCorrect: boolean;
  responseTimeSeconds: number;
  targetSeconds: number;
  studentSummary: string;
  expectedSummary: string;
  explanation: string;
  rubricResults?: RubricCriterionResult[];
}

export interface CategoryScore {
  category: AssessmentCategory;
  label: string;
  earnedMarks: number;
  maxMarks: number;
  percentage: number;
  attemptedCount: number;
  avgTimeSeconds: number;
}

export interface DifficultyStat {
  difficulty: DifficultyLevel;
  label: string;
  total: number;
  earnedMarks: number;
  maxMarks: number;
  accuracyPercent: number;
  avgTimeSeconds: number;
}

export interface TimeManagementAnalysis {
  totalAllocatedSeconds: number;
  totalUsedSeconds: number;
  avgResponseTimeSeconds: number;
  speedAccuracyBalanceScore: number; // 0..100
  pacingProfile:
    | 'Optimal Analytical Pacing'
    | 'Thoughtful & Deliberate'
    | 'Rapid & Accurate'
    | 'Rushed (Accuracy Trade-off)'
    | 'Needs Pacing Efficiency';
  summaryNote: string;
}

export interface AssessmentAttempt {
  id: string;
  studentId: string; // Student.studentId
  studentName: string;
  course: string;
  moduleKey: AssessmentCategory | 'all' | 'spatial_vr';
  moduleLabel: string;
  difficultyFilter: DifficultyLevel | 'mixed';
  completedAt: string;
  autoSubmitted: boolean;
  overallScorePercent: number;
  accuracyPercent: number;
  totalEarnedMarks: number;
  totalMaxMarks: number;
  categoryScores: Record<AssessmentCategory, CategoryScore>;
  difficultyStats: Record<DifficultyLevel, DifficultyStat>;
  timeAnalysis: TimeManagementAnalysis;
  strengths: string[];
  improvements: string[];
  questionEvaluations: QuestionEvaluation[];
}

export const CATEGORY_LABELS: Record<AssessmentCategory, string> = {
  math: 'Mathematical Intelligence',
  logic: 'Logical Reasoning',
  conceptual: 'Conceptual Understanding',
  problem: 'Problem-Solving Skills',
  spatial: 'Creativity & Spatial Reasoning',
};

export const CATEGORY_SHORT_LABELS: Record<AssessmentCategory, string> = {
  math: 'Mathematics',
  logic: 'Logic',
  conceptual: 'Conceptual',
  problem: 'Problem Solving',
  spatial: 'Spatial & Creative',
};
