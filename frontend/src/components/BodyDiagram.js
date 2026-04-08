import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageCircle, X, ChevronRight, RotateCcw, Layers3 } from 'lucide-react';
import Body from 'react-muscle-highlighter';
import { AREA_LABELS } from './anatomyPaths';

let INTERNAL_SVG_CACHE = null;
let INTERNAL_SVG_REQUEST = null;

// ─── Front / Back: muscle-highlighter mappings ──────────────────────────────

const AREA_TO_SLUGS = {
  head: [{ slug: 'head' }],
  brain: [{ slug: 'head' }],
  eye: [{ slug: 'head' }],
  ear: [{ slug: 'head' }],
  neck: [{ slug: 'neck' }],
  shoulder: [{ slug: 'deltoids' }],
  chest: [{ slug: 'chest' }],
  heart: [{ slug: 'chest' }],
  lungs: [{ slug: 'chest' }],
  spine: [{ slug: 'upper-back' }, { slug: 'lower-back' }],
  abdomen: [{ slug: 'abs' }, { slug: 'obliques' }],
  liver: [{ slug: 'abs' }, { slug: 'obliques', side: 'right' }],
  stomach: [{ slug: 'abs' }, { slug: 'obliques', side: 'left' }],
  kidney: [{ slug: 'lower-back' }],
  pelvis: [{ slug: 'gluteal' }, { slug: 'adductors' }],
  hip: [{ slug: 'gluteal' }, { slug: 'adductors' }],
  elbow: [{ slug: 'triceps' }, { slug: 'forearm' }],
  wrist: [{ slug: 'forearm' }, { slug: 'hands' }],
  hand: [{ slug: 'hands' }],
  thigh: [{ slug: 'quadriceps' }, { slug: 'hamstring' }, { slug: 'adductors' }],
  knee: [{ slug: 'knees' }],
  ankle: [{ slug: 'ankles' }, { slug: 'tibialis' }],
  foot: [{ slug: 'feet' }],
  general: [],
};

const SLUG_TO_AREA = {
  head: 'head',
  neck: 'neck',
  deltoids: 'shoulder',
  chest: 'chest',
  'upper-back': 'spine',
  'lower-back': 'spine',
  abs: 'abdomen',
  obliques: 'abdomen',
  gluteal: 'hip',
  adductors: 'thigh',
  triceps: 'elbow',
  forearm: 'wrist',
  hands: 'hand',
  quadriceps: 'thigh',
  hamstring: 'thigh',
  knees: 'knee',
  ankles: 'ankle',
  tibialis: 'ankle',
  feet: 'foot',
  biceps: 'shoulder',
  calves: 'ankle',
  trapezius: 'spine',
};

function dedupeParts(parts) {
  const merged = new Map();
  parts.forEach((part) => {
    const key = `${part.slug}:${part.side || 'common'}`;
    merged.set(key, part);
  });
  return Array.from(merged.values());
}

// ─── Internal: UBERON ontology ID → app area name ───────────────────────────
// SVG source: anatomogram package (EMBL-EBI Expression Atlas), homo_sapiens.male.svg

const UBERON_TO_AREA = {
  // Brain & nervous system
  UBERON_0000955: 'brain',
  UBERON_0001876: 'brain', // hippocampus
  UBERON_0001870: 'brain', // frontal cortex
  UBERON_0001871: 'brain', // temporal lobe
  UBERON_0000451: 'brain', // prefrontal cortex
  UBERON_0002037: 'brain', // cerebellum
  UBERON_0002245: 'brain', // corpus callosum
  UBERON_0001897: 'brain',
  UBERON_0001898: 'brain',

  // Heart & vasculature
  UBERON_0000948: 'heart',
  UBERON_0002084: 'heart', // right ventricle
  UBERON_0002079: 'heart', // left atrium
  UBERON_0002146: 'heart', // mitral valve
  UBERON_0002135: 'heart', // aortic valve
  UBERON_0001621: 'heart', // coronary artery
  UBERON_0002372: 'heart', // pulmonary artery
  UBERON_0002046: 'chest', // aorta

  // Lungs & airways
  UBERON_0002048: 'lungs',
  UBERON_0002185: 'lungs', // bronchus
  UBERON_0003126: 'neck',  // carotid artery

  // Liver
  UBERON_0002107: 'liver',

  // Stomach
  UBERON_0000945: 'stomach',

  // Kidneys
  UBERON_0002113: 'kidney',
  UBERON_0001225: 'kidney', // renal cortex
  UBERON_0001135: 'kidney', // ureter

  // Spine / vertebral column
  UBERON_0001134: 'spine',
  UBERON_0001736: 'spine', // cervical vertebra

  // Pelvis & urinary
  UBERON_0001264: 'pelvis',
  UBERON_0001000: 'pelvis', // urinary bladder
  UBERON_0001255: 'pelvis', // gallbladder

  // Abdomen – intestines
  UBERON_0001155: 'abdomen', // large intestine
  UBERON_0002110: 'abdomen',
  UBERON_0002114: 'abdomen', // small intestine
  UBERON_0002108: 'abdomen',
  UBERON_0001154: 'abdomen', // appendix
  UBERON_0001052: 'abdomen', // rectum
  UBERON_0002106: 'abdomen', // spleen
  UBERON_0001021: 'abdomen', // pancreas
  UBERON_0001103: 'chest',   // diaphragm

  // Chest / thorax
  UBERON_0000977: 'chest',
  UBERON_0000956: 'chest',
};

// ─── InternalAnatomogram – React 19-compatible wrapper ──────────────────────

function InternalAnatomogram({ areaMap, selectedArea, onSelectArea }) {
  const containerRef = useRef(null);
  const svgInjected = useRef(false);

  const applyInternalSvgMode = useCallback((svg) => {
    if (!svg) return;

    svg.setAttribute('width', '100%');
    svg.setAttribute('height', 'auto');
    svg.style.display = 'block';
    svg.style.maxHeight = '560px';
    svg.style.margin = '0 auto';

    const layerOutline = svg.querySelector('#LAYER_OUTLINE');
    if (layerOutline) {
      layerOutline.style.display = 'none';
    }

    const efoLayer = svg.querySelector('#LAYER_EFO');
    if (efoLayer) {
      Array.from(efoLayer.children).forEach((node) => {
        if (!node.id || !UBERON_TO_AREA[node.id]) {
          node.style.display = 'none';
          return;
        }

        node.style.display = '';
        node.style.fill = 'rgba(148,163,184,0.18)';
        node.style.stroke = '#94a3b8';
        node.style.strokeWidth = '0.18';
        node.style.cursor = 'pointer';
        node.style.transition = 'fill 0.2s, stroke 0.2s';
      });
    }
  }, []);

  // Fetch and inject the SVG once
  useEffect(() => {
    if (svgInjected.current) return;

    const injectSvg = (text) => {
      if (!containerRef.current) return;
      containerRef.current.innerHTML = text;
      const svg = containerRef.current.querySelector('svg');
      applyInternalSvgMode(svg);
      svgInjected.current = true;
    };

    if (INTERNAL_SVG_CACHE) {
      injectSvg(INTERNAL_SVG_CACHE);
      return;
    }

    if (!INTERNAL_SVG_REQUEST) {
      INTERNAL_SVG_REQUEST = fetch('/homo_sapiens.male.svg').then((r) => r.text());
    }

    INTERNAL_SVG_REQUEST
      .then((text) => {
        INTERNAL_SVG_CACHE = text;
        injectSvg(text);
      })
      .catch(() => {
        if (containerRef.current)
          containerRef.current.innerHTML =
            '<p style="color:#94a3b8;text-align:center;padding:2rem">Could not load diagram.</p>';
      });
  }, [applyInternalSvgMode]);

  // Re-apply highlight / selection colours whenever state changes
  useEffect(() => {
    if (!containerRef.current || !svgInjected.current) return;
    const svg = containerRef.current.querySelector('svg');
    if (!svg) return;

    const areasWithRecords = new Set(
      Object.entries(areaMap)
        .filter(([, evts]) => evts && evts.length > 0)
        .map(([area]) => area)
    );

    Object.keys(UBERON_TO_AREA).forEach((id) => {
      const el = svg.querySelector(`[id="${id}"]`);
      if (!el) return;
      const area = UBERON_TO_AREA[id];
      const isSelected = selectedArea?.area === area;
      const hasRecords = areasWithRecords.has(area);

      if (isSelected) {
        el.style.fill = 'rgba(79,70,229,0.72)';
        el.style.stroke = '#312e81';
        el.style.strokeWidth = '0.5';
      } else if (hasRecords) {
        el.style.fill = 'rgba(225,29,72,0.56)';
        el.style.stroke = '#be123c';
        el.style.strokeWidth = '0.35';
      } else {
        el.style.fill = 'rgba(148,163,184,0.18)';
        el.style.stroke = '#94a3b8';
        el.style.strokeWidth = '0.18';
      }
    });
  }, [areaMap, selectedArea]);

  const handleClick = useCallback(
    (e) => {
      let el = e.target;
      while (el && el !== containerRef.current) {
        if (el.id && UBERON_TO_AREA[el.id]) {
          onSelectArea(UBERON_TO_AREA[el.id]);
          return;
        }
        el = el.parentElement;
      }
    },
    [onSelectArea]
  );

  return (
    <div
      ref={containerRef}
      onClick={handleClick}
      className="w-full max-w-xs mx-auto"
      style={{ minHeight: 320 }}
    />
  );
}

// ─── Main BodyDiagram component ──────────────────────────────────────────────

export default function BodyDiagram({ bodyAreas, onOpenChat, formatDate }) {
  const [selectedArea, setSelectedArea] = useState(null);
  const [side, setSide] = useState('front');

  const areaMap = useMemo(
    () =>
      (bodyAreas || []).reduce((acc, { area, events }) => {
        acc[area] = events || [];
        return acc;
      }, {}),
    [bodyAreas]
  );

  const highlightedParts = useMemo(() => {
    const parts = [];
    Object.entries(areaMap).forEach(([area, events]) => {
      if (!events || events.length === 0) return;
      const mappings = AREA_TO_SLUGS[area] || [];
      mappings.forEach((mapping) => {
        parts.push({
          ...mapping,
          color: '#f43f5e',
          styles: {
            fill: 'rgba(244, 63, 94, 0.68)',
            stroke: '#be123c',
            strokeWidth: 1,
          },
        });
      });
    });

    if (selectedArea) {
      (AREA_TO_SLUGS[selectedArea.area] || []).forEach((mapping) => {
        parts.push({
          ...mapping,
          color: '#4f46e5',
          styles: {
            fill: 'rgba(79, 70, 229, 0.82)',
            stroke: '#312e81',
            strokeWidth: 1.5,
          },
        });
      });
    }

    return dedupeParts(parts);
  }, [areaMap, selectedArea]);

  const handleBodyPartPress = (part) => {
    const area = SLUG_TO_AREA[part.slug] || 'general';
    setSelectedArea({ area, events: areaMap[area] || [] });
  };

  const handleInternalSelect = useCallback(
    (area) => {
      setSelectedArea({ area, events: areaMap[area] || [] });
    },
    [areaMap]
  );

  const areaLabel = selectedArea ? (AREA_LABELS[selectedArea.area] || selectedArea.area) : '';

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.72fr)] lg:items-start">
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="relative order-2 lg:order-1"
      >
        <div className="premium-panel overflow-hidden rounded-[32px] p-5">
          {/* View tabs */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Interactive anatomy</p>
              <p className="mt-1 text-sm text-slate-500">Choose a view, then select an area to explore related records.</p>
            </div>
            <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSide('front')}
              className={`flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-sm font-medium transition-colors ${
                side === 'front'
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'bg-white/80 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              Front
            </button>
            <button
              type="button"
              onClick={() => setSide('back')}
              className={`rounded-2xl px-3.5 py-2 text-sm font-medium transition-colors ${
                side === 'back'
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'bg-white/80 text-slate-600 hover:bg-slate-100'
              }`}
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setSide('internal')}
              className={`flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-sm font-medium transition-colors ${
                side === 'internal'
                  ? 'bg-slate-950 text-white shadow-sm'
                  : 'bg-white/80 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Layers3 className="w-4 h-4" />
              Internal
            </button>
            </div>
          </div>

          <div className="flex justify-center px-2">
            <div className={side === 'internal' ? 'block w-full' : 'hidden w-full'}>
              <InternalAnatomogram
                areaMap={areaMap}
                selectedArea={selectedArea}
                onSelectArea={handleInternalSelect}
              />
            </div>
            <div className={side === 'internal' ? 'hidden' : 'block'}>
              <Body
                data={highlightedParts}
                side={side}
                gender="male"
                scale={1.7}
                onBodyPartPress={handleBodyPartPress}
                border="#d6d3d1"
                defaultFill="#e7e5e4"
                defaultStroke="none"
                defaultStrokeWidth={0}
                hiddenParts={['hair']}
                colors={['#fca5a5', '#ef4444', '#b91c1c']}
              />
            </div>
          </div>
        </div>
        <p className="mx-auto mt-3 max-w-sm text-center text-sm leading-6 text-slate-500">
          <span className="text-rose-500">Rose</span> = has records,{' '}
          <span className="text-indigo-500">blue</span> = selected. Click any region.
        </p>
      </motion.div>

      <AnimatePresence mode="wait">
        {selectedArea ? (
          <motion.div
            key={selectedArea.area}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="premium-panel order-1 w-full overflow-hidden rounded-[32px] lg:order-2 lg:sticky lg:top-36"
          >
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-white/80 px-6 py-5">
              <h3 className="text-lg font-semibold tracking-[-0.03em] text-slate-900">{areaLabel}</h3>
              <button
                onClick={() => setSelectedArea(null)}
                className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-80 space-y-2 overflow-y-auto p-4">
              {selectedArea.events.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 px-4 py-5 text-center">
                  <p className="text-sm font-medium text-slate-700">No records for this area yet.</p>
                  <p className="mt-1 text-sm text-slate-500">You can still ask the AI general questions about this body area.</p>
                </div>
              ) : (
                selectedArea.events.map((ev) => (
                  <motion.div
                    key={ev.event_id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-white/80 p-3 hover:bg-white"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-slate-900 truncate">{ev.summary}</p>
                      <p className="text-xs text-slate-500">{formatDate(ev.date)}</p>
                    </div>
                    <button
                      onClick={() => onOpenChat(ev)}
                      className="flex-shrink-0 rounded-full bg-indigo-100 p-2 text-indigo-600 transition-colors hover:bg-indigo-200"
                      title="Chat about this"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </motion.div>
                ))
              )}
            </div>
            <div className="border-t border-slate-200/80 p-4">
              {selectedArea.events.length === 0 && (
                <p className="mb-3 text-center text-xs text-slate-500">You can still ask the AI about this body part.</p>
              )}
              <button
                onClick={() => onOpenChat({ areaContext: areaLabel })}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 px-4 py-3 text-white transition-colors hover:bg-slate-800"
              >
                <MessageCircle className="w-5 h-5" />
                Chat about this area
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="placeholder"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="premium-card order-1 flex w-full flex-col items-center justify-center rounded-[32px] border-2 border-dashed border-slate-200 py-16 px-6 text-center lg:order-2"
          >
            <p className="font-medium text-slate-700">Select a body region</p>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              Choose a region on the body map to see related records here. This side panel stays focused so the experience feels calm and easy to follow.
            </p>
            <ChevronRight className="w-10 h-10 text-slate-300 mt-4" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
