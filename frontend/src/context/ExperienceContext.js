import React, { createContext, useContext, useMemo, useState } from 'react';

const ExperienceContext = createContext(null);

export function ExperienceProvider({ children }) {
  const [experience, setExperience] = useState('personal');
  const [viewerRole, setViewerRole] = useState('patient');
  const [globalConversationId, setGlobalConversationId] = useState(null);

  const value = useMemo(
    () => ({
      experience,
      setExperience,
      viewerRole,
      setViewerRole,
      workspaceId: experience === 'clinic' ? 'clinic' : 'personal',
      patientId: 'self',
      globalConversationId,
      setGlobalConversationId,
    }),
    [experience, viewerRole, globalConversationId]
  );

  return <ExperienceContext.Provider value={value}>{children}</ExperienceContext.Provider>;
}

export function useExperience() {
  const context = useContext(ExperienceContext);
  if (!context) {
    throw new Error('useExperience must be used within ExperienceProvider');
  }
  return context;
}
