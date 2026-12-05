import { mergeAndVerifyBrief } from '../mergeAndVerify';

const SYNTHETIC_CLIENT_REQUESTS: Array<{ id: number; template: string; text: string }> = [
  { id: 1, template: 'ecommerce', text: 'Hi! We need a modern, sleek e-commerce website built quickly for our artisanal bakery business. We want customers to view our menu, order fresh sourdough online, and have it delivered. Please make it look great and simple to use. Need it done ASAP!' },
  { id: 2, template: 'saas', text: 'Looking to build a user-friendly web portal for our personal training studio. Clients should be able to book 1-on-1 sessions, track weekly workout plans, and message their coach. Keep it clean and vibrant. Would love to launch soon!' },
  { id: 3, template: 'marketing', text: 'Client wants to redesign their corporate immigration law website. Must display practice areas, attorney bios, and include a consultation request form with calendar scheduling. They want it polished and SEO-friendly, with a fast turnaround.' },
  { id: 4, template: 'ecommerce', text: 'We sell handmade ceramic mugs and want an online store where customers can browse products, order online, and get home delivery. Make it minimalist and eye-catching.' },
  { id: 5, template: 'saas', text: 'Need a client portal for our accounting firm so clients can upload tax documents, track weekly progress, and message their advisor. Make it intuitive and secure.' },
  { id: 6, template: 'marketing', text: 'Our dental clinic needs a website redesign with team bios, a contact form, and appointment booking. Please make it look great and professional.' },
  { id: 7, template: 'ecommerce', text: 'Launching a specialty coffee subscription shop. Customers need to view our menu, order coffee online, and have it delivered. Need it done quickly!' },
  { id: 8, template: 'saas', text: 'We want a member portal for our coworking space with appointment booking for conference rooms and an admin panel. Needs to be modern and seamless.' },
  { id: 9, template: 'marketing', text: 'Architecture studio looking for a website redesign to showcase portfolio projects, team bios, and a lead capture form. Keep it sleek and high-end.' },
  { id: 10, template: 'ecommerce', text: 'Boutique florist wanting an e-commerce website for local delivery. Customers should browse catalog, order bouquets online, and schedule delivery. ASAP!' },
  { id: 11, template: 'saas', text: 'Building a web app for music teachers to schedule 1-on-1 sessions, share lesson notes, and let students message their coach. Simple to use please.' },
  { id: 12, template: 'marketing', text: 'Nonprofit needs a website redesign with a blog, testimonials, and a signup form for volunteers. Make it engaging and accessible.' },
  { id: 13, template: 'ecommerce', text: 'Organic skincare brand needs an online store with product catalog, online ordering, and shipping support. Must be luxurious and high-converting.' },
  { id: 14, template: 'saas', text: 'Real estate agency wants a client portal with an analytics dashboard and direct messaging for buyers. Looking for a fast turnaround.' },
  { id: 15, template: 'marketing', text: 'Chiropractic clinic needs a basic website with team bios, practice areas, and an intake form. Make it clean and trustworthy.' },
  { id: 16, template: 'ecommerce', text: 'Local butcher shop wants customers to view our menu, order meat boxes online, and have it delivered locally. Needs to be straightforward.' },
  { id: 17, template: 'saas', text: 'Pet grooming business needs appointment booking, a customer portal, and SMS/messaging reminders. Keep it user-friendly.' },
  { id: 18, template: 'marketing', text: 'Consulting firm wants a website redesign with case studies, blog, and consultation request form. Needs to look sharp and modern.' },
  { id: 19, template: 'ecommerce', text: 'Craft brewery looking for an e-commerce store to sell merch and let locals order online for pickup or home delivery. Urgent!' },
  { id: 20, template: 'saas', text: 'Tutoring center needs a web portal where parents can book 1-on-1 sessions and track progress. Make it intuitive and responsive.' },
  { id: 21, template: 'marketing', text: 'Interior designer wants a minimalist website redesign with a gallery, about page, and contact form. Looking for a fresh look.' },
  { id: 22, template: 'ecommerce', text: 'Vegan meal prep company needs online ordering, menu display, and local delivery. Please make it vibrant and easy to use.' },
  { id: 23, template: 'saas', text: 'HR consultancy wants a member portal with an admin panel and content management for training videos. Scalable and robust please.' },
  { id: 24, template: 'marketing', text: 'Veterinary hospital needs a website redesign with team bios, testimonials, and calendar scheduling. Need it soon!' },
  { id: 25, template: 'ecommerce', text: 'Independent bookstore wants an online store to browse catalog, order books online, and ship nationwide. Simple and fast.' },
  { id: 26, template: 'saas', text: 'Therapy practice needs a client portal with appointment booking and an intake form. Must be secure and calming.' },
  { id: 27, template: 'marketing', text: 'Wedding photographer wants a stunning website redesign with portfolio, testimonials, and a contact form. High-end look.' },
  { id: 28, template: 'ecommerce', text: 'Artisan cheese shop needs an e-commerce website where customers can view our menu and order gift boxes online. ASAP!' },
  { id: 29, template: 'saas', text: 'B2B logistics company wants a web app with an analytics dashboard and inventory management. Needs to be enterprise-grade.' },
  { id: 30, template: 'marketing', text: 'Financial advisor needs a polished website redesign with team bios, blog, and consultation request form. SEO-friendly please.' },
  { id: 31, template: 'ecommerce', text: 'Custom t-shirt printer wants an online store with order online functionality and shipping support. Make it cool and trendy.' },
  { id: 32, template: 'saas', text: 'Language school needs a student web portal to book classes and message their coach. Frictionless experience.' },
  { id: 33, template: 'marketing', text: 'Local gym wants a website redesign with a class schedule, team bios, and signup form. Energetic and modern.' },
  { id: 34, template: 'ecommerce', text: 'Specialty tea company needs an e-commerce store to browse products, order online, and have it delivered. Clean design.' },
  { id: 35, template: 'saas', text: 'Property management firm wants a client portal for tenants with a contact form and maintenance tracking. Reliable and simple.' },
  { id: 36, template: 'marketing', text: 'Boutique hotel needs a website redesign with room gallery, testimonials, and calendar scheduling. Luxury feel.' },
  { id: 37, template: 'ecommerce', text: 'Gourmet cookie bakery wants customers to view our menu, order fresh cookies online, and get home delivery. Quick turnaround!' },
  { id: 38, template: 'saas', text: 'SaaS startup needs an admin panel and analytics dashboard for their beta users. Best-in-class and lightning fast.' },
  { id: 39, template: 'marketing', text: 'Plumbing & HVAC company wants a basic website with service areas, testimonials, and a lead capture form. Straightforward.' },
  { id: 40, template: 'ecommerce', text: 'Bike shop needs an online store for accessories plus appointment booking for tune-ups. User-friendly and responsive.' },
  { id: 41, template: 'saas', text: 'Nutritionist wants a client portal to track weekly plans, book 1-on-1 sessions, and use direct messaging. Seamless!' },
  { id: 42, template: 'marketing', text: 'Creative agency needs a website redesign with a blog, about page, and contact form. Must have wow factor.' },
  { id: 43, template: 'ecommerce', text: 'Candle maker wants an e-commerce website to browse catalog and place orders online. Minimalist and aesthetic.' },
  { id: 44, template: 'saas', text: 'Event planner needs a web app with calendar scheduling and an intake form for new clients. Easy to use.' },
  { id: 45, template: 'marketing', text: 'Accounting practice wants a website redesign with team bios, practice areas, and a consultation request form. Urgent.' },
  { id: 46, template: 'ecommerce', text: 'Juice bar needs menu display, online ordering, and local delivery. Make it vibrant and snappy.' },
  { id: 47, template: 'saas', text: 'Music studio wants a member portal for booking sessions and managing inventory. Modern stack please.' },
  { id: 48, template: 'marketing', text: 'Landscaping business needs a website redesign with portfolio, testimonials, and a contact form. Eye-catching.' },
  { id: 49, template: 'ecommerce', text: 'Pet bakery wants an online store to view our menu, order treats online, and have it delivered. Simple and cute.' },
  { id: 50, template: 'saas', text: 'Executive coach needs a client portal with appointment booking, progress tracking, and direct messaging. Polished and intuitive.' },
];

describe('50-request synthetic test corpus (Slide 13)', () => {
  test('all 50 requests produce 100% verbatim-verified Confirmed quotes and valid schemas', () => {
    expect(SYNTHETIC_CLIENT_REQUESTS).toHaveLength(50);

    for (const sample of SYNTHETIC_CLIENT_REQUESTS) {
      const result = mergeAndVerifyBrief({
        rawText: sample.text,
        templateHint: sample.template,
      });

      const confirmed = result.items.filter((i) => i.status === 'confirmed');
      const unclear = result.items.filter((i) => i.status === 'unclear');
      const missing = result.items.filter((i) => i.status === 'missing');

      expect(confirmed.length).toBeGreaterThanOrEqual(1);
      expect(unclear.length).toBeGreaterThanOrEqual(1);
      expect(missing.length).toBeGreaterThanOrEqual(1);

      // 100% of Confirmed items must have an exact verbatim quote in rawText
      for (const item of confirmed) {
        expect(item.quote).toBeTruthy();
        expect(sample.text.includes(item.quote!)).toBe(true);
      }

      // Deliverables strictly match Confirmed count
      expect(result.deliverables).toHaveLength(confirmed.length);
    }
  });
});
