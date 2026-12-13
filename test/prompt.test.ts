import { describe, expect, test } from "bun:test";
import { ADVISOR_SYSTEM_PROMPT, buildAdvisorPrompt, buildAdvisorCommandPrompt } from "../src/prompt";

describe("buildAdvisorPrompt", () => {
  test("should return fixed system prompt declaring advisor role", () => {
    const { system } = buildAdvisorPrompt({ transcript: "t", question: "q" });
    expect(system).toBe(ADVISOR_SYSTEM_PROMPT);
    expect(system).toContain("advisor");
  });

  test("should include transcript section in user prompt", () => {
    const { user } = buildAdvisorPrompt({ transcript: "TLINE", question: "q" });
    expect(user).toContain("## Current Session Transcript\nTLINE");
  });

  test("should include question section in user prompt", () => {
    const { user } = buildAdvisorPrompt({ transcript: "t", question: "Do we split services?" });
    expect(user).toContain("## Question\nDo we split services?");
  });

  test("should include context section only when context is provided", () => {
    const withContext = buildAdvisorPrompt({
      transcript: "t",
      question: "q",
      context: "extra hint",
    });
    expect(withContext.user).toContain("## Additional Context\nextra hint");

    const withoutContext = buildAdvisorPrompt({ transcript: "t", question: "q" });
    expect(withoutContext.user).not.toContain("## Additional Context");
  });

  test("should join sections with double newline", () => {
    const { user } = buildAdvisorPrompt({
      transcript: "TLINE",
      question: "Q?",
      context: "C",
    });
    const sections = user.split("\n\n");
    expect(sections.length).toBe(3);
    expect(sections[0].startsWith("## Current Session Transcript")).toBe(true);
    expect(sections[1].startsWith("## Question")).toBe(true);
    expect(sections[2].startsWith("## Additional Context")).toBe(true);
  });
});
describe("buildAdvisorCommandPrompt", () => {
  const config = { advisorModel: "opencode-go/glm-5.2", maxCallsPerSession: 30, transcriptCharBudget: 5000 };

  test("should report the loaded settings and their source", () => {
    const text = buildAdvisorCommandPrompt({ config, source: "side-file `/p/.opencode/oc-advisor.json`", args: "" });
    expect(text).toContain("- advisorModel: `opencode-go/glm-5.2`");
    expect(text).toContain("- maxCallsPerSession: 30");
    expect(text).toContain("- transcriptCharBudget: 5000");
    expect(text).toContain("- Source: side-file `/p/.opencode/oc-advisor.json`");
    expect(text).toContain("Do not modify any configuration file yourself");
  });

  test("should append the text typed after /advisor", () => {
    const text = buildAdvisorCommandPrompt({ config, source: "s", args: "  is glm good for Go?  " });
    expect(text.endsWith("The user added: is glm good for Go?")).toBe(true);
  });

  test("should omit the note when nothing follows /advisor", () => {
    expect(buildAdvisorCommandPrompt({ config, source: "s", args: "   " })).not.toContain("The user added");
  });
});
