import { Priority, RequirementCategory, VagueTermFilter } from '@briefready/contracts';

export interface VagueTermRule {
  term: string;
  category: RequirementCategory;
  whatToDefine: string;
  question: string;
  priority: Priority;
  templates?: Array<'ecommerce' | 'saas' | 'marketing'>;
  /** Context regexes that indicate a false positive (e.g., "Modern Warfare"). */
  falsePositiveContexts?: RegExp[];
}

interface VagueGroupInput {
  terms: string[];
  category: RequirementCategory;
  whatToDefine: string;
  question: string;
  priority: Priority;
  templates?: Array<'ecommerce' | 'saas' | 'marketing'>;
  falsePositiveContexts?: RegExp[];
}

const VAGUE_GROUPS: VagueGroupInput[] = [
  {
    terms: [
      'modern',
      'sleek',
      'look great',
      'looks great',
      'stunning',
      'beautiful',
      'gorgeous',
      'attractive',
      'eye-catching',
      'eye catching',
      'polished',
      'clean design',
      'minimalist',
      'minimalistic',
      'trendy',
      'fresh look',
      'premium look',
      'luxury',
      'high-end',
      'upscale',
      'stylish',
      'cool',
      'nice looking',
      'pretty',
      'vibrant',
      'aesthetic',
      'classy',
      'sharp',
      'professional look',
      'memorable',
      'wow factor',
      'cutting-edge',
      'next-gen',
    ],
    category: 'Design',
    whatToDefine: 'Subjective visual style — needs 2-3 reference sites, brand colors, or typography rules.',
    question: 'Could you share 2–3 reference websites whose look and feel you like, along with any existing brand colors or logo files?',
    priority: 'medium',
    falsePositiveContexts: [/\bmodern warfare\b/i, /\bmodern family\b/i, /\bmodern art\b/i, /\bclean energy\b/i],
  },
  {
    terms: [
      'simple to use',
      'easy to use',
      'user-friendly',
      'user friendly',
      'intuitive',
      'seamless',
      'effortless',
      'smooth experience',
      'frictionless',
      'foolproof',
      'straightforward',
      'convenient',
      'accessible',
      'engaging',
      'interactive',
      'delightful',
      'snappy',
      'super fast',
      'blazing fast',
      'lightning fast',
    ],
    category: 'Scope',
    whatToDefine: 'Subjective UX goal — needs defined user flows, target actions, and concrete acceptance criteria.',
    question: 'Which specific user steps matter most (for example, checkout in under 3 clicks, guest vs. account login, or mobile-first ordering)?',
    priority: 'medium',
    falsePositiveContexts: [/\bsimple syrup\b/i],
  },
  {
    terms: [
      'asap',
      'quickly',
      'soon',
      'urgent',
      'urgently',
      'rush',
      'right away',
      'immediately',
      'fast turnaround',
      'quick turnaround',
      'tight deadline',
      'shortly',
      'as soon as possible',
      'in no time',
      'yesterday',
      'early next month',
      'sometime soon',
      'before long',
      'fast',
    ],
    category: 'Timeline',
    whatToDefine: 'Ambiguous timeline — needs an exact target launch date and any hard event deadlines.',
    question: 'What is your target launch date, and is there a fixed event or milestone driving that deadline?',
    priority: 'high',
    falsePositiveContexts: [/\bfast food\b/i, /\bfast-growing\b/i, /\bfast fashion\b/i, /\bbreakfast\b/i],
  },
  {
    terms: [
      'simple',
      'basic',
      'standard',
      'lightweight',
      'small website',
      'mini site',
      'mvp',
      'full-featured',
      'all-in-one',
      'comprehensive',
      'complete solution',
      'everything we need',
      'the usual',
      'normal features',
      'similar to',
      'like amazon',
      'like airbnb',
      'like uber',
      'like shopify',
      'a few pages',
      'several features',
      'some integrations',
      'various',
      'etc.',
      'and more',
      'and so on',
      'stuff like that',
      'things like that',
    ],
    category: 'Scope',
    whatToDefine: 'Unbounded scope — needs an explicit list of pages, product count, and required features.',
    question: 'How many pages and products/items do you expect at launch, and which exact features are must-haves for version 1?',
    priority: 'high',
    falsePositiveContexts: [/\bsimple syrup\b/i, /\bsimple to use\b/i],
  },
  {
    terms: [
      'future-proof',
      'secure',
      'reliable',
      'optimized',
      'smart',
      'automated',
      'personalized',
      'flexible',
      'dynamic',
      'solid',
    ],
    category: 'Technical',
    whatToDefine: 'Non-functional buzzword — needs measurable targets (traffic, uptime, integrations, or compliance rules).',
    question: 'Are there specific technical or performance targets we should plan for (such as expected traffic, third-party integrations, or compliance needs)?',
    priority: 'low',
    falsePositiveContexts: [/\bsmartphone\b/i],
  },
  {
    terms: ['high-converting', 'seo-friendly', 'seo friendly', 'mobile-friendly', 'mobile friendly', 'responsive', 'lead-generating'],
    category: 'Scope',
    whatToDefine: 'Marketing outcomes and mobile readiness need an audience, measurable target, or supported device range.',
    question: 'Which audience, conversion or lead target, and mobile devices should this marketing experience support?',
    priority: 'medium',
    templates: ['marketing'],
  },
  {
    terms: ['high-converting', 'mobile-friendly', 'mobile friendly', 'responsive', 'frictionless checkout', 'seamless checkout', 'conversion-optimized'],
    category: 'Feature',
    whatToDefine: 'Checkout goals need concrete behavior, supported devices, or measurable success criteria.',
    question: 'Which checkout steps, devices, and measurable success criteria should define the purchase flow?',
    priority: 'medium',
    templates: ['ecommerce'],
  },
  {
    terms: [
      'scalable',
      'robust',
      'enterprise-grade',
      'best-in-class',
      'world-class',
      'high performance',
      'ai-powered',
      'customizable',
      'flexible',
      'dynamic',
      'automated',
      'modern stack',
      'best practices',
      'clean code',
      'real-time',
      'real time',
    ],
    category: 'Technical',
    whatToDefine: 'Technical quality needs measurable capacity, performance, integration, or reliability requirements.',
    question: 'What usage scale, response time, uptime, or integration requirements should this software meet?',
    priority: 'medium',
    templates: ['saas'],
  },
];

export const VAGUE_TERM_RULES: VagueTermRule[] = VAGUE_GROUPS.flatMap((group) =>
  group.terms.map((term) => ({
    term,
    category: group.category,
    whatToDefine: group.whatToDefine,
    question: group.question,
    priority: group.priority,
    templates: group.templates,
    falsePositiveContexts: group.falsePositiveContexts,
  }))
);

export interface VagueMatch {
  term: string;
  quote: string;
  quoteStart: number;
  quoteEnd: number;
  category: RequirementCategory;
  whatToDefine: string;
  question: string;
  priority: Priority;
  confidence: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NEGATION_PREFIX_REGEX =
  /\b(?:not|no|never|don't|do\s+not|doesn't|does\s+not|won't|will\s+not|avoid|without|instead\s+of|unlike|rather\s+than)\b[^.!?;,\n]{0,22}$/i;
const NEGATION_SUFFIX_REGEX =
  /^\s*[^.!?;,\n]{0,28}\b(?:(?:is|are|was|were|be|being|been)\s+)?(?:not|never|no(?:\s+longer)?|unneeded|unnecessary|unwanted)\b|^\s*[^.!?;,\n]{0,28}\b(?:(?:is|are|was|were|do|does|did|will|would|should|could|must|need)n['\u2019]t\b)/i;
const NEGATION_IN_SPAN_REGEX =
  /\b(?:not|no|never|don't|do\s+not|doesn't|does\s+not|isn't|aren't|wasn't|weren't|won't|will\s+not|shouldn't|should\s+not|without|unneeded|unnecessary|unwanted)\b/i;
const NEGATION_CONTRACTION_SUFFIX_REGEX =
  /^\s*[^.!?;,\n]{0,28}\b(?:is|are|was|were|do|does|did|will|would|should|could|must|need|wo)n?'t\b/i;

/**
 * Returns true when a match is immediately preceded by a negation/exclusion phrase
 * within the same clause (e.g., "we do NOT want a modern theme").
 */
export function isNegatedPrefix(rawText: string, matchStart: number): boolean {
  const prefixStart = Math.max(0, matchStart - 36);
  const prefix = rawText.slice(prefixStart, matchStart).replace(/\u2019/g, "'");
  return NEGATION_PREFIX_REGEX.test(prefix);
}

/** Detects a negation immediately before or after a matched source span. */
export function isNegatedSpan(rawText: string, matchStart: number, matchEnd: number): boolean {
  const spanText = rawText.slice(matchStart, matchEnd).replace(/\u2019/g, "'");
  const suffix = rawText.slice(matchEnd, Math.min(rawText.length, matchEnd + 32)).replace(/\u2019/g, "'");
  return (
    isNegatedPrefix(rawText, matchStart) ||
    NEGATION_SUFFIX_REGEX.test(suffix) ||
    NEGATION_CONTRACTION_SUFFIX_REGEX.test(suffix) ||
    NEGATION_IN_SPAN_REGEX.test(spanText)
  );
}

/**
 * Scans raw client text for subjective/vague buzzwords, recording exact offsets
 * and filtering known false positives (e.g., "Modern Warfare") and negated phrases.
 */
export function detectVagueTerms(rawText: string, templateHint: VagueTermFilter = 'auto'): VagueMatch[] {
  const matches: VagueMatch[] = [];
  const filteredRules = VAGUE_TERM_RULES.filter(
    (rule) =>
      templateHint === 'auto' || !rule.templates || rule.templates.includes(templateHint)
  );

  // Sort longest phrases first so "simple to use" claims its span before "simple".
  const sortedRules = filteredRules.sort((a, b) => b.term.length - a.term.length);

  for (const rule of sortedRules) {
    const escaped = escapeRegex(rule.term);
    const startsWithWord = /^\w/.test(rule.term);
    const endsWithWord = /\w$/.test(rule.term);
    const pattern = new RegExp(
      `${startsWithWord ? '\\b' : ''}${escaped}${endsWithWord ? '\\b' : ''}`,
      'gi'
    );

    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rawText)) !== null) {
      const start = match.index;
      const end = start + match[0].length;

      // Skip if this span overlaps a longer already-captured vague phrase.
      const overlaps = matches.some((m) => !(end <= m.quoteStart || start >= m.quoteEnd));
      if (overlaps) continue;

      if (isNegatedSpan(rawText, start, end)) continue;

      // Check local context window (35 chars around match) for false positives.
      const windowStart = Math.max(0, start - 20);
      const windowEnd = Math.min(rawText.length, end + 20);
      const contextSlice = rawText.slice(windowStart, windowEnd);

      const isFalsePositive = rule.falsePositiveContexts?.some((re) => re.test(contextSlice));
      if (isFalsePositive) continue;

      matches.push({
        term: rule.term,
        quote: rawText.slice(start, end),
        quoteStart: start,
        quoteEnd: end,
        category: rule.category,
        whatToDefine: rule.whatToDefine,
        question: rule.question,
        priority: rule.priority,
        confidence: 0.9,
      });
    }
  }

  return matches.sort((a, b) => a.quoteStart - b.quoteStart);
}
