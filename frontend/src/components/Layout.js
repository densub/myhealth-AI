import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Home,
  Calendar,
  Stethoscope,
  MapPin,
  FolderTree,
  Scan,
  Activity,
  Building2,
} from 'lucide-react';
import { useExperience } from '../context/ExperienceContext';

const personalNavItems = [
  { to: '/', icon: Home, label: 'Home' },
  { to: '/timeline', icon: Calendar, label: 'Timeline' },
  { to: '/imaging', icon: Scan, label: 'Imaging' },
  { to: '/doctors', icon: Stethoscope, label: 'Care Team' },
  { to: '/locations', icon: MapPin, label: 'Care Places' },
  { to: '/categories', icon: FolderTree, label: 'Records' },
];

export default function Layout({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { experience, setExperience, viewerRole, setViewerRole } = useExperience();
  const isClinicExperience = experience === 'clinic' || location.pathname.startsWith('/clinic');
  const navItems = isClinicExperience
    ? [{ to: '/clinic', icon: Building2, label: 'Clinic Workspace' }]
    : personalNavItems;

  const handleExperienceChange = (nextExperience) => {
    setExperience(nextExperience);
    if (nextExperience === 'clinic') {
      navigate('/clinic');
      return;
    }
    if (location.pathname.startsWith('/clinic')) {
      navigate('/');
    }
  };

  return (
    <div className="premium-shell min-h-screen">
      <motion.header
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4 }}
        className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/72 backdrop-blur-2xl"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-col gap-4 py-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <NavLink to="/" className="flex items-center gap-3 group">
                <motion.span
                  whileHover={{ scale: 1.05 }}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#3454d1,#243c9b)] text-white shadow-[0_18px_40px_rgba(52,84,209,0.24)]"
                >
                  <Activity className="w-6 h-6" />
                </motion.span>
                <div>
                  <h1 className="text-[1.1rem] font-semibold tracking-[-0.03em] text-slate-900 group-hover:text-indigo-700 transition-colors">
                    MyHealth AI
                  </h1>
                  <p className="text-sm text-slate-500">Your health at a glance</p>
                </div>
              </NavLink>

              <div className="flex flex-col gap-3 lg:items-end">
                <div className="inline-flex rounded-2xl border border-slate-200/80 bg-white/80 p-1 shadow-sm backdrop-blur-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setViewerRole('patient');
                      handleExperienceChange('personal');
                    }}
                    className={`rounded-xl px-3.5 py-2 text-sm font-medium transition-colors ${
                      !isClinicExperience && viewerRole === 'patient'
                        ? 'bg-slate-950 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Personal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewerRole('caregiver');
                      handleExperienceChange('caregiver');
                    }}
                    className={`rounded-xl px-3.5 py-2 text-sm font-medium transition-colors ${
                      !isClinicExperience && viewerRole === 'caregiver'
                        ? 'bg-slate-950 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Caregiver
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExperienceChange('clinic')}
                    className={`rounded-xl px-3.5 py-2 text-sm font-medium transition-colors ${
                      isClinicExperience
                        ? 'bg-slate-950 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Clinic
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="meta-chip">
                    Viewing as {isClinicExperience ? 'clinic team' : viewerRole}
                  </span>
                </div>
              </div>
            </div>

            <div className="premium-card rounded-[28px] px-3 py-2.5">
              <nav className="flex flex-wrap items-center gap-2 md:gap-3">
                {navItems.map(({ to, icon: Icon, label }) => (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      `flex items-center gap-2 px-4 py-2.5 rounded-2xl text-[15px] font-medium tracking-[-0.01em] transition-all duration-200 ${
                        isActive
                          ? 'bg-white text-slate-950 shadow-[0_8px_24px_rgba(15,23,42,0.08)]'
                          : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </nav>
            </div>
          </div>
        </div>
      </motion.header>

      <main className="mx-auto max-w-7xl px-4 pb-12 pt-10 sm:px-6">
        {children}
      </main>
    </div>
  );
}
