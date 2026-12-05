export interface SampleRequest {
  id: string;
  label: string;
  channel: string;
  text: string;
}

export const SAMPLE_REQUESTS: SampleRequest[] = [
  {
    id: 'bakery-ecommerce',
    label: 'Artisanal Bakery Inquiry',
    channel: 'Email',
    text: 'Hi! We need a modern, sleek e-commerce website built quickly for our artisanal bakery business. We want customers to view our menu, order fresh sourdough online, and have it delivered. Please make it look great and simple to use. Need it done ASAP!',
  },
  {
    id: 'fitness-portal',
    label: 'Fitness Coaching Portal',
    channel: 'Slack / Chat',
    text: 'Hey team, looking to build a user-friendly web portal for our personal training studio. Clients should be able to book 1-on-1 sessions, track weekly workout plans, and message their coach. Also thinking about a seamless nutrition tracker if possible. Not looking for a Modern Warfare style dark theme—keep it clean and vibrant. Would love to launch soon!',
  },
  {
    id: 'b2b-law-firm',
    label: 'Law Firm Redesign',
    channel: 'Meeting Notes',
    text: 'Client wants to redesign their corporate immigration law website. Must display practice areas, attorney bios, and include a consultation request form with calendar scheduling. They said they want it polished, trustworthy, and SEO-friendly, with a fast turnaround. Budget and existing copy status were not discussed.',
  },
];
