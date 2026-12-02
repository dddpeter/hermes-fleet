import { describe, expect, it } from "vitest";
import { attachToolRowsToAssistant } from "@/utils/chatMessageGrouping";
import type { Message } from "@/stores/hermes/chat";

function toolMsg(id: string, overrides: Partial<Message> = {}): Message {
  return {
    id,
    role: "tool",
    content: "",
    timestamp: 1,
    toolName: "terminal",
    toolStatus: "done",
    ...overrides,
  };
}

function assistantMsg(id: string, content: string, overrides: Partial<Message> = {}): Message {
  return {
    id,
    role: "assistant",
    content,
    timestamp: 2,
    ...overrides,
  };
}

describe("attachToolRowsToAssistant", () => {
  it("attaches tool rows to the next assistant message", () => {
    const tools = [toolMsg("t1"), toolMsg("t2")];
    const result = attachToolRowsToAssistant([
      assistantMsg("a0", "earlier"),
      ...tools,
      assistantMsg("a1", "answer"),
    ]);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("a0");
    expect(result[0].attachedTools).toBeUndefined();
    expect(result[1].id).toBe("a1");
    expect(result[1].attachedTools).toEqual(tools);
  });

  it("skips empty assistant shells without losing the tools", () => {
    const tools = [toolMsg("t1")];
    const shell = assistantMsg("shell", "", { finishReason: "tool_calls" });
    const result = attachToolRowsToAssistant([shell, ...tools, assistantMsg("a1", "answer")]);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("a1");
    expect(result[0].attachedTools).toEqual(tools);
  });

  it("does not treat a streaming assistant as a shell", () => {
    const tools = [toolMsg("t1")];
    const streaming = assistantMsg("a1", "", { isStreaming: true });
    const result = attachToolRowsToAssistant([...tools, streaming]);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("a1");
    expect(result[0].attachedTools).toEqual(tools);
  });

  it("keeps dangling tools at top level when no assistant follows", () => {
    const tools = [toolMsg("t1", { toolStatus: "running" })];
    const result = attachToolRowsToAssistant([assistantMsg("a0", "earlier"), ...tools]);

    expect(result).toHaveLength(2);
    expect(result[1]).toBe(tools[0]);
  });

  it("breaks attachment at user/system/command messages", () => {
    const tools = [toolMsg("t1")];
    const user: Message = { id: "u1", role: "user", content: "hi", timestamp: 3 };
    const result = attachToolRowsToAssistant([...tools, user, assistantMsg("a1", "answer")]);

    expect(result).toHaveLength(3);
    expect(result[0]).toBe(tools[0]);
    expect(result[1].id).toBe("u1");
    expect(result[2].attachedTools).toBeUndefined();
  });

  it("keeps tool-change cards at top level", () => {
    const changeCard = toolMsg("tc1", { toolChange: { files: [] } as never });
    const result = attachToolRowsToAssistant([changeCard, assistantMsg("a1", "answer")]);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe(changeCard);
    expect(result[1].attachedTools).toBeUndefined();
  });

  it("does not mutate the input messages", () => {
    const tools = [toolMsg("t1")];
    const original = assistantMsg("a1", "answer");
    attachToolRowsToAssistant([...tools, original]);

    expect((original as Message).attachedTools).toBeUndefined();
  });
});
