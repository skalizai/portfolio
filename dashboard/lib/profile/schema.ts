import { z } from "zod";

const text = z.string().trim().max(1000);
const list = z.array(z.string().trim().min(1).max(200)).max(200);

export const ProfileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  headline: text,
  location: text,
  yearsExperience: z.number().int().min(0).max(80),
  currentRole: text,
  /** Where you live. location is kept in step with it as "City, Country", for applications. */
  residence: z.object({ city: text, country: text }).default({ city: "", country: "" }),
  employer: z
    .object({ company: text, jobTitle: text, startDate: text, city: text, country: text })
    .default({ company: "", jobTitle: "", startDate: "", city: "", country: "" }),
  contact: z.object({
    email: text,
    phone: text,
    linkedinUrl: text,
    portfolioUrl: text,
  }),
  coreSkills: list,
  modules: list,
  industries: list,
  certifications: list,
  leadership: text,
  targetTitles: list,
  preferences: z.object({
    locations: list,
    workModes: list,
    employmentTypes: list,
    minSeniority: text,
    excludeKeywords: list,
    salaryFloorAED: z.number().int().min(0).nullable(),
    visaSponsorshipLocations: list.default([]),
  }),
});

export type Profile = z.infer<typeof ProfileSchema>;

export const EMPTY_PROFILE: Profile = {
  name: "",
  headline: "",
  location: "",
  yearsExperience: 0,
  currentRole: "",
  residence: { city: "", country: "" },
  employer: { company: "", jobTitle: "", startDate: "", city: "", country: "" },
  contact: { email: "", phone: "", linkedinUrl: "", portfolioUrl: "" },
  coreSkills: [],
  modules: [],
  industries: [],
  certifications: [],
  leadership: "",
  targetTitles: [],
  preferences: {
    locations: [],
    workModes: ["onsite", "hybrid", "remote"],
    employmentTypes: ["full-time", "contract"],
    minSeniority: "Senior",
    excludeKeywords: [],
    salaryFloorAED: null,
    visaSponsorshipLocations: [],
  },
};

/** "Dubai, UAE" → { city: "Dubai", country: "UAE" }. The part after the last comma is the country. */
export function splitLocation(location: string): Profile["residence"] {
  const parts = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const country = parts.length > 1 ? (parts.pop() ?? "") : "";
  return { city: parts.join(", "), country };
}

export function joinLocation({ city, country }: Profile["residence"]): string {
  return [city.trim(), country.trim()].filter(Boolean).join(", ");
}
