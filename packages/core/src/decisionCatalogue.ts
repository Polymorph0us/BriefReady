import { Priority, VagueTermFilter } from '@briefready/contracts';
import { Slot } from '@briefready/contracts';

export interface CatalogueEntry {
  ruleId: string;
  slot: Slot;
  projectTypes: Array<'auto' | 'ecommerce' | 'saas' | 'marketing'>;
  appliesIf: (rawText: string, filter: VagueTermFilter) => boolean;
  satisfiedIf: (rawText: string) => boolean;
  reason: string;
  question: string;
  priority: Priority;
}

export const DECISION_CATALOGUE: CatalogueEntry[] = [
  {
    ruleId: 'RULE-ECOM-PAYMENT',
    slot: {
      id: 'slot-payment',
      name: 'Payment gateway & checkout flow',
      category: 'Payments',
      singleValued: true,
      required: true,
      ruleId: 'RULE-ECOM-PAYMENT',
    },
    projectTypes: ['auto', 'ecommerce', 'saas'],
    appliesIf: (rawText, filter) =>
      filter === 'ecommerce' ||
      /\b(e-?commerce|store|shop|sell|order\s+online|checkout|cart|book|subscription|billing|pricing)\b/i.test(
        rawText
      ),
    satisfiedIf: (rawText) =>
      /\b(stripe|paypal|square|razorpay|shopify\s+payments|apple\s+pay|cash\s+on\s+delivery|offline\s+payment|invoice)\b/i.test(
        rawText
      ),
    reason: 'Online orders/checkout mentioned without specifying a payment gateway.',
    question: 'Which payment processor(s) should we integrate (e.g., Stripe, PayPal, Razorpay)?',
    priority: 'high',
  },
  {
    ruleId: 'RULE-ECOM-DELIVERY',
    slot: {
      id: 'slot-delivery',
      name: 'Delivery radius, pickup & shipping rules',
      category: 'Fulfillment',
      singleValued: false,
      required: true,
      ruleId: 'RULE-ECOM-DELIVERY',
    },
    projectTypes: ['auto', 'ecommerce'],
    appliesIf: (rawText, filter) =>
      filter === 'ecommerce' ||
      /\b(deliver|delivered|delivery|shipping|ship|pickup|fulfillment)\b/i.test(rawText),
    satisfiedIf: (rawText) =>
      /\b(radius|zip\s*code|miles|km|fedex|ups|usps|in-store\s+pickup|courier|delivery\s+fee)\b/i.test(
        rawText
      ),
    reason: 'Delivery was requested, but zones, fees, lead times, and pickup options are unstated.',
    question: 'What are your delivery rules (local radius/zip codes, fees, and pickup options)?',
    priority: 'high',
  },
  {
    ruleId: 'RULE-WEB-AUTH',
    slot: {
      id: 'slot-auth',
      name: 'User accounts & authentication',
      category: 'Technical',
      singleValued: false,
      required: false,
      ruleId: 'RULE-WEB-AUTH',
    },
    projectTypes: ['auto', 'ecommerce', 'saas'],
    appliesIf: (rawText, filter) =>
      filter === 'saas' ||
      /\b(account|login|portal|dashboard|admin|member|subscription|order\s+history|booking)\b/i.test(
        rawText
      ),
    satisfiedIf: (rawText) =>
      /\b(guest\s+checkout|no\s+login|oauth|google\s+login|sso|email\s+and\s+password|magic\s+link|rbac|roles)\b/i.test(
        rawText
      ),
    reason: 'Portal/account features mentioned without defining login or role requirements.',
    question: 'Do users need accounts/login (or guest checkout), and what roles are needed?',
    priority: 'medium',
  },
  {
    ruleId: 'RULE-WEB-CONTENT',
    slot: {
      id: 'slot-content',
      name: 'Content, copywriting & photography',
      category: 'Content',
      singleValued: false,
      required: true,
      ruleId: 'RULE-WEB-CONTENT',
    },
    projectTypes: ['auto', 'ecommerce', 'saas', 'marketing'],
    appliesIf: () => true,
    satisfiedIf: (rawText) =>
      /\b(we\s+will\s+provide\s+copy|photos\s+ready|assets\s+ready|copywriting\s+needed|brand\s+guidelines\s+attached)\b/i.test(
        rawText
      ),
    reason: 'Unclear whether copywriting, menu/product data, and photography are provided by client.',
    question: 'Will you provide final copy, product data, and photography, or should we include that?',
    priority: 'medium',
  },
  {
    ruleId: 'RULE-WEB-DEADLINE',
    slot: {
      id: 'slot-deadline',
      name: 'Target launch date & milestones',
      category: 'Timeline',
      singleValued: true,
      required: true,
      ruleId: 'RULE-WEB-DEADLINE',
    },
    projectTypes: ['auto', 'ecommerce', 'saas', 'marketing'],
    appliesIf: () => true,
    satisfiedIf: (rawText) =>
      /\b(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|q[1-4]|20\d{2}|\d{1,2}\/\d{1,2}|within\s+\d+\s+(?:weeks?|months?))\b/i.test(
        rawText
      ),
    reason: 'No concrete launch date or milestone schedule is defined.',
    question: 'What is your target launch date or hard deadline?',
    priority: 'medium',
  },
  {
    ruleId: 'RULE-WEB-BUDGET',
    slot: {
      id: 'slot-budget',
      name: 'Budget range & commercial model',
      category: 'Scope',
      singleValued: true,
      required: true,
      ruleId: 'RULE-WEB-BUDGET',
    },
    projectTypes: ['auto', 'ecommerce', 'saas', 'marketing'],
    appliesIf: () => true,
    satisfiedIf: (rawText) =>
      /(?:\$\s*\d|(?:\u20B9|\bRs\.?|\bINR)\s*\d|\d[\d,]*\s*(?:\bINR\b|\bRs\.?)|\b(?:usd|eur|gbp|budget\s+of|fixed\s+price|retainer)\b)/i.test(
        rawText
      ),
    reason: 'No budget range or commercial ceiling was shared.',
    question: 'What target budget range are you working within for this release?',
    priority: 'medium',
  },
  {
    ruleId: 'RULE-WEB-HOSTING',
    slot: {
      id: 'slot-hosting',
      name: 'Domain, hosting & CMS ownership',
      category: 'Technical',
      singleValued: false,
      required: false,
      ruleId: 'RULE-WEB-HOSTING',
    },
    projectTypes: ['auto', 'ecommerce', 'marketing'],
    appliesIf: (rawText, filter) =>
      filter === 'marketing' || /\b(website|site|landing\s+page|cms|blog|shopify|wordpress)\b/i.test(rawText),
    satisfiedIf: (rawText) =>
      /\b(vercel|netlify|aws|shopify|webflow|wordpress|domain\s+owned|hosting\s+ready)\b/i.test(
        rawText
      ),
    reason: 'Domain, hosting platform, and CMS preference are not specified.',
    question: 'Do you already have a domain/hosting provider or preferred CMS?',
    priority: 'low',
  },
];

export interface CatalogueMissingResult {
  ruleId: string;
  slot: Slot;
  reason: string;
  question: string;
  priority: Priority;
}

/**
 * Evaluates the Decision Catalogue for a raw request and project filter.
 * Every Missing result explicitly names its `ruleId` and `slot.id`.
 */
export function evaluateDecisionCatalogue(
  rawText: string,
  filter: VagueTermFilter = 'auto'
): CatalogueMissingResult[] {
  const results: CatalogueMissingResult[] = [];
  for (const entry of DECISION_CATALOGUE) {
    const filterMatches = filter === 'auto' || entry.projectTypes.includes(filter);
    if (!filterMatches) continue;
    if (entry.appliesIf(rawText, filter) && !entry.satisfiedIf(rawText)) {
      results.push({
        ruleId: entry.ruleId,
        slot: entry.slot,
        reason: entry.reason,
        question: entry.question,
        priority: entry.priority,
      });
    }
  }
  return results;
}
