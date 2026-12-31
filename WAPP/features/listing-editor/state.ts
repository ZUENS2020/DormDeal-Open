import { LISTING_CONDITIONS } from "@dormdeal/contracts";
import type { Campus } from "../demo-flows";
import type { SavedPlace } from "../../stores/saved-places";
import { isOpenDraftStatus } from "../../services/listing-map";
import type { LocalMedia } from "../../stores/listing-draft";
import { campusCode } from "./campus";

export type Condition = (typeof LISTING_CONDITIONS)[number];
export type EditorPhase = "compose" | "review" | "saved";

export type DraftPick = {
  listingId: string;
  title: string;
  price: string;
  statusLabel: string;
};

export const CONDITIONS = [...LISTING_CONDITIONS] as Condition[];

export type BlankFieldState = {
  phase: EditorPhase;
  media: LocalMedia[];
  title: string;
  description: string;
  price: string;
  condition: Condition;
  campus: Campus;
  meetupNote: string;
  savedPlaces: SavedPlace[];
  category: string;
  listingId: string;
  expectedVersion: number;
  statusText: string;
  listed: boolean;
  feedbackMessage: string;
  mediaError: string;
  priceError: string;
  titleError: string;
  publishError: string;
  aiExtracting: boolean;
  aiJobId: string;
  aiJobStatus: string;
  aiJobError: string;
  aiSuggestionReady: boolean;
  aiSuggestionLowConfidence: boolean;
  selectedDraftId: string;
};

export function isPublished(status: string): boolean {
  // Only post-publish / terminal marketplace states. Draft AI states must stay editable.
  return status !== "" && !isOpenDraftStatus(status);
}

export function editorState(campuses: Campus[]) {
  return {
    campuses,
    conditions: CONDITIONS,
  };
}

export function blankFields(
  campus: Campus = "南校区",
  listSavedPlaces: (code: "south" | "north" | null) => SavedPlace[] = () => [],
): BlankFieldState {
  return {
    phase: "compose",
    media: [],
    title: "",
    description: "",
    price: "",
    condition: "八成新",
    campus,
    meetupNote: "",
    savedPlaces: listSavedPlaces(campusCode(campus)),
    category: "其他",
    listingId: "",
    expectedVersion: 1,
    statusText: "",
    listed: false,
    feedbackMessage: "",
    mediaError: "",
    priceError: "",
    titleError: "",
    publishError: "",
    aiExtracting: false,
    aiJobId: "",
    aiJobStatus: "",
    aiJobError: "",
    aiSuggestionReady: false,
    aiSuggestionLowConfidence: false,
    selectedDraftId: "",
  };
}
