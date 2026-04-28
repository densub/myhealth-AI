import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Activity, Building2, Calendar, FolderOpen, LogOut, Users } from 'lucide-react';
import { homePathForRole } from './RequireRole';
import { useAuth } from '../context/AuthContext';

export default function Layout({ children }) {
  const navigate = useNavigate();
  const { signOut: doSignOut, profile } = useAuth();

  const role = profile?.role || 'family';
  const navItems = [];
  if (role === 'family') {
    navItems.push({ to: '/app/family', icon: Users, label: 'Family' });
    navItems.push({ to: '/app/records', icon: FolderOpen, label: 'My health vault' });
  }
  if (role === 'staff') {
    navItems.push({ to: '/app/staff', icon: Calendar, label: 'Staff workspace' });
  }
  if (role === 'facility_admin') {
    navItems.push({ to: '/app/admin', icon: Building2, label: 'Admin home' });
  }

  const portalSubtitle =
    role === 'facility_admin'
      ? 'Admin portal'
      : role === 'staff'
        ? 'Staff portal'
        : 'Family workspace';

  return (
    <div className="premium-shell min-h-screen">
      <motion.header
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4 }}
        className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/88 backdrop-blur-xl"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-col gap-4 py-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <NavLink to={homePathForRole(role)} className="flex items-center gap-3 group">
                <motion.span
                  whileHover={{ scale: 1.05 }}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[linear-gradient(145deg,#1e3a8a,#172554)] text-white shadow-[0_14px_36px_rgba(30,58,138,0.28)]"
                >
                  <Activity className="w-6 h-6" />
                </motion.span>
                <div>
                  <h1 className="font-display text-[1.1rem] font-semibold tracking-tight text-slate-900 group-hover:text-blue-900 transition-colors">
                    MyHealth AI
                  </h1>
                  <p className="text-sm text-slate-600">{portalSubtitle}</p>
                  <p className="text-xs text-slate-500">Senior living · clarity & consent</p>
                </div>
              </NavLink>

              <div className="flex flex-col gap-3 lg:items-end">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {profile?.role && (
                    <span className="rounded-full border border-slate-200/90 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
                      {profile.role.replace('_', ' ')}
                    </span>
                  )}
                  {profile?.role === 'staff' && profile?.mock_staff_role ? (
                    <span
                      className="rounded-full border border-blue-100 bg-blue-50/90 px-3 py-1 text-xs font-medium text-blue-950"
                      title="Mock role for future permissions"
                    >
                      Mock: {String(profile.mock_staff_role).replace('_', ' ')}
                    </span>
                  ) : null}
                  {profile?.role === 'staff' && profile?.staff_access_scope ? (
                    <span className="rounded-full border border-slate-200/90 bg-white px-3 py-1 text-xs text-slate-600">
                      {profile.staff_access_scope === 'all_residents' ? 'All residents' : 'Assigned residents'}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={async () => {
                      await doSignOut();
                      navigate('/');
                    }}
                    className="meta-chip hover:bg-white"
                    aria-label="Sign out"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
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
                          ? 'border border-blue-200/80 bg-white text-blue-950 shadow-[0_8px_24px_rgba(30,58,138,0.08)]'
                          : 'text-slate-600 hover:bg-white/90 hover:text-slate-900'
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

      <main className="mx-auto max-w-7xl px-4 pb-12 pt-10 sm:px-6">{children}</main>
    </div>
  );
}
