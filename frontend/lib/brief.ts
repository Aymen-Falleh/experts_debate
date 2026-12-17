/** What a good brief tells the experts. Each check is a hint only: it never blocks a debate. */
export interface BriefCheck {
  key: "customer" | "place" | "price" | "problem";
  label: string;
  met: boolean;
  /** What to add when it is missing. */
  ask: string;
}

const AUDIENCE =
  /\b(students?|pupils?|parents?|famil(y|ies)|kids|children|teens?|seniors?|retirees|women|men|owners?|restaurants?|cafes?|shops?|stores?|retailers?|businesses|compan(y|ies)|startups?|smes?|b2b|b2c|teams?|freelancers?|developers?|designers?|teachers?|doctors?|clinics?|hospitals?|patients?|farmers?|drivers?|tourists?|travell?ers?|expats?|immigrants?|workers?|employees?|professionals?|landlords?|tenants?|homeowners?|gamers?|athletes?|runners?|cyclists?|pet owners?|dog owners?|people|users|customers|clients|consumers|buyers|sellers|creators?|artists?|musicians?|schools?|universit(y|ies)|governments?|municipalit(y|ies)|nonprofits?|ngos?)\b/i;
const PLACE_WORD = /\b(online|worldwide|global(ly)?|nationwide|local(ly)?|remote(ly)?|campus|cit(y|ies)|countr(y|ies)|region|town|village|downtown|suburbs?|abroad)\b/i;
const PLACE_NAME = /\b(in|across|around|near|from|throughout|at)\s+(the\s+)?[A-Z][\p{L}-]+/u;
const PRICE =
  /([$€£¥₹]\s?\d|\d\s?([$€£¥₹]|%|k\b)|\b(usd|eur|euros?|dollars?|pounds?|gbp|dinars?|tnd|dt|dirhams?|mad|dzd|price[ds]?|pricing|fee|fees|commission|subscription|per (month|year|week|day|hour|user|seat|order)|\/(month|mo|year|yr)|monthly|yearly|freemium|free tier|premium|pay|paid|charge[ds]?|cost[s]?)\b)/i;
const PROBLEM =
  /\b(problem|pain|struggl\w*|hard|difficult|expensive|costly|waste[ds]?|wasting|slow|lack\w*|can'?t|cannot|without|instead of|save[sd]?|saving|avoid\w*|tired of|frustrat\w*|need[s]?|hassle|missing|leftover|unused|stuck|confus\w*|lonely|unsafe|risk\w*|late|delays?|queues?|paperwork|manual(ly)?)\b/i;

export function checkBrief(text: string): BriefCheck[] {
  return [
    { key: "customer", label: "Customer", met: AUDIENCE.test(text), ask: "Who is it for?" },
    { key: "place", label: "Place", met: PLACE_NAME.test(text) || PLACE_WORD.test(text), ask: "Where does it start?" },
    { key: "price", label: "Price", met: PRICE.test(text), ask: "Who pays, and how much?" },
    { key: "problem", label: "Problem", met: PROBLEM.test(text), ask: "What problem does it solve?" },
  ];
}

/** "Ready", or the first thing worth adding. */
export function nextAsk(checks: BriefCheck[]): string | null {
  return checks.find((c) => !c.met)?.ask ?? null;
}

export const LINK = /^https?:\/\/[^\s/$.?#][^\s]*$/i;

/** Splits pasted text into candidate links. */
export const splitLinks = (text: string) => text.split(/[\s,]+/).map((l) => l.trim()).filter(Boolean);
