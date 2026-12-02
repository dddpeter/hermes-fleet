import type { Message } from "@/stores/hermes/chat";

/**
 * 空壳 assistant：历史恢复时 DB 里 tool_calls 轮次的空正文消息。
 * 它们不渲染内容，也不是工具行的吸附目标——工具行应穿透它吸附到
 * 下一个有实际内容的 assistant。流式中的 assistant 内容未到但马上会来，不算壳。
 */
function isEmptyAssistantShell(m: Message): boolean {
  return (
    m.role === "assistant" &&
    !m.isStreaming &&
    !m.content?.trim() &&
    !m.reasoning?.trim() &&
    !(m.attachments?.length)
  );
}

/**
 * 把普通工具行消息吸附到紧随其后的 assistant 消息（message.attachedTools），
 * 由 MessageItem 渲染在该 assistant 气泡内部（思考块之下、正文之上）。
 *
 * 规则：
 * - 只吸附普通工具行（有 toolName 且非文件变更卡片 toolChange）。
 * - 空壳 assistant 被跳过，不阻断吸附、不渲染。
 * - 中途遇到 user / system / command 等消息则打断吸附，工具行回落到顶层独立显示。
 * - run 结束后仍无后续 assistant（如工具还在跑）的工具行保持顶层独立显示。
 */
export function attachToolRowsToAssistant(messages: Message[]): Message[] {
  const result: Message[] = [];
  let pendingTools: Message[] = [];

  for (const message of messages) {
    if (message.role === "tool" && message.toolName && !message.toolChange) {
      pendingTools.push(message);
      continue;
    }

    if (isEmptyAssistantShell(message)) {
      continue;
    }

    if (message.role === "assistant" && pendingTools.length > 0) {
      result.push({ ...message, attachedTools: pendingTools });
      pendingTools = [];
      continue;
    }

    if (pendingTools.length > 0) {
      result.push(...pendingTools);
      pendingTools = [];
    }

    result.push(message);
  }

  if (pendingTools.length > 0) {
    result.push(...pendingTools);
  }
  return result;
}
