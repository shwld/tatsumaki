import { describe, expect, it } from "vitest";
import {
  type DecisionComponent,
  parseDecisionAnswer,
  parseDecisionRequest,
} from "../src/domain/entities/story-decision";

const choice = {
  type: "choice",
  id: "color",
  label: "Color",
  options: [
    { id: "blue", label: "Blue", recommended: true },
    { id: "red", label: "Red", description: "Loud" },
  ],
};
const text = { type: "text", id: "note", label: "Note" };

const request = (components: unknown, question: unknown = "Which?") =>
  parseDecisionRequest({ question, components });

describe("decision form", () => {
  it("fills in the defaults", () => {
    const form = request([choice, text])._unsafeUnwrap();
    expect(form.context).toBe("");
    expect(form.components).toEqual([
      {
        ...choice,
        multiple: false,
        required: false,
        allowOther: false,
        options: [
          {
            id: "blue",
            label: "Blue",
            description: null,
            recommended: true,
          },
          {
            id: "red",
            label: "Red",
            description: "Loud",
            recommended: false,
          },
        ],
      },
      { ...text, required: false, multiline: false, maxLength: 2000 },
    ]);
  });

  const ten = Array.from({ length: 11 }, (_, i) => ({ ...text, id: `t${i}` }));
  it.each([
    ["an unknown type", [{ ...text, type: "html" }]],
    ["no components", []],
    ["more than ten components", ten],
    ["a repeated id", [text, text]],
    ["a prototype name as id", [{ ...text, id: "__proto__" }]],
    ["no options", [{ ...choice, options: [] }]],
    [
      "more than ten options",
      [
        {
          ...choice,
          options: ten.map(({ id }) => ({ id, label: id })),
        },
      ],
    ],
    ["a repeated option", [{ ...choice, options: [text, text] }]],
    ["a blank label", [{ ...text, label: " " }]],
    ["a flag that is not a boolean", [{ ...text, required: "yes" }]],
    ["a maxLength of zero", [{ ...text, maxLength: 0 }]],
  ])("rejects %s", (_name, components) => {
    expect(request(components).isErr()).toBe(true);
  });

  it("rejects an empty question and a long context", () => {
    expect(request([text], "").isErr()).toBe(true);
    expect(
      parseDecisionRequest({
        question: "q",
        context: "a".repeat(10_001),
        components: [text],
      }).isErr(),
    ).toBe(true);
  });
});

describe("decision answer", () => {
  const form = (over: object = {}, other: object = {}): DecisionComponent[] =>
    request([
      { ...choice, ...over },
      { ...text, ...other },
    ])._unsafeUnwrap().components;
  const answer = (components: DecisionComponent[], values: unknown) =>
    parseDecisionAnswer(components, { values });

  it("keeps the values and leaves omitted parts empty", () => {
    expect(
      answer(form(), { color: { selected: ["red"] } })._unsafeUnwrap(),
    ).toEqual({
      values: { color: { selected: ["red"], other: null }, note: "" },
    });
  });

  it("accepts a free entry only when it is allowed", () => {
    const values = { color: { selected: [], other: "green" } };
    expect(answer(form(), values).isErr()).toBe(true);
    expect(answer(form({ allowOther: true }), values).isOk()).toBe(true);
  });

  it.each([
    ["an unknown option", { color: { selected: ["pink"] } }],
    ["a repeated option", { color: { selected: ["red", "red"] } }],
    ["two choices for a single one", { color: { selected: ["red", "blue"] } }],
    ["a value outside the form", { size: "L" }],
    ["a line break in a single line", { note: "a\nb" }],
    ["a text of the wrong type", { note: 1 }],
  ])("rejects %s", (_name, values) => {
    expect(answer(form(), values).isErr()).toBe(true);
  });

  it("enforces required parts and lengths", () => {
    expect(answer(form({ required: true }), {}).isErr()).toBe(true);
    expect(answer(form({}, { required: true }), {}).isErr()).toBe(true);
    expect(answer(form({}, { maxLength: 2 }), { note: "abc" }).isErr()).toBe(
      true,
    );
  });
});
