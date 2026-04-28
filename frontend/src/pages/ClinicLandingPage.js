import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock4,
  LockKeyhole,
  MessageSquareText,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchAuthMe } from '../api';
import { useAuth } from '../context/AuthContext';
import { homePathForRole } from '../components/RequireRole';

function Card({ icon: Icon, title, copy }) {
  return (
    <div className="premium-card rounded-[28px] p-5">
      <div className="inline-flex rounded-2xl bg-emerald-50 p-3 text-emerald-700">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">{copy}</p>
    </div>
  );
}

function BenefitRow({ icon: Icon, title, copy }) {
  return (
    <div className="flex gap-3 rounded-3xl border border-slate-100 bg-slate-50/90 p-4">
      <div className="mt-0.5 inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-slate-900 shadow-sm">
        <Icon className="h-5 w-5 text-emerald-700" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <p className="mt-1 text-sm leading-6 text-slate-600">{copy}</p>
      </div>
    </div>
  );
}

function buildDemoMailto() {
  const to = '00denishsubedi@gmail.com';
  const subject = encodeURIComponent('MyHealth AI clinic demo request');
  const body = encodeURIComponent(
    [
      'Hi MyHealth AI team,',
      '',
      'We would like to book a demo for the clinic workspace.',
      '',
      'Clinic name:',
      'Best contact email:',
      'Preferred times (include timezone):',
      'Anything you want us to focus on (imaging, visit prep, consent workflows, etc.):',
      '',
      'Thanks!',
    ].join('\n')
  );
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

function buildGoogleCalendarTemplateUrl() {
  // Creates a calendar hold the user can adjust (time/date, attendees, etc.)
  const base = 'https://calendar.google.com/calendar/render?action=TEMPLATE';
  const text = encodeURIComponent('MyHealth AI — Clinic demo');
  const details = encodeURIComponent(
    [
      'Clinic demo request for MyHealth AI.',
      '',
      'Agenda:',
      '- Consent-first access requests',
      '- Imaging + timeline review surfaces',
      '- AI questions grounded in approved records',
      '',
      'To book: email 00denishsubedi@gmail.com with preferred times.',
    ].join('\n')
  );
  const location = encodeURIComponent('Google Meet');
  return `${base}&text=${text}&details=${details}&location=${location}`;
}

export default function ClinicLandingPage() {
  const navigate = useNavigate();
  const { user, signInWithGoogle, loading } = useAuth();

  const primaryLabel = useMemo(() => {
    if (loading) return 'Loading...';
    if (user) return 'Open clinic workspace';
    return 'Sign in (Google)';
  }, [loading, user]);

  const primaryAction = async () => {
    if (!user) {
      await signInWithGoogle();
    }
    try {
      const me = await fetchAuthMe();
      navigate(homePathForRole(me.role || 'family'));
    } catch {
      navigate('/app');
    }
  };

  return (
    <div className="premium-shell min-h-screen">
      <main className="mx-auto max-w-7xl px-4 pb-14 pt-10 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)] lg:items-start">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Clinic workspace
            </div>
            <h1 className="mt-5 text-balance text-[2.4rem] font-semibold tracking-[-0.04em] text-slate-950 sm:text-[3.1rem]">
              Walk into appointments with the record already understood.
            </h1>
            <p className="mt-4 max-w-3xl text-pretty text-base leading-7 text-slate-600 sm:text-lg">
              MyHealth AI compresses pre-visit review time by surfacing the right records and letting clinics ask AI questions only after
              patient approval — so you get speed without compromising trust.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={primaryAction}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,23,42,0.18)] hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {primaryLabel}
                <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href={buildGoogleCalendarTemplateUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white/80 px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-white"
              >
                <CalendarDays className="h-4 w-4" />
                Book a demo (Calendar)
              </a>
              <a
                href={buildDemoMailto()}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white/80 px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-white"
              >
                Email to book
              </a>
            </div>

            <div className="mt-6 flex flex-wrap gap-2 text-xs">
              <span className="meta-chip">
                <ShieldCheck className="h-3.5 w-3.5" /> Consent-first access
              </span>
              <span className="meta-chip">
                <Clock4 className="h-3.5 w-3.5" /> Faster chart review
              </span>
              <span className="meta-chip">
                <Wand2 className="h-3.5 w-3.5" /> AI on approved records only
              </span>
            </div>

            <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Card
                icon={ClipboardList}
                title="Discoverable record signals"
                copy="See that a record exists and request access, without automatically exposing PHI."
              />
              <Card
                icon={LockKeyhole}
                title="Patient approval built in"
                copy="HIPAA-style consent flow: patients approve or decline each request."
              />
              <Card
                icon={MessageSquareText}
                title="AI on approved records only"
                copy="Ask questions grounded in approved record content — perfect for pre-visit prep."
              />
              <Card
                icon={CheckCircle2}
                title="Better handoffs"
                copy="Structured concerns and summaries reduce missed context and repeated intake."
              />
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: 0.05 }}>
            <div className="premium-panel rounded-[34px] p-6">
              <h2 className="text-lg font-semibold text-slate-900">Built for real clinic constraints</h2>
              <p className="mt-1 text-sm text-slate-500">Speed, consent, and clarity — without widening the PHI blast radius.</p>
              <div className="mt-5 grid gap-3">
                <BenefitRow
                  icon={Clock4}
                  title="Compress review time"
                  copy="See the relevant records and imaging context quickly, then ask targeted questions for the visit."
                />
                <BenefitRow
                  icon={ShieldCheck}
                  title="Consent-first by default"
                  copy="Request access; patient approves/declines. Clinic gets visibility only when approved."
                />
                <BenefitRow
                  icon={Wand2}
                  title="AI that stays scoped"
                  copy="AI questions are tied to approved records, helping teams prepare without overexposure."
                />
              </div>
            </div>
          </motion.div>
        </div>
      </main>
    </div>
  );
}

