// The poster templates the app draws, as the assistant needs to know them: which
// exist and what each line of text is for (the sample shows the role and length).
// The drawing itself lives in apps/mobile/src/screens/editor/posterTemplates.ts;
// poster-draft.spec.ts fails if the two drift apart.
export interface PosterTemplateInfo {
  id: string;
  category: 'social' | 'business' | 'sale' | 'event' | 'quote' | 'birthday';
  slots: string[];
}

export const POSTER_CATALOG: PosterTemplateInfo[] = [
  { id: 'social-new-drop', category: 'social', slots: ["NEW","FRESH DROP","Available now — link in bio"] },
  { id: 'social-milestone', category: 'social', slots: ["THANK YOU","10,000","Followers strong","You made this happen 💜"] },
  { id: 'social-quote-card', category: 'social', slots: ["“Small steps every day\nadd up to big change.”","— Daily Reminder"] },
  { id: 'social-today', category: 'social', slots: ["TODAY","Chasing golden hour"] },
  { id: 'biz-hiring', category: 'business', slots: ["APPLY TODAY","WE'RE\nHIRING","Marketing Coordinator","Send your CV — link in bio"] },
  { id: 'biz-grand-opening', category: 'business', slots: ["GRAND OPENING","Join us this Saturday","123 Main Street · 10AM"] },
  { id: 'biz-testimonial', category: 'business', slots: ["“","Working with this team changed\nhow we run our whole business.","— Amara N., Founder"] },
  { id: 'biz-launch', category: 'business', slots: ["INTRODUCING","Nova\nWorkspace","The tool your team\nactually wants to use"] },
  { id: 'sale-flash', category: 'sale', slots: ["FLASH SALE","50% OFF EVERYTHING","24 HOURS ONLY"] },
  { id: 'sale-clearance', category: 'sale', slots: ["CLEARANCE","Up to 70% off select styles","While stocks last"] },
  { id: 'sale-black-friday', category: 'sale', slots: ["BLACK FRIDAY","The biggest sale of the year","Starts Friday, 12AM"] },
  { id: 'sale-bogo', category: 'sale', slots: ["BOGO","Buy One, Get One Free","In-store & online today"] },
  { id: 'event-invited', category: 'event', slots: ["YOU'RE INVITED","Event Name","Date · Time · Venue"] },
  { id: 'event-save-date', category: 'event', slots: ["SAVE THE DATE","June 14","More details to follow"] },
  { id: 'event-live-concert', category: 'event', slots: ["LIVE TONIGHT","THE\nAFTERGLOW","Doors 8PM · The Warehouse"] },
  { id: 'event-workshop', category: 'event', slots: ["FREE WORKSHOP","Grow Your\nSmall Business","Saturday · 10AM · Free entry"] },
  { id: 'quote-elegant', category: 'quote', slots: ["“The best time to start\nwas yesterday. The next\nbest time is now.”","— Unknown"] },
  { id: 'quote-bold', category: 'quote', slots: ["DREAM BIG.\nWORK HARD.\nSTAY HUMBLE."] },
  { id: 'quote-minimal', category: 'quote', slots: ["less noise,\nmore signal"] },
  { id: 'birthday-classic', category: 'birthday', slots: ["HAPPY BIRTHDAY","Name"] },
  { id: 'birthday-playful', category: 'birthday', slots: ["IT'S PARTY TIME!","Turning\nAwesome"] },
  { id: 'birthday-elegant', category: 'birthday', slots: ["Celebrating","30 Years","of you"] },
];
