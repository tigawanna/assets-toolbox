//#region src/core/profile.d.ts
type CreditProfile = {
  name: string;
  title: string;
  brand: string;
  role: string;
  description: string;
  locationLabel: string;
  location: string;
  tagline: string;
  contactBlurb: string;
  /** Absolute avatar URL so embeds on other origins still resolve. */
  avatarUrl: string;
  links: {
    github: string;
    linkedin: string;
    x: string;
    website: string;
    email: string;
    emailTo: string;
    devto: string;
  };
};
declare const creditProfile: CreditProfile;
type CreditLinkKey = keyof CreditProfile["links"];
//#endregion
export { CreditProfile as n, creditProfile as r, CreditLinkKey as t };
