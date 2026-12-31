import { api } from "./runtime";
import { ApiError } from "./api/errors";
import { SchoolCatalogViewSchema, type SchoolCatalogView } from "@dormdeal/contracts";
import { createSchoolCatalogStore } from "../stores/school-catalog";

let store: ReturnType<typeof createSchoolCatalogStore> | null = null;
let memory: SchoolCatalogView | null = null;
let inflight: Promise<SchoolCatalogView> | null = null;

function catalogStore() {
  if (!store) store = createSchoolCatalogStore(wx);
  return store;
}

export function getSchoolCatalog(): SchoolCatalogView {
  if (!memory) memory = catalogStore().read();
  return memory;
}

async function pullRemote(): Promise<SchoolCatalogView> {
  try {
    const catalog = await api.request("catalog.get", {}, {
      decode: (value) => SchoolCatalogViewSchema.parse(value),
    });
    memory = catalog;
    catalogStore().write(catalog);
    return catalog;
  } catch (error) {
    if (error instanceof ApiError && error.code === "INVALID_RESPONSE") throw error;
    return getSchoolCatalog();
  }
}

/** Return the local catalog immediately; cloud fetch is background and de-duplicated. */
export async function loadSchoolCatalog(): Promise<SchoolCatalogView> {
  const current = getSchoolCatalog();
  if (!inflight) {
    inflight = pullRemote().finally(() => {
      inflight = null;
    });
  }
  return current;
}

export async function refreshSchoolCatalog(): Promise<SchoolCatalogView> {
  if (!inflight) {
    inflight = pullRemote().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
