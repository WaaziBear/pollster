import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Mocks ------------------------------------------------------------------
const guardsMock = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  canAccessPoll: vi.fn(),
}));

// The action now persists via a SINGLE nested `prisma.response.upsert` (no
// interactive $transaction / per-answer create loop — that blew the 5s
// interactive-transaction budget on a remote DB and failed with P2028).
const prismaMock = vi.hoisted(() => ({
  poll: { findUnique: vi.fn() },
  response: { upsert: vi.fn() },
}));

vi.mock("@/lib/auth-guards", () => guardsMock);
vi.mock("@/lib/db", () => ({ prisma: prismaMock }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { submitResponseAction } from "@/actions/response.actions";

const user = { id: "user-invitee", email: "invitee@example.com" };

// --- Helpers ----------------------------------------------------------------

type AnswerCreate = {
  questionId: string;
  textValue: string | null;
  numberValue: number | null;
  comment: string | null;
  selectedOptions?: { create: { optionId: string; rank: number | null }[] };
};

/** The nested answers payload passed to the single response.upsert call. */
function answersCreated(): AnswerCreate[] {
  const arg = prismaMock.response.upsert.mock.calls[0][0] as {
    create: { answers: { create: AnswerCreate[] } };
  };
  return arg.create.answers.create;
}

/** The persisted payload for a single question's answer. */
function createDataFor(questionId: string): AnswerCreate | undefined {
  return answersCreated().find((a) => a.questionId === questionId);
}

// A poll containing one question of every supported type.
function buildPoll(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "poll1",
    isPublished: true,
    creatorId: "user-owner",
    questions: [
      {
        id: "q-single",
        type: "SINGLE_CHOICE",
        required: false,
        config: null,
        options: [{ id: "o1" }, { id: "o2" }],
      },
      {
        id: "q-multi",
        type: "MULTI_CHOICE",
        required: false,
        config: { maxSelections: 2 },
        options: [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
      },
      {
        id: "q-text",
        type: "FREE_TEXT",
        required: false,
        config: { maxLength: 10 },
        options: [],
      },
      {
        id: "q-rating",
        type: "RATING",
        required: false,
        config: { min: 1, max: 5 },
        options: [],
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  guardsMock.getSessionUser.mockResolvedValue(user);
  guardsMock.canAccessPoll.mockResolvedValue({ allowed: true, isOwner: false });
  prismaMock.poll.findUnique.mockResolvedValue(buildPoll());
  prismaMock.response.upsert.mockResolvedValue({ id: "resp1" });
});

describe("submitResponseAction - authentication & authorization", () => {
  it("fails when the user is not signed in", async () => {
    guardsMock.getSessionUser.mockResolvedValue(null);
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", textValue: "hi" }],
    });
    expect(res.ok).toBe(false);
  });

  it("BLOCKS a non-invited user from answering", async () => {
    guardsMock.canAccessPoll.mockResolvedValue({ allowed: false, isOwner: false });
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", textValue: "hi" }],
    });
    expect(res).toMatchObject({ ok: false, error: "Not authorized to answer this poll." });
    // Must not attempt to persist anything.
    expect(prismaMock.response.upsert).not.toHaveBeenCalled();
  });

  it("prevents answering an unpublished poll when not the owner", async () => {
    prismaMock.poll.findUnique.mockResolvedValue(
      buildPoll({ isPublished: false })
    );
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", textValue: "hi" }],
    });
    expect(res.ok).toBe(false);
  });
});

describe("submitResponseAction - server-side answer validation", () => {
  it("persists a valid submission across all question types", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [
        { questionId: "q-single", selectedOptionIds: ["o1"] },
        { questionId: "q-multi", selectedOptionIds: ["m1", "m2"] },
        { questionId: "q-text", textValue: "hello" },
        { questionId: "q-rating", numberValue: 4 },
      ],
    });
    expect(res.ok).toBe(true);
    // One nested answer-create per answered question, in a single upsert write.
    expect(prismaMock.response.upsert).toHaveBeenCalledTimes(1);
    expect(answersCreated()).toHaveLength(4);
  });

  it("rejects a single-choice answer with more than one selection", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-single", selectedOptionIds: ["o1", "o2"] }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-single"]).toBeTruthy();
    expect(prismaMock.response.upsert).not.toHaveBeenCalled();
  });

  it("rejects an option id that does not belong to the question", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-single", selectedOptionIds: ["not-a-real-option"] }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-single"]).toBeTruthy();
  });

  it("rejects a multi-choice answer exceeding maxSelections", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-multi", selectedOptionIds: ["m1", "m2", "m3"] }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-multi"]).toBeTruthy();
  });

  it("rejects free-text longer than the configured maxLength", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", textValue: "way too long for the limit" }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-text"]).toBeTruthy();
  });

  it("rejects a rating outside the configured range", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-rating", numberValue: 99 }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-rating"]).toBeTruthy();
  });

  it("enforces required questions when left empty", async () => {
    prismaMock.poll.findUnique.mockResolvedValue({
      id: "poll1",
      isPublished: true,
      creatorId: "user-owner",
      questions: [
        { id: "q-req", type: "FREE_TEXT", required: true, config: null, options: [] },
      ],
    });
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-req", textValue: "" }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-req"]).toBeTruthy();
  });
});

describe("submitResponseAction - comments", () => {
  it("persists a trimmed comment alongside a valued answer", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", textValue: "hello", comment: "  good q  " }],
    });
    expect(res.ok).toBe(true);
    const data = createDataFor("q-text");
    expect(data?.comment).toBe("good q");
    expect(data?.textValue).toBe("hello");
  });

  it("persists a comment-only row for an otherwise-empty optional question", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", comment: "just a note" }],
    });
    expect(res.ok).toBe(true);
    const data = createDataFor("q-text");
    expect(data?.comment).toBe("just a note");
    expect(data?.textValue).toBeNull();
    expect(data?.numberValue).toBeNull();
    // No options for a comment-only row.
    expect(data?.selectedOptions).toBeUndefined();
  });

  it("stores NULL comment when none is provided", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-rating", numberValue: 3 }],
    });
    expect(res.ok).toBe(true);
    const data = createDataFor("q-rating");
    expect(data?.comment).toBeNull();
  });

  it("does NOT persist a row for an empty optional question with a blank comment", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-text", comment: "   " }],
    });
    expect(res.ok).toBe(true);
    // Nothing to persist -> the upsert carries zero answer-create rows.
    expect(answersCreated()).toHaveLength(0);
  });

  it("a comment ALONE does not satisfy a required question", async () => {
    prismaMock.poll.findUnique.mockResolvedValue({
      id: "poll1",
      isPublished: true,
      creatorId: "user-owner",
      questions: [
        { id: "q-req", type: "FREE_TEXT", required: true, config: null, options: [] },
      ],
    });
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-req", comment: "I have thoughts" }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.["q-req"]).toBeTruthy();
    expect(prismaMock.response.upsert).not.toHaveBeenCalled();
  });
});


describe("submitResponseAction - MULTI_CHOICE ranking", () => {
  it("persists NULL rank for a non-ranked multi-choice question", async () => {
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-multi", selectedOptionIds: ["m2", "m1"] }],
    });
    expect(res.ok).toBe(true);
    const data = createDataFor("q-multi");
    expect(data?.selectedOptions?.create).toEqual([
      { optionId: "m2", rank: null },
      { optionId: "m1", rank: null },
    ]);
  });

  it("persists 1..N rank in submitted order when config.ranked is true", async () => {
    prismaMock.poll.findUnique.mockResolvedValue({
      id: "poll1",
      isPublished: true,
      creatorId: "user-owner",
      questions: [
        {
          id: "q-ranked",
          type: "MULTI_CHOICE",
          required: false,
          config: { ranked: true },
          options: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
        },
      ],
    });
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-ranked", selectedOptionIds: ["r3", "r1", "r2"] }],
    });
    expect(res.ok).toBe(true);
    const data = createDataFor("q-ranked");
    expect(data?.selectedOptions?.create).toEqual([
      { optionId: "r3", rank: 1 },
      { optionId: "r1", rank: 2 },
      { optionId: "r2", rank: 3 },
    ]);
  });

  it("dedupes selected ids preserving order before ranking", async () => {
    prismaMock.poll.findUnique.mockResolvedValue({
      id: "poll1",
      isPublished: true,
      creatorId: "user-owner",
      questions: [
        {
          id: "q-ranked",
          type: "MULTI_CHOICE",
          required: false,
          config: { ranked: true },
          options: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
        },
      ],
    });
    const res = await submitResponseAction({
      pollId: "poll1",
      answers: [{ questionId: "q-ranked", selectedOptionIds: ["r2", "r1", "r2"] }],
    });
    expect(res.ok).toBe(true);
    const data = createDataFor("q-ranked");
    expect(data?.selectedOptions?.create).toEqual([
      { optionId: "r2", rank: 1 },
      { optionId: "r1", rank: 2 },
    ]);
  });
});
