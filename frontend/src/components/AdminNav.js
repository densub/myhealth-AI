import React from 'react';
import { NavLink } from 'react-router-dom';
import { Building2, ClipboardList, Home, UsersRound } from 'lucide-react';

const items = [
  { to: '/app/admin', label: 'Home', icon: Home },
  { to: '/app/admin/residents', label: 'Residents', icon: Building2 },
  { to: '/app/admin/pending-consent', label: 'Consent queue', icon: ClipboardList },
  { to: '/app/admin/team', label: 'Team & roles', icon: UsersRound },
];

export default function AdminNav() {
  return (
    <div className="premium-card rounded-[28px] px-3 py-2.5">
      <nav className="flex flex-wrap items-center gap-2 md:gap-3">
        {items.map(({ to, label, icon: Icon }) => (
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
  );
}

