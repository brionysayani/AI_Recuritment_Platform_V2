import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AuthProvider from './components/auth/AuthProvider';
import Layout from './components/layout/Layout';

const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));
const ProjectDetail = lazy(() => import('./pages/ProjectDetail/ProjectDetail'));
const CVEvaluator = lazy(() => import('./pages/CVEvaluator/CVEvaluator'));
const HomeOverview = lazy(() => import('./pages/HomeOverview/HomeOverview'));
const Profile = lazy(() => import('./pages/Profile/Profile'));
const EvaluationCriteria = lazy(() => import('./pages/EvaluationCriteria/EvaluationCriteria'));
const Candidates = lazy(() => import('./pages/Candidates/Candidates'));
const AIInterviewer = lazy(() => import('./pages/AIInterviewer/AIInterviewer'));
const AICalling = lazy(() => import('./pages/AICalling/AICalling'));
const AIInterviewRoom = lazy(() => import('./pages/AIInterviewRoom/AIInterviewRoom'));
const InterviewRecordings = lazy(() => import('./pages/InterviewRecordings/InterviewRecordings'));
const InterviewSets = lazy(() => import('./pages/InterviewSets/InterviewSets'));

function PageFallback() {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#6B7280' }}>
      Loading...
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<PageFallback />}>
          <Routes>
          <Route path="/" element={<Navigate to="/dashboard-home" replace />} />
          <Route path="/ai-interview/invite/:token" element={<AIInterviewRoom />} />
          <Route path="/interview/:token" element={<AIInterviewRoom />} />
          <Route path="/dashboard" element={
            <Layout>
              <Dashboard />
            </Layout>
          } />
          <Route path="/dashboard-home" element={
            <Layout>
              <HomeOverview />
            </Layout>
          } />
          <Route path="/project/:id" element={
            <Layout>
              <ProjectDetail />
            </Layout>
          } />
          <Route path="/cv-evaluator" element={
            <Layout>
              <CVEvaluator />
            </Layout>
          } />
          <Route path="/ai-interviewer" element={
            <Layout>
              <AIInterviewer />
            </Layout>
          } />
          <Route path="/ai-calling" element={
            <Layout>
              <AICalling />
            </Layout>
          } />
          <Route path="/interview-recordings" element={
            <Layout>
              <InterviewRecordings />
            </Layout>
          } />
          <Route path="/interview-recordings/:projectId" element={
            <Layout>
              <InterviewRecordings />
            </Layout>
          } />
          <Route path="/interview-sets" element={
            <Layout>
              <InterviewSets />
            </Layout>
          } />
          <Route path="/profile" element={
            <Layout>
              <Profile />
            </Layout>
          } />
          <Route path="/evaluation-criteria" element={
            <Layout>
              <EvaluationCriteria />
            </Layout>
          } />
          <Route path="/candidates" element={
            <Layout>
              <Candidates />
            </Layout>
          } />
          {/* Placeholder Route for Sidebar Navigation */}
          <Route path="*" element={
            <Layout>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', flexDirection: 'column', color: '#6B7280' }}>
                <h2>Module Upcoming</h2>
                <p>This section is queued for development.</p>
              </div>
            </Layout>
          } />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
