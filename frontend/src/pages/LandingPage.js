import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  Building2,
  ClipboardList,
  HeartPulse,
  Lock,
  Shield,
  User,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchAuthMe } from '../api';
import { useAuth } from '../context/AuthContext';
import { homePathForRole } from '../components/RequireRole';

function AudienceCard({ icon: Icon, title, subtitle, bullets, borderClass }) {
  return (
    <div
      className={`rounded-2xl border bg-white/90 p-6 shadow-sm backdrop-blur-sm ${borderClass}`}
    >
      <div className="inline-flex rounded-xl bg-slate-100 p-2.5 text-slate-800">
        <Icon className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <h3 className="mt-4 font-display text-lg font-semibold tracking-tight text-slate-900">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">{subtitle}</p>
      <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-700">
        {bullets.map((b) => (
          <li key={b} className="flex gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" aria-hidden />
            <span>{b}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrustItem({ icon: Icon, label, detail }) {
  return (
    <div className="flex gap-3 rounded-xl border border-slate-200/80 bg-white/80 px-4 py-3 shadow-sm">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-950 text-white">
        <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{detail}</p>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const navigate = useNavigate();
  const { user, signInWithGoogle, loading } = useAuth();

  const primaryCtaLabel = useMemo(() => {
    if (loading) return 'Loading…';
    if (user) return 'Open your workspace';
    return 'Continue with Google';
  }, [loading, user]);

  const goHome = async () => {
    try {
      const me = await fetchAuthMe();
      navigate(homePathForRole(me.role || 'family'));
    } catch {
      navigate('/app/family');
    }
  };

  const primaryCta = async () => {
    if (user) {
      await goHome();
      return;
    }
    await signInWithGoogle();
    await goHome();
  };

  const staffWorkspaceCta = async () => {
    if (loading) return;
    try {
      if (!user) {
        await signInWithGoogle();
      }
      await goHome();
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="premium-shell min-h-screen">
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-950 text-white shadow-md">
              <Activity className="h-4 w-4" strokeWidth={2} />
            </span>
            <div>
              <p className="font-display text-sm font-semibold tracking-tight text-slate-900">MyHealth AI</p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Senior living</p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-20 pt-10 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.12fr)_minmax(340px,0.88fr)] lg:items-start">
          <div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
              <p className="page-eyebrow inline-flex">
                <Shield className="h-3.5 w-3.5" aria-hidden />
                Consent-based family transparency
              </p>

              <h1 className="font-display mt-6 max-w-2xl text-balance text-[2.35rem] font-semibold leading-[1.12] tracking-tight text-slate-950 sm:text-[2.85rem]">
                One calm place for resident records, family updates, and accountable care.
              </h1>

              <p className="mt-5 max-w-xl text-pretty text-base leading-relaxed text-slate-600 sm:text-lg">
                MyHealth AI supports senior living communities where <strong className="font-semibold text-slate-800">families need clarity</strong>,{' '}
                <strong className="font-semibold text-slate-800">staff need focus</strong>, and{' '}
                <strong className="font-semibold text-slate-800">leaders need control</strong>. Records stay tied to each
                resident; access follows explicit roles and consent — not open browsing.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={primaryCta}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-950 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-950/20 transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <User className="h-4 w-4" aria-hidden />
                  {primaryCtaLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={staffWorkspaceCta}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Building2 className="h-4 w-4" aria-hidden />
                  {user ? 'Staff sign-in' : 'Facility staff (Google)'}
                </button>
              </div>

              <p className="mt-4 max-w-lg text-xs leading-relaxed text-slate-500">
                Each role uses a <strong className="font-medium text-slate-700">separate portal</strong> after sign-in:{' '}
                <span className="text-slate-700">family</span> (invited caregivers),{' '}
                <span className="text-slate-700">staff</span> (assigned residents), or{' '}
                <span className="text-slate-700">admin</span> (facility control). They are not mixed in one shell.
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08 }}
              className="mt-10 grid gap-3 sm:grid-cols-2"
            >
              <TrustItem
                icon={Lock}
                label="Encryption at rest"
                detail="Uploaded files are encrypted before storage; downloads require authenticated, authorized access."
              />
              <TrustItem
                icon={Users}
                label="Role-separated workspaces"
                detail="Families, staff, and admins each see only what the product and your policies allow."
              />
              <TrustItem
                icon={ClipboardList}
                label="Audit-friendly actions"
                detail="Key events are logged to support accountability — not surveillance theater."
              />
              <TrustItem
                icon={HeartPulse}
                label="Plain language"
                detail="We avoid jargon where we can so families can read updates quickly, even when they are tired or worried."
              />
            </motion.div>
          </div>

          <motion.aside
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05 }}
            className="premium-panel rounded-3xl p-6 sm:p-7"
          >
            <h2 className="font-display text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">Who it serves</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Same product, different workspaces: each role signs in once and lands where they belong.
            </p>
            <div className="mt-6 space-y-4">
              <AudienceCard
                icon={Users}
                title="Families"
                subtitle="For people you support — not a social feed."
                bullets={[
                  'Timeline and updates only after consent is active.',
                  'Per-resident “Records” for uploads and downloads you are allowed to see.',
                  'Care-team messaging stays in one thread per resident.',
                ]}
                borderClass="border-teal-200/70"
              />
              <AudienceCard
                icon={ClipboardList}
                title="Staff & nurses"
                subtitle="Operational clarity, bounded responsibility."
                bullets={[
                  'Residents appear only when your administrator assigns them to you.',
                  'Daily logs, documents, appointments, and replies stay in your lane.',
                ]}
                borderClass="border-slate-200"
              />
              <AudienceCard
                icon={Building2}
                title="Facility administrators"
                subtitle="Oversight without mixing portals."
                bullets={[
                  'Residents, consent queue, team roles, and staff–resident assignments.',
                  'Full visibility into facility-scoped records and operational tools.',
                ]}
                borderClass="border-blue-200/80"
              />
            </div>
          </motion.aside>
        </div>

        <section className="mt-20 border-t border-slate-200/80 pt-16" aria-labelledby="how-heading">
          <div className="max-w-3xl">
            <h2 id="how-heading" className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              How it works in your community
            </h2>
            <p className="section-copy mt-3 max-w-2xl">
              The flow is intentionally boring in a good way: predictable steps, predictable permissions, and fewer
              surprises for families already under stress.
            </p>
          </div>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                step: '1',
                title: 'Invite & consent',
                body: 'Your team invites a family contact. Consent is recorded before clinical detail is shared in the family portal.',
              },
              {
                step: '2',
                title: 'Document the day',
                body: 'Staff and admins attach records to the correct resident. Encryption and resident IDs keep context aligned.',
              },
              {
                step: '3',
                title: 'Families stay oriented',
                body: 'Approved family members see timelines, records, and messages for their loved one — not the whole building.',
              },
            ].map((item) => (
              <li key={item.step} className="premium-card relative rounded-2xl p-6">
                <span className="absolute right-5 top-5 font-display text-4xl font-bold tabular-nums text-slate-200">
                  {item.step}
                </span>
                <h3 className="font-display pr-12 text-lg font-semibold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-20" aria-labelledby="privacy-heading">
          <div className="premium-card overflow-hidden rounded-3xl border-blue-200/60 bg-gradient-to-br from-white via-slate-50/80 to-teal-50/30 p-8 md:p-10">
            <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <h2 id="privacy-heading" className="font-display text-2xl font-semibold tracking-tight text-slate-900">
                  Privacy and accountability
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
                  Residents stay at the center: records are encrypted at rest, access follows consent and facility roles,
                  and important actions leave an audit trail your leadership can stand behind.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <span className="meta-chip">Encryption at rest</span>
                  <span className="meta-chip">Consent-aware family portal</span>
                  <span className="meta-chip">Role-based staff &amp; admin tools</span>
                </div>
              </div>
              <div className="w-full shrink-0 rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-md lg:max-w-sm">
                <p className="font-display text-base font-semibold text-slate-900">Ready when you are</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Sign in with Google. You will land in the workspace that matches your role — family, staff, or admin.
                </p>
                <button
                  type="button"
                  onClick={primaryCta}
                  disabled={loading}
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-950 px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <User className="h-4 w-4" aria-hidden />
                  {primaryCtaLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
