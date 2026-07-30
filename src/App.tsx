import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AuthProvider from './components/auth/AuthProvider';
import ProtectedRoute from './components/auth/ProtectedRoute';
import Layout from './components/layout/Layout';

const Dashboard = lazy(() => import('./pages/Dashboard/Dashboard'));
const Login = lazy(() => import('./pages/Login/Login'));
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
          <Route path="/login" element={<Login />} />
          <Route path="/ai-interview/invite/:token" element={<AIInterviewRoom />} />
          <Route path="/interview/:token" element={<AIInterviewRoom />} />
          <Route path="/dashboard" element={
            <ProtectedRoute>
              <Layout>
                <Dashboard />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/dashboard-home" element={
            <ProtectedRoute>
              <Layout>
                <HomeOverview />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/project/:id" element={
            <ProtectedRoute>
              <Layout>
                <ProjectDetail />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/cv-evaluator" element={
            <ProtectedRoute>
              <Layout>
                <CVEvaluator />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/ai-interviewer" element={
            <ProtectedRoute>
              <Layout>
                <AIInterviewer />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/ai-calling" element={
            <ProtectedRoute>
              <Layout>
                <AICalling />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/interview-recordings" element={
            <ProtectedRoute>
              <Layout>
                <InterviewRecordings />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/interview-recordings/:projectId" element={
            <ProtectedRoute>
              <Layout>
                <InterviewRecordings />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/interview-sets" element={
            <ProtectedRoute>
              <Layout>
                <InterviewSets />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/profile" element={
            <ProtectedRoute>
              <Layout>
                <Profile />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/evaluation-criteria" element={
            <ProtectedRoute>
              <Layout>
                <EvaluationCriteria />
              </Layout>
            </ProtectedRoute>
          } />
          <Route path="/candidates" element={
            <ProtectedRoute>
              <Layout>
                <Candidates />
              </Layout>
            </ProtectedRoute>
          } />
          {/* Placeholder Route for Sidebar Navigation */}
          <Route path="*" element={
            <ProtectedRoute>
              <Layout>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', flexDirection: 'column', color: '#6B7280' }}>
                  <h2>Module Upcoming</h2>
                  <p>This section is queued for development.</p>
                </div>
              </Layout>
            </ProtectedRoute>
          } />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
