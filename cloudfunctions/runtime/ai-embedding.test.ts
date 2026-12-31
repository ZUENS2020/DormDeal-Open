import { describe, expect, it } from "vitest";

import { CAMPUS_EMBEDDING_MODEL } from "@dormdeal/contracts";
import { DEFAULT_APP_SETTINGS } from "@dormdeal/domain";

import {
  createPlazaEmbedder,
  createTokenHubEmbedder,
  parseEmbeddingVectors,
  TOKENHUB_EMBEDDING_MODEL,
} from "./ai-embedding.js";

describe("tokenhub embedding adapter", () => {
  it("parses OpenAI-compatible payloads", () => {
    expect(
      parseEmbeddingVectors({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
      }),
    ).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  it("calls the multimodal endpoint with retrieval instructions", async () => {
    let url = "";
    let body = "";
    const embedder = createTokenHubEmbedder({
      apiKey: "sk-test",
      fetchImpl: async (input, init) => {
        url = input;
        body = typeof init?.body === "string" ? init.body : "";
        return new Response(JSON.stringify({ data: [{ index: 0, embedding: [0.1, 0.2] }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    expect(embedder.model).toBe(TOKENHUB_EMBEDDING_MODEL);
    expect(embedder.dimension).toBe(4096);
    expect(embedder.remote).toBe(true);
    const vector = await embedder.embed("数学", "query");
    expect(vector).toEqual([0.1, 0.2]);
    expect(url).toContain("/embeddings/multimodal");
    expect(body).toContain("kinfra-vl-embedding-8b");
    expect(body).toContain("查询向量");
    expect(body).toContain("数学");
    expect(body).not.toContain("sk-test");
    expect(body).not.toContain("dimensions");
  });

  it("falls back to campus hash when TokenHub is off or unkeyed", () => {
    const off = createPlazaEmbedder(
      { ...DEFAULT_APP_SETTINGS, ai: { ...DEFAULT_APP_SETTINGS.ai, embeddingEnabled: false } },
      { TOKENHUB_API_KEY: "sk-test" },
    );
    expect(off.model).toBe(CAMPUS_EMBEDDING_MODEL);
    const unkeyed = createPlazaEmbedder(DEFAULT_APP_SETTINGS, {});
    expect(unkeyed.model).toBe(CAMPUS_EMBEDDING_MODEL);
    const live = createPlazaEmbedder(DEFAULT_APP_SETTINGS, { TOKENHUB_API_KEY: "sk-test" });
    expect(live.model).toBe(TOKENHUB_EMBEDDING_MODEL);
    expect(live.dimension).toBe(4096);
  });
});
