export type LegalSection = {
  heading: string;
  body: string;
};

export type LegalDocument = {
  title: string;
  lastUpdated: string;
  intro: string;
  sections: readonly LegalSection[];
};

export type LegalPageKey = "privacy" | "terms";
