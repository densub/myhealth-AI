import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { MessageCircle } from 'lucide-react';
import Layout from './components/Layout';
import ChatOverlay from './components/ChatOverlay';
import HomePage from './pages/HomePage';
import TimelinePage from './pages/TimelinePage';
import DoctorsPage from './pages/DoctorsPage';
import LocationsPage from './pages/LocationsPage';
import CategoriesPage from './pages/CategoriesPage';
import ImagingPage from './pages/ImagingPage';
import ClinicWorkspacePage from './pages/ClinicWorkspacePage';
import { ExperienceProvider } from './context/ExperienceContext';
import './App.css';

function AppShell() {
  const [globalChatOpen, setGlobalChatOpen] = useState(false);
  const location = useLocation();
  const isClinicRoute = location.pathname.startsWith('/clinic');

  return (
    <>
      <Layout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/timeline" element={<TimelinePage />} />
          <Route path="/doctors" element={<DoctorsPage />} />
          <Route path="/locations" element={<LocationsPage />} />
          <Route path="/categories" element={<CategoriesPage />} />
          <Route path="/imaging" element={<ImagingPage />} />
          <Route path="/clinic" element={<ClinicWorkspacePage />} />
        </Routes>
      </Layout>

      {!isClinicRoute && (
        <>
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.5, type: 'spring', stiffness: 260, damping: 20 }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setGlobalChatOpen(true)}
            className="fixed bottom-6 right-6 z-50 flex h-16 w-16 items-center justify-center rounded-[26px] bg-slate-950 text-white shadow-[0_22px_50px_rgba(15,23,42,0.28)] transition-shadow hover:shadow-[0_28px_60px_rgba(15,23,42,0.34)]"
            aria-label="Open health chat"
          >
            <MessageCircle className="w-6 h-6" />
          </motion.button>

          <ChatOverlay
            open={globalChatOpen}
            onClose={() => setGlobalChatOpen(false)}
            areaContext={globalChatOpen ? undefined : null}
          />
        </>
      )}
    </>
  );
}

function App() {
  return (
    <ExperienceProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </ExperienceProvider>
  );
}

export default App;
