import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { ExperienceProvider } from './context/ExperienceContext';
import { AuthProvider } from './context/AuthContext';
import RequireAuth from './components/RequireAuth';
import RequireRole, { homePathForRole } from './components/RequireRole';
import { useAuth } from './context/AuthContext';
import LandingPage from './pages/LandingPage';
import ConsentForm from './pages/ConsentForm';
import CaretakerDashboard from './pages/CaretakerDashboard';
import ResidentFamilyHub from './pages/ResidentFamilyHub';
import AdminDashboard from './pages/AdminDashboard';
import AdminHomePage from './pages/AdminHomePage';
import AdminResidentPortal from './pages/AdminResidentPortal';
import StaffDashboard from './pages/StaffDashboard';
import PersonalRecordsPage from './pages/PersonalRecordsPage';
import AdminPendingConsentPage from './pages/AdminPendingConsentPage';
import AdminTeamPage from './pages/AdminTeamPage';
import './App.css';

function AppHomeRedirect() {
  const { profile, loading, user } = useAuth();
  if (loading || (user && !profile)) {
    return (
      <div className="flex justify-center py-24 text-sm text-slate-600">
        Loading workspace…
      </div>
    );
  }
  return <Navigate to={homePathForRole(profile?.role || 'family')} replace />;
}

function AppShell() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/consent/:token" element={<ConsentForm />} />

      {/* Legacy personal / clinic URLs from the pre–senior-living shell */}
      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppHomeRedirect />
          </RequireAuth>
        }
      />
      <Route path="/clinic" element={<Navigate to="/app" replace />} />
      <Route path="/clinic/*" element={<Navigate to="/app" replace />} />
      <Route path="/app/timeline" element={<Navigate to="/app/records" replace />} />
      <Route path="/app/upload" element={<Navigate to="/app/records" replace />} />
      <Route path="/app/doctors" element={<Navigate to="/app/records" replace />} />
      <Route path="/app/locations" element={<Navigate to="/app/records" replace />} />
      <Route path="/app/categories" element={<Navigate to="/app/records" replace />} />
      <Route path="/app/imaging" element={<Navigate to="/app/records" replace />} />

      <Route
        path="/app/records"
        element={
          <RequireAuth>
            <RequireRole roles={['family']}>
              <Layout>
                <PersonalRecordsPage />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/family"
        element={
          <RequireAuth>
            <RequireRole roles={['family']}>
              <Layout>
                <CaretakerDashboard />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/family/:residentId"
        element={
          <RequireAuth>
            <RequireRole roles={['family']}>
              <Layout>
                <ResidentFamilyHub />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/staff"
        element={
          <RequireAuth>
            <RequireRole roles={['staff']}>
              <Layout>
                <StaffDashboard />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/admin"
        element={
          <RequireAuth>
            <RequireRole roles={['facility_admin']}>
              <Layout>
                <AdminHomePage />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/admin/residents"
        element={
          <RequireAuth>
            <RequireRole roles={['facility_admin']}>
              <Layout>
                <AdminDashboard />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/admin/residents/:residentId/*"
        element={
          <RequireAuth>
            <RequireRole roles={['facility_admin']}>
              <Layout>
                <AdminResidentPortal />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/admin/pending-consent"
        element={
          <RequireAuth>
            <RequireRole roles={['facility_admin']}>
              <Layout>
                <AdminPendingConsentPage />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
      <Route
        path="/app/admin/team"
        element={
          <RequireAuth>
            <RequireRole roles={['facility_admin']}>
              <Layout>
                <AdminTeamPage />
              </Layout>
            </RequireRole>
          </RequireAuth>
        }
      />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <ExperienceProvider>
        <BrowserRouter>
          <AppShell />
        </BrowserRouter>
      </ExperienceProvider>
    </AuthProvider>
  );
}

export default App;
