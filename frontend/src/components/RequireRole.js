import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';

/** Default landing path for each backend role. */
export function homePathForRole(role) {
  if (role === 'facility_admin') return '/app/admin';
  if (role === 'staff') return '/app/staff';
  return '/app/family';
}

/**
 * Gate children to users whose profile.role is in `roles`.
 * Use inside RequireAuth so the user is already signed in.
 */
export default function RequireRole({ children, roles, fallbackPath }) {
  const { profile, loading } = useAuth();
  const location = useLocation();

  if (loading || !profile) {
    return (
      <div className="flex justify-center py-24">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="h-12 w-12 rounded-full border-4 border-blue-200 border-t-blue-900"
        />
      </div>
    );
  }

  const allowed = roles.includes(profile.role);
  if (!allowed) {
    const to = fallbackPath || homePathForRole(profile.role);
    return <Navigate to={to} replace state={{ from: location.pathname }} />;
  }

  return children;
}
