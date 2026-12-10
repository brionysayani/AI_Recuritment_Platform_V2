import type { AiInterviewInvite, AiInterviewMessage, AiInterviewQuestion, AiInterviewSession, AiInterviewSet } from '../types/database';
import { demoCandidates, demoEvaluations, demoProjects } from './demoData';

const now = new Date().toISOString();
export const demoInterviewSet: AiInterviewSet = {
  id: 'demo-interview-set-1', hiring_project_id: 'demo-project-1',
  name: 'Senior Frontend Engineer - AI Interview',
  description: 'A short structured interview for the demo role.', duration_minutes: 20,
  status: 'Active', created_at: now, updated_at: now,
};
export const demoInterviewQuestions: AiInterviewQuestion[] = [
  ['Introduce yourself and summarize the experience most relevant to this role.', 'intro'],
  ['Tell us about a React or TypeScript project you owned end to end.', 'technical'],
  ['Describe a difficult product or engineering trade-off you had to make.', 'behavioral'],
  ['What would you focus on in your first 90 days in this role?', 'closing'],
].map(([question_text, question_type], position) => ({
  id: `demo-question-${position + 1}`, interview_set_id: demoInterviewSet.id,
  question_text, question_type: question_type as AiInterviewQuestion['question_type'],
  position: position + 1, expected_signal: 'Clear, specific evidence and structured thinking.',
  required: true, created_at: now,
}));
export const demoInterviewInvite: AiInterviewInvite = {
  id: 'demo-interview-invite-1', token: 'demo-interview-token',
  candidate_id: 'demo-candidate-1', hiring_project_id: 'demo-project-1',
  cv_evaluation_id: 'demo-eval-1', interview_set_id: demoInterviewSet.id,
  status: 'Completed', expires_at: null, sent_at: now, started_at: now,
  completed_at: now, created_at: now, updated_at: now,
};
export const demoInterviewSession: AiInterviewSession = {
  id: 'demo-interview-session-1', invite_id: demoInterviewInvite.id,
  candidate_id: 'demo-candidate-1', hiring_project_id: 'demo-project-1', status: 'Completed',
  recording_url: null,
  transcript: 'AI: Welcome, Elena.\nCandidate: I have seven years of frontend experience...\nAI: Tell us about a React project you owned.\nCandidate: I led a design system rollout used by six product teams.',
  analysis: { overallScore: 89, recommendation: 'Strong Hire', summary: 'Strong frontend depth with clear ownership and communication.', strengths: ['React and TypeScript depth', 'Clear communication'], concerns: ['Limited large-scale backend ownership'], factorScores: { relevance: 92, technical: 90, experience: 88, communication: 91, behavioral: 86, evidence: 89, consistency: 90, motivation: 88, risk: 12 }, skillRatings: [], communicationScore: 91, roleFitScore: 90, technicalScore: 90, suggestedNextSteps: ['Proceed to final panel'], decisionRationale: 'Strong evidence across technical and behavioral questions.', confidence: 'High' },
  overall_score: 89, recommendation: 'Strong Hire', started_at: now, completed_at: now, created_at: now, updated_at: now,
};
export const demoInterviewMessages: AiInterviewMessage[] = [
  { id: 'demo-message-1', session_id: demoInterviewSession.id, role: 'ai', content: 'Welcome, Elena. Please introduce yourself.', question_id: demoInterviewQuestions[0].id, sequence: 1, created_at: now },
  { id: 'demo-message-2', session_id: demoInterviewSession.id, role: 'candidate', content: 'I have seven years of frontend experience building React and TypeScript products.', question_id: demoInterviewQuestions[0].id, sequence: 2, created_at: now },
  { id: 'demo-message-3', session_id: demoInterviewSession.id, role: 'ai', content: 'Tell us about a React or TypeScript project you owned end to end.', question_id: demoInterviewQuestions[1].id, sequence: 3, created_at: now },
  { id: 'demo-message-4', session_id: demoInterviewSession.id, role: 'candidate', content: 'I led a design system rollout used by six product teams.', question_id: demoInterviewQuestions[1].id, sequence: 4, created_at: now },
];
export const demoInterviewProject = demoProjects[0];
export const demoInterviewCandidate = demoCandidates[0];
export const demoInterviewEvaluation = demoEvaluations[0];
