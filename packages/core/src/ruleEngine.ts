import {
  DeliverableItem,
  Priority,
  QuestionItem,
  RequirementCategory,
  RequirementItem,
  VagueTermFilter,
} from '@briefready/contracts';
import { detectVagueTerms, isNegatedSpan, VagueMatch } from './vagueTerms';

export interface ConfirmedRulePattern {
  regex: RegExp;
  titleBuilder: (matchText: string) => string;
  category: RequirementCategory;
}

const CONFIRMED_PATTERNS: ConfirmedRulePattern[] = [
  {
    regex: /\b(e-?commerce\s+(?:website|site|store|platform)|online\s+store)\b/i,
    titleBuilder: () => 'E-commerce storefront',
    category: 'Feature',
  },
  {
    regex: /\b(view\s+(?:our|the)\s+menu|menu\s+display|browse\s+(?:products|catalog|menu))\b/i,
    titleBuilder: (m) => `Menu / catalog display (${m.toLowerCase()})`,
    category: 'Feature',
  },
  {
    regex: /\b(order\s+[^.,;!?\n]{3,45}?\s+online|online\s+ordering|place\s+orders?\s+online)\b/i,
    titleBuilder: () => 'Online ordering flow',
    category: 'Feature',
  },
  {
    regex: /\b(have\s+it\s+delivered|local\s+delivery|home\s+delivery|shipping\s+support|delivery\s+option)\b/i,
    titleBuilder: () => 'Order delivery capability',
    category: 'Fulfillment',
  },
  {
    regex: /\b(book\s+(?:\d+-on-\d+|1-on-1|one-on-one|appointments?|sessions?|classes?|calls?)|appointment\s+booking|calendar\s+scheduling|scheduling)\b/i,
    titleBuilder: () => 'Appointment / session booking & scheduling',
    category: 'Feature',
  },
  {
    regex: /\b(track\s+(?:weekly\s+)?workout\s+plans?|progress\s+tracking|analytics\s+dashboard|dashboard)\b/i,
    titleBuilder: () => 'Tracking / dashboard view',
    category: 'Feature',
  },
  {
    regex: /\b(message\s+(?:their\s+)?coach|in-app\s+(?:chat|messaging)|direct\s+messaging|live\s+chat)\b/i,
    titleBuilder: () => 'Direct messaging feature',
    category: 'Feature',
  },
  {
    regex: /\b(practice\s+areas|attorney\s+bios|team\s+bios|about\s+page|testimonials)\b/i,
    titleBuilder: (m) => `Content section: ${m}`,
    category: 'Content',
  },
  {
    regex: /\b(consultation\s+request\s+form|contact\s+form|lead\s+capture\s+form|intake\s+form|signup\s+form)\b/i,
    titleBuilder: (m) => `Interactive ${m.toLowerCase()}`,
    category: 'Feature',
  },
  {
    regex: /\b(web\s+portal|client\s+portal|customer\s+portal|member\s+portal|mobile\s+app|web\s+app)\b/i,
    titleBuilder: (m) => `Platform: ${m.toLowerCase()}`,
    category: 'Technical',
  },
  {
    regex: /\b(redesign\s+(?:their|our|the)\s+[^.,;!?\n]{3,40}|website\s+redesign)\b/i,
    titleBuilder: () => 'Website redesign scope',
    category: 'Design',
  },
  {
    regex: /\b(blog|cms|content\s+management|admin\s+panel|inventory\s+management)\b/i,
    titleBuilder: (m) => `Management feature: ${m}`,
    category: 'Feature',
  },
  {
    regex: /\b(user\s+(?:login|accounts?|auth(?:entication)?)|google\s+login|oauth|sso|magic\s+link|role-?based\s+access)\b/i,
    titleBuilder: (m) => `Authentication / access: ${m.toLowerCase()}`,
    category: 'Technical',
  },
  {
    regex: /\b(stripe|paypal|square|razorpay|apple\s+pay|subscription\s+billing|recurring\s+(?:billing|invoices?)|invoicing)\b/i,
    titleBuilder: (m) => `Payments / billing: ${m}`,
    category: 'Payments',
  },
  {
    regex: /\b((?:api|crm|erp|webhook|zapier|xero|quickbooks|hubspot|salesforce)\s+(?:integration|sync)|webhooks?)\b/i,
    titleBuilder: (m) => `External integration: ${m}`,
    category: 'Technical',
  },
  {
    regex: /\b(search\s+(?:and|&)\s+filter(?:ing)?|faceted\s+search|product\s+search)\b/i,
    titleBuilder: (m) => `Search & filtering (${m.toLowerCase()})`,
    category: 'Feature',
  },
  {
    regex: /\b(email\s+notifications?|sms\s+(?:alerts?|reminders?|notifications?)|push\s+notifications?)\b/i,
    titleBuilder: (m) => `Notifications: ${m.toLowerCase()}`,
    category: 'Feature',
  },
  {
    regex: /\b((?:csv|pdf|excel)\s+export|export\s+(?:to|as)\s+(?:csv|pdf)|reporting\s+module)\b/i,
    titleBuilder: (m) => `Export / reporting: ${m}`,
    category: 'Feature',
  },
  {
    regex: /\b(multi-?language|localization|i18n)\b/i,
    titleBuilder: () => 'Multi-language / localization support',
    category: 'Technical',
  },
];

const INDIAN_GROUPED_AMOUNT = String.raw`(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?`;
const BUDGET_MENTION_REGEX = new RegExp(
  String.raw`(?:\$|\u20AC|\u00A3|\u20B9|\bRs\.?|\bINR)\s*${INDIAN_GROUPED_AMOUNT}|${INDIAN_GROUPED_AMOUNT}\s*(?:\bINR\b|\bRs\.?)|\bbudget\s+(?:is|of)\s+\d+|\bretainer\b`,
  'i'
);
const TIGHT_BUDGET_THRESHOLD_USD = 1_000;
const TIGHT_BUDGET_THRESHOLD_INR = 100_000;

interface MissingCheck {
  id: string;
  title: string;
  category: RequirementCategory;
  appliesIf: RegExp;
  templates?: string[];
  satisfiedIf: RegExp;
  reason: string;
  question: string;
  priority: Priority;
}

const MISSING_CHECKS: MissingCheck[] = [
  {
    id: 'missing-payment',
    title: 'Payment gateway & checkout rules (TBC)',
    category: 'Payments',
    appliesIf: /\b(e-?commerce|order|checkout|store|shop|subscription|sell|paid|booking)\b/i,
    templates: ['ecommerce', 'saas'],
    satisfiedIf: /\b(stripe|paypal|square|razorpay|shopify\s+payments|apple\s+pay|cash\s+on\s+delivery|offline\s+payment|invoice)\b/i,
    reason: 'Transactional flow mentioned without specifying a payment processor or accepted payment methods.',
    question: 'Which payment gateway(s) do you want to support (e.g., Stripe, PayPal, Apple Pay, or pay-on-pickup)?',
    priority: 'medium',
  },
  {
    id: 'missing-delivery',
    title: 'Delivery radius, pickup & shipping rules (TBC)',
    category: 'Fulfillment',
    appliesIf: /\b(deliver|delivered|delivery|shipping|ship|pickup|fulfillment)\b/i,
    templates: ['ecommerce'],
    satisfiedIf: /\b(radius|zip\s*code|miles|km|fedex|ups|usps|in-store\s+pickup|courier|delivery\s+fee)\b/i,
    reason: 'Delivery was requested, but zones, fees, lead times, and pickup options are unstated.',
    question: 'What are your delivery rules (local radius or zip codes, delivery fees, minimum order, and in-store pickup options)?',
    priority: 'medium',
  },
  {
    id: 'missing-content',
    title: 'Content, photography & product copy ownership (TBC)',
    category: 'Content',
    appliesIf: /\b(product|menu|portfolio|gallery|team|staff|food|dish|catalog(?:ue)?|brand|image|photo|copy|content)\b/i,
    templates: ['ecommerce', 'marketing'],
    satisfiedIf: /\b(we\s+will\s+provide\s+(?:photos|copy|images)|copy\s+is\s+ready|photos\s+ready|brand\s+assets\s+provided)\b/i,
    reason: 'No mention of who supplies product photos, menu/page copy, or brand guidelines.',
    question: 'Will you supply final text copy, product/team photos, and brand assets, or do you need copywriting and photography support?',
    priority: 'medium',
  },
  {
    id: 'missing-deadline',
    title: 'Target launch date & milestones (TBC)',
    category: 'Timeline',
    appliesIf: /./,
    templates: ['ecommerce', 'saas', 'marketing'],
    satisfiedIf: /\b(january|february|march|april|june|july|august|september|october|november|december|\d{1,2}\/\d{1,2}|\d+\s+weeks?|\d+\s+months?|q[1-4]\s+20\d{2})\b|\b(?:in|by|before|after|during|until|starting|from|target(?:ing)?|date\s+is|launch\s+is)\s+may\b|\bmay\s+(?:\d{1,2}(?:st|nd|rd|th)?|20\d{2})\b|\b\d{1,2}(?:st|nd|rd|th)?\s+may(?:\s+20\d{2})?\b/i,
    reason: 'No concrete calendar date or milestone schedule is stated in the request.',
    question: 'What specific target launch date are you aiming for, and are there key review milestones along the way?',
    priority: 'medium',
  },
  {
    id: 'missing-auth',
    title: 'User accounts, roles & permissions (TBC)',
    category: 'Technical',
    appliesIf: /\b(portal|dashboard|track|message|member|account|login|client|coach)\b/i,
    templates: ['saas'],
    satisfiedIf: /\b(oauth|sso|google\s+login|magic\s+link|guest\s+checkout|role-based|admin\s+role)\b/i,
    reason: 'Interactive or portal features mentioned without clarifying authentication or user role permissions.',
    question: 'Do users need accounts/login (email/password, Google sign-in, or guest access), and what roles or permissions exist?',
    priority: 'medium',
  },
  {
    id: 'missing-budget',
    title: 'Budget range & post-launch maintenance (TBC)',
    category: 'Scope',
    appliesIf: /./,
    templates: ['ecommerce', 'saas', 'marketing'],
    satisfiedIf: BUDGET_MENTION_REGEX,
    reason: 'Budget expectations and ongoing hosting/maintenance responsibilities are not defined.',
    question: 'Do you have an estimated budget range for this phase, and who will manage hosting and ongoing updates after launch?',
    priority: 'low',
  },
];

export function inferProjectTitle(rawText: string): string {
  const lower = rawText.toLowerCase();
  if (lower.includes('bakery') || lower.includes('sourdough')) return 'Artisanal Bakery Web & Ordering Brief';
  if (lower.includes('training') || lower.includes('workout') || lower.includes('fitness'))
    return 'Fitness Coaching Portal Brief';
  if (lower.includes('law') || lower.includes('attorney')) return 'Law Firm Website Redesign Brief';
  if (lower.includes('e-commerce') || lower.includes('ecommerce') || lower.includes('online store'))
    return 'E-Commerce Website Brief';
  if (lower.includes('portal') || lower.includes('dashboard')) return 'Web Portal Project Brief';

  const forMatch =
    /\bfor\s+(?:our|the|a)\s+([a-z0-9][a-z0-9\s&-]{2,32}?)(?=\s+(?:business|company|firm|studio|team|agency|to|that|which|where|with)\b|[.,!?\n]|$)/i.exec(
      rawText
    );
  if (forMatch?.[1]) {
    const subject = forMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
    return `${subject} Project Brief`;
  }
  return 'Client Project Brief';
}

export function extractConfirmedByRules(
  rawText: string,
  vagueTermFilter: VagueTermFilter = 'auto'
): RequirementItem[] {
  const items: RequirementItem[] = [];
  const usedSpans: Array<{ start: number; end: number }> = [];

  CONFIRMED_PATTERNS.forEach((pattern, index) => {
    const flags = pattern.regex.flags.includes('g')
      ? pattern.regex.flags
      : `${pattern.regex.flags}g`;
    const globalRegex = new RegExp(pattern.regex.source, flags);
    let match: RegExpExecArray | null;
    let matchNum = 0;

    while ((match = globalRegex.exec(rawText)) !== null) {
      const quoteStart = match.index;
      const quoteEnd = quoteStart + match[0].length;
      const overlaps = usedSpans.some((s) => !(quoteEnd <= s.start || quoteStart >= s.end));
      if (overlaps || isNegatedSpan(rawText, quoteStart, quoteEnd)) continue;

      matchNum += 1;
      usedSpans.push({ start: quoteStart, end: quoteEnd });
      const exactQuote = rawText.slice(quoteStart, quoteEnd);

      items.push({
        id: `conf-rule-${index + 1}-${matchNum}`,
        title: pattern.titleBuilder(exactQuote),
        status: 'confirmed',
        category: pattern.category,
        quote: exactQuote,
        quoteStart,
        quoteEnd,
        confidence: 1,
      });
    }
  });

  // Deterministic verb-object extractor for concrete clauses free of vague terms
  const verbObjectRegex =
    /\b(?:allow\s+(?:users|customers|clients|admins)\s+to|integrate\s+with)\s+([^.,;!?\n]{4,55})/gi;
  let voMatch: RegExpExecArray | null;
  let voIdx = 0;
  while ((voMatch = verbObjectRegex.exec(rawText)) !== null) {
    const quoteStart = voMatch.index;
    const quoteEnd = quoteStart + voMatch[0].length;
    const overlaps = usedSpans.some((s) => !(quoteEnd <= s.start || quoteStart >= s.end));
    if (overlaps || isNegatedSpan(rawText, quoteStart, quoteEnd)) continue;

    const exactQuote = rawText.slice(quoteStart, quoteEnd).trim();
    if (detectVagueTerms(exactQuote, vagueTermFilter).length > 0) continue;

    voIdx += 1;
    usedSpans.push({ start: quoteStart, end: quoteStart + exactQuote.length });
    items.push({
      id: `conf-vo-${voIdx}`,
      title: `Capability: ${exactQuote}`,
      status: 'confirmed',
      category: 'Feature',
      quote: exactQuote,
      quoteStart,
      quoteEnd: quoteStart + exactQuote.length,
      confidence: 0.9,
    });
  }

  return items;
}

/**
 * Routes requirement-sounding sentences that were not matched by explicit
 * confirmed patterns into Unclear (never Confirmed) to enforce Zero Silent Assumptions.
 */
export function extractUnparsedRequirementClausesAsUnclear(
  rawText: string,
  confirmedItems: RequirementItem[],
  existingUnclear: RequirementItem[]
): RequirementItem[] {
  if (confirmedItems.length > 0) return [];

  const clauses: RequirementItem[] = [];
  const sentences = rawText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12 && s.length <= 180);

  for (const sentence of sentences.slice(0, 3)) {
    const idx = rawText.indexOf(sentence);
    if (idx === -1) continue;
    const end = idx + sentence.length;

    const overlapsUnclear = existingUnclear.some(
      (i) => i.quoteStart !== undefined && i.quoteEnd !== undefined && !(end <= i.quoteStart || idx >= i.quoteEnd)
    );
    if (overlapsUnclear) continue;

    if (/\b(want|need|must|include|should|build|create|display|support)\b/i.test(sentence)) {
      const cleanSentence = sentence.replace(/[.!?]+$/, '');
      clauses.push({
        id: `unclear-clause-${clauses.length + 1}`,
        title: `Needs scope verification: ${cleanSentence}`,
        status: 'unclear',
        category: 'General',
        quote: sentence,
        quoteStart: idx,
        quoteEnd: end,
        reason: 'Needs manual scope verification — no explicit deliverable pattern matched with certainty.',
        question: `Could you clarify the exact deliverables and acceptance criteria for: "${cleanSentence}"?`,
        confidence: 0.5,
        priority: 'medium',
      });
    }
  }

  return clauses;
}

export function vagueMatchToRequirement(match: VagueMatch, idx: number): RequirementItem {
  return {
    id: `unclear-rule-${idx + 1}`,
    title: `"${match.quote}" needs concrete definition`,
    status: 'unclear',
    category: match.category,
    quote: match.quote,
    quoteStart: match.quoteStart,
    quoteEnd: match.quoteEnd,
    reason: match.whatToDefine,
    question: match.question,
    confidence: match.confidence,
    priority: match.priority,
  };
}

export function extractUnclearByRules(
  rawText: string,
  vagueTermFilter: VagueTermFilter = 'auto'
): {
  items: RequirementItem[];
  buzzwordsCaught: number;
} {
  const vagueMatches = detectVagueTerms(rawText, vagueTermFilter);
  const items = vagueMatches.map((m, idx) => vagueMatchToRequirement(m, idx));

  // Also flag tentative / conditional scope phrases ("if possible", "maybe", "thinking about")
  const tentativeRegex = /\b(if\s+possible|maybe|thinking\s+about|nice\s+to\s+have|eventually)\b[^.,;!?\n]{0,45}/gi;
  let tentativeMatch: RegExpExecArray | null;
  let extraIdx = 0;
  while ((tentativeMatch = tentativeRegex.exec(rawText)) !== null) {
    const start = tentativeMatch.index;
    const end = start + tentativeMatch[0].length;
    const overlaps = items.some(
      (i) => i.quoteStart !== undefined && i.quoteEnd !== undefined && !(end <= i.quoteStart || start >= i.quoteEnd)
    );
    if (overlaps) continue;
    extraIdx += 1;
    const quote = rawText.slice(start, end).trim();
    items.push({
      id: `unclear-tentative-${extraIdx}`,
      title: `Tentative scope: "${quote}"`,
      status: 'unclear',
      category: 'Scope',
      quote,
      quoteStart: start,
      quoteEnd: start + quote.length,
      reason: 'Phrased as optional or tentative — clarify whether this is in v1 scope or phase 2.',
      question: `Should "${quote}" be included in the initial launch scope, or deferred to a later phase?`,
      confidence: 0.85,
      priority: 'medium',
    });
  }

  return { items, buzzwordsCaught: vagueMatches.length };
}

export function extractMissingByRules(rawText: string, templateHint?: string): RequirementItem[] {
  const missing: RequirementItem[] = [];
  const useTemplate = templateHint && templateHint !== 'auto';
  for (const check of MISSING_CHECKS) {
    const matchesTemplate = !useTemplate || !check.templates || check.templates.includes(templateHint);
    if (matchesTemplate && check.appliesIf.test(rawText) && !check.satisfiedIf.test(rawText)) {
      missing.push({
        id: check.id,
        title: check.title,
        status: 'missing',
        category: check.category,
        reason: check.reason,
        question: check.question,
        priority: check.priority,
      });
    }
  }
  return missing;
}

export function isHighComplexityScope(rawText: string, confirmedCount: number): boolean {
  return (
    confirmedCount >= 4 ||
    /\b(marketplace|multi-?vendor|custom\s+erp|mobile\s+app|ios\s+and\s+android|real-?time\s+sync)\b/i.test(
      rawText
    )
  );
}

export function findTightTimelineMatch(rawText: string): { index: number; quote: string } | null {
  const match =
    /\b(24\s*hours?|48\s*hours?|[1-3]\s+days?|this\s+week|tomorrow|yesterday)\b/i.exec(rawText);
  return match ? { index: match.index, quote: match[0] } : null;
}

export function detectConflictsByRules(
  rawText: string,
  confirmedItems: RequirementItem[]
): RequirementItem[] {
  const conflicts: RequirementItem[] = [];
  const highComplexity = isHighComplexityScope(rawText, confirmedItems.length);
  const tightBudgetMatch = findTightBudgetMatch(rawText);
  const tightTimelineMatch = findTightTimelineMatch(rawText);

  if (highComplexity && tightBudgetMatch) {
    const start = tightBudgetMatch.index;
    const quote = tightBudgetMatch.quote;
    conflicts.push({
      id: 'conflict-budget-scope',
      title: 'Scope vs. budget feasibility conflict',
      status: 'unclear',
      category: 'Scope',
      quote,
      quoteStart: start,
      quoteEnd: start + quote.length,
      reason: `Multi-feature or complex scope combined with a ${quote} budget constraint requires phased prioritization.`,
      question: `Given the ${quote} budget, which core features are must-haves for v1 and which can wait for phase 2?`,
      confidence: 0.9,
      priority: 'high',
    });
  }

  if (highComplexity && tightTimelineMatch) {
    const start = tightTimelineMatch.index;
    const quote = tightTimelineMatch.quote;
    conflicts.push({
      id: 'conflict-timeline-scope',
      title: 'Scope vs. timeline feasibility conflict',
      status: 'unclear',
      category: 'Timeline',
      quote,
      quoteStart: start,
      quoteEnd: start + quote.length,
      reason: `Complex feature set paired with a "${quote}" delivery expectation requires explicit MVP cuts.`,
      question: `To hit "${quote}", would you like to launch a stripped-down v1 first and schedule full features in a follow-up sprint?`,
      confidence: 0.9,
      priority: 'high',
    });
  }

  return conflicts;
}

export function findTightBudgetMatch(rawText: string): { index: number; quote: string } | null {
  const patterns = [
    {
      regex: new RegExp(String.raw`\$\s*(${INDIAN_GROUPED_AMOUNT})`, 'gi'),
      threshold: TIGHT_BUDGET_THRESHOLD_USD,
      inclusive: false,
    },
    {
      regex: new RegExp(String.raw`(?:\u20B9|\bRs\.?|\bINR)\s*(${INDIAN_GROUPED_AMOUNT})`, 'gi'),
      threshold: TIGHT_BUDGET_THRESHOLD_INR,
      inclusive: true,
    },
    {
      regex: new RegExp(String.raw`(${INDIAN_GROUPED_AMOUNT})\s*(?:\bINR\b|\bRs\.?)`, 'gi'),
      threshold: TIGHT_BUDGET_THRESHOLD_INR,
      inclusive: true,
    },
  ];
  const candidates: Array<{ index: number; quote: string }> = [];

  for (const { regex, threshold, inclusive } of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(rawText)) !== null) {
      const amount = Number(match[1].replace(/,/g, ''));
      if (inclusive ? amount <= threshold : amount < threshold) {
        candidates.push({ index: match.index, quote: match[0] });
      }
    }
  }

  return candidates.sort((a, b) => a.index - b.index)[0] ?? null;
}

export function buildDeliverablesFromConfirmed(items: RequirementItem[]): DeliverableItem[] {
  return items
    .filter((item) => item.status === 'confirmed')
    .map((item, idx) => ({
      id: `deliv-${idx + 1}`,
      sourceItemId: item.id,
      title: item.title,
      category: item.category,
      sourceQuote: item.quote,
      checked: true,
    }));
}

const QUESTION_TOPIC_GROUPS: Array<{ topic: string; regex: RegExp }> = [
  { topic: 'payment', regex: /\b(payment|stripe|paypal|checkout|gateway)\b/i },
  { topic: 'delivery', regex: /\b(delivery|shipping|pickup|radius|zip)\b/i },
  { topic: 'timeline', regex: /\b(launch\s+date|target\s+date|deadline|milestone)\b/i },
  { topic: 'budget', regex: /\b(budget|retainer|cost|pricing)\b/i },
  { topic: 'auth', regex: /\b(login|account|auth|oauth|role|permission)\b/i },
  { topic: 'content', regex: /\b(photos|photography|copywriting|brand\s+assets|text\s+copy)\b/i },
];

export function buildQuestionsFromItems(items: RequirementItem[]): QuestionItem[] {
  const priorityOrder: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
  const seenQuestions = new Set<string>();
  const seenMissingTopics = new Set<string>();
  const questions: QuestionItem[] = [];

  const candidates = items
    .filter((item) => (item.status === 'unclear' || item.status === 'missing') && item.question)
    .sort((a, b) => priorityOrder[a.priority ?? 'medium'] - priorityOrder[b.priority ?? 'medium']);

  for (const item of candidates) {
    const normalized = (item.question ?? '').trim().toLowerCase();
    if (!normalized || seenQuestions.has(normalized)) continue;

    if (item.status === 'missing') {
      const matchedTopic = QUESTION_TOPIC_GROUPS.find((g) => g.regex.test(normalized))?.topic;
      if (matchedTopic) {
        if (seenMissingTopics.has(matchedTopic)) continue;
        seenMissingTopics.add(matchedTopic);
      }
    }

    seenQuestions.add(normalized);

    questions.push({
      id: `q-${questions.length + 1}`,
      sourceItemId: item.id,
      question: item.question!.trim(),
      priority: item.priority ?? 'medium',
      sourceType: item.status === 'unclear' ? 'unclear' : 'missing',
      relatedTerm: item.quote ?? item.title,
      included: true,
    });
  }

  return questions;
}
