import { describe, expect, it } from "vitest";

import { cosineSimilarity, embedCampusText } from "@dormdeal/contracts";

import { backfillPlazaEmbeddings } from "./embedding-backfill.js";
import { createCachedEmbedder, MemoryEmbeddingKv } from "./embedding-cache.js";
import {
  listingDocumentText,
  MemoryEmbeddingStore,
  upsertTextEmbeddings,
  type Embedder,
} from "./embeddings.js";
import { PILOT_SCHOOL_ID } from "./catalog.js";
import {
  MemoryListingStore,
  MemoryStorageAdapter,
  completeUpload,
  createListingDraft,
  createUploadSession,
  publishListing,
} from "./listing.js";
import { applyListingModeration, createHeuristicModerationAdapter } from "./moderation.js";
import { searchListings, searchWanted } from "./search.js";
import { MemoryWantedStore, createWanted } from "./wanted.js";

async function publishActive(
  store: MemoryListingStore,
  storage: MemoryStorageAdapter,
  input: { title: string; description: string; categoryId: string; price: string },
) {
  const created = await createListingDraft(store, {
    sellerId: "usr_1",
    now: Date.now(),
    title: input.title,
    description: input.description,
    categoryId: input.categoryId,
    price: input.price,
    condition: "八成新",
  });
  if (!created.ok) throw new Error("draft_failed");
  const session = await createUploadSession(store, {
    sellerId: "usr_1",
    listingId: created.data.listingId,
    mime: "image/jpeg",
    byteSize: 12,
    now: Date.now(),
  });
  if (!session.ok) throw new Error("session_failed");
  await storage.put(session.data.cloudPath);
  await completeUpload(store, storage, {
    sellerId: "usr_1",
    sessionId: session.data.sessionId,
    now: Date.now(),
  });
  const published = await publishListing(store, {
    sellerId: "usr_1",
    listingId: created.data.listingId,
    expectedVersion: created.data.version,
    now: Date.now(),
    requestId: "req_pub",
  });
  if (!published.ok) throw new Error("publish_failed");
  await applyListingModeration(store, storage, createHeuristicModerationAdapter(), {
    listingId: created.data.listingId,
    now: Date.now(),
    requestId: "req_mod",
  });
  return created.data.listingId;
}

async function indexListings(
  store: MemoryListingStore,
  embeddings: MemoryEmbeddingStore,
  embedder: Embedder,
) {
  const snapshots = await store.listActiveForSearch({
    schoolId: PILOT_SCHOOL_ID,
    limit: 200,
  });
  await upsertTextEmbeddings(
    embeddings,
    embedder,
    snapshots.map((snapshot) => ({
      entityType: "listing",
      entityId: snapshot.listingId,
      text: listingDocumentText(snapshot),
    })),
  );
}

describe("campus vector search", () => {
  it("packs price, condition, campus and meetup into the listing search document", () => {
    const text = listingDocumentText({
      listingId: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      sellerId: "usr_1",
      schoolId: PILOT_SCHOOL_ID,
      campusId: "cmp_xidian_south",
      meetupSpotId: null,
      meetupNote: "海棠3号楼下",
      categoryId: "cat_digital",
      title: "小米充电宝",
      description: "宿舍快充头能用",
      price: "55.00",
      condition: "八成新",
      status: "active",
      version: 1,
      publishedAt: 1,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
      feedback: "none",
      feedbackMessage: null,
      media: [],
    });
    expect(text).toContain("小米充电宝");
    expect(text).toContain("宿舍快充头能用");
    expect(text).toContain("数码");
    expect(text).toContain("八成新");
    expect(text).toContain("¥55");
    expect(text).toContain("南校区");
    expect(text).toContain("海棠3号楼下");
  });

  it("ranks a charging query above textbooks without substring matching", () => {
    const query = embedCampusText("想找个宿舍能用的移动电源");
    const power = embedCampusText("小米充电宝 10000mAh\n接口正常，仅有轻微使用痕迹。\n数码");
    const book = embedCampusText(
      "《信号与线性系统分析》管致中\n少量笔记，海棠楼下可面交。\n教材书籍",
    );
    expect(cosineSimilarity(query, power)).toBeGreaterThan(cosineSimilarity(query, book));
    expect(power.join()).not.toContain("想找个宿舍能用的移动电源");
  });

  it("returns listings by cosine rank instead of keyword includes", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const embeddings = new MemoryEmbeddingStore();
    const charger = await publishActive(store, storage, {
      title: "小米充电宝 10000mAh",
      description: "接口正常，宿舍快充头能用",
      categoryId: "cat_digital",
      price: "55",
    });
    const book = await publishActive(store, storage, {
      title: "同济高数第七版",
      description: "封面有名字，课后题已勾",
      categoryId: "cat_books",
      price: "20",
    });
    const result = await searchListings(store, {
      query: "想找个能随身带着充电的",
      embeddings,
    });
    expect(result.ranking).toBe("semantic");
    expect(result.items[0]?.id).toBe(charger);
    expect(result.items.map((item) => item.id)).not.toContain(book);
  });

  it("ranks wanted posts semantically and keeps an empty query on recency", async () => {
    const store = new MemoryWantedStore();
    await createWanted(store, {
      buyerId: "usr_1",
      now: 10,
      title: "求模电课本",
      description: "孙肖子版，最好有划线",
      categoryId: "cat_books",
      campusCode: "south",
    });
    await createWanted(store, {
      buyerId: "usr_1",
      now: 20,
      title: "求米家电热水壶",
      description: "寝室刚搬，加热底座要能用",
      categoryId: "cat_daily",
      campusCode: "south",
    });
    const semantic = await searchWanted(store, { query: "下周模电考试想收教材" });
    expect(semantic.ranking).toBe("semantic");
    expect(semantic.items[0]?.title).toContain("模电");
    const recency = await searchWanted(store, { query: "" });
    expect(recency.ranking).toBe("recency");
    expect(recency.items[0]?.title).toContain("热水壶");
  });

  it("lets a remote embedder rank 数学 with 高数 and 线代 instead of drinks", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const embeddings = new MemoryEmbeddingStore();
    const math = await publishActive(store, storage, {
      title: "同济高数第七版",
      description: "课后题已勾",
      categoryId: "cat_books",
      price: "20",
    });
    const algebra = await publishActive(store, storage, {
      title: "线代辅导讲义",
      description: "线性代数习题",
      categoryId: "cat_books",
      price: "12",
    });
    const drink = await publishActive(store, storage, {
      title: "雪碧",
      description: "未开封",
      categoryId: "cat_daily",
      price: "3",
    });
    const embedder = synonymEmbedder();
    await indexListings(store, embeddings, embedder);
    const result = await searchListings(store, {
      query: "数学",
      embeddings,
      embedder,
    });
    expect(result.ranking).toBe("semantic");
    expect(result.model).toBe("toy-math");
    expect(result.items.map((item) => item.id)).toEqual(expect.arrayContaining([math, algebra]));
    expect(result.items).toHaveLength(2);
    expect(result.items.map((item) => item.id)).not.toContain(drink);
  });

  it("does not keep returning 数学 after a later 雪碧 query when only newest items were backfilled", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const embeddings = new MemoryEmbeddingStore();
    const drink = await publishActive(store, storage, {
      title: "雪碧整箱",
      description: "未开封饮料",
      categoryId: "cat_daily",
      price: "48",
    });
    for (let i = 0; i < 8; i += 1) {
      await publishActive(store, storage, {
        title: `同济高数第七版 ${i + 1}`,
        description: "高等数学教材",
        categoryId: "cat_books",
        price: "18",
      });
    }
    const embedder = synonymEmbedder();
    await indexListings(store, embeddings, embedder);
    const math = await searchListings(store, {
      query: "数学",
      embeddings,
      embedder,
    });
    expect(math.items.map((item) => item.title).join()).toContain("高数");
    expect(math.items.map((item) => item.id)).not.toContain(drink);

    const soda = await searchListings(store, {
      query: "雪碧",
      embeddings,
      embedder,
    });
    expect(soda.items.map((item) => item.id)).toEqual([drink]);
    expect(soda.items[0]?.title).toContain("雪碧");
  });

  it("does not embed documents on the search path for a remote model", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const embeddings = new MemoryEmbeddingStore();
    await publishActive(store, storage, {
      title: "雪碧",
      description: "未开封",
      categoryId: "cat_daily",
      price: "3",
    });
    const inner = synonymEmbedder();
    let documentEmbeds = 0;
    const embedder: Embedder = {
      ...inner,
      async embed(text, role = "document") {
        if (role === "document") documentEmbeds += 1;
        return inner.embed(text, role);
      },
    };
    await indexListings(store, embeddings, inner);
    documentEmbeds = 0;
    await searchListings(store, { query: "雪碧", embeddings, embedder });
    expect(documentEmbeds).toBe(0);
  });

  it("reuses a cached query vector instead of calling the inner embedder", async () => {
    let calls = 0;
    const inner: Embedder = {
      model: "toy-math",
      dimension: 2,
      remote: true,
      semanticFloor: 0.2,
      async embed() {
        calls += 1;
        return [1, 0];
      },
    };
    const cached = createCachedEmbedder(inner, new MemoryEmbeddingKv());
    await cached.embed("数学", "query");
    await cached.embed("数学", "query");
    expect(calls).toBe(1);
  });

  it("backfills missing plaza embeddings in batches", async () => {
    const listings = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    await publishActive(listings, storage, {
      title: "同济高数",
      description: "教材",
      categoryId: "cat_books",
      price: "20",
    });
    await createWanted(wanted, {
      buyerId: "usr_1",
      now: 10,
      title: "求雪碧",
      description: "未开封",
      categoryId: "cat_daily",
      campusCode: "south",
    });
    const result = await backfillPlazaEmbeddings({
      listings,
      wanted,
      embeddings,
      embedder: synonymEmbedder(),
    });
    expect(result.listings).toBe(1);
    expect(result.wanted).toBe(1);
    expect(result.listingInterest).toBe(1);
    expect(result.wantedInterest).toBe(1);
    expect(embeddings.rows.size).toBe(4);
  });

  it("falls back to recency when a remote embedder fails", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    await publishActive(store, storage, {
      title: "雪碧",
      description: "未开封",
      categoryId: "cat_daily",
      price: "3",
    });
    const result = await searchListings(store, {
      query: "数学",
      embedder: {
        model: "broken-remote",
        dimension: 4,
        remote: true,
        semanticFloor: 0.2,
        async embed() {
          throw new Error("dashscope_embed_http_401");
        },
      },
    });
    expect(result.ranking).toBe("recency");
    expect(result.degradedReason).toBe("embedding_unavailable");
    expect(result.items[0]?.title).toBe("雪碧");
  });
});

function synonymEmbedder(): Embedder {
  const axes = [
    ["数学", "高数", "高等数学", "线代", "线性代数", "概率", "概率论"],
    ["雪碧", "可乐", "饮料"],
  ];
  function vec(text: string): number[] {
    return axes.map((terms) => (terms.some((term) => text.includes(term)) ? 1 : 0));
  }
  return {
    model: "toy-math",
    dimension: axes.length,
    remote: true,
    semanticFloor: 0.2,
    async embed(text: string) {
      return vec(text);
    },
  };
}
