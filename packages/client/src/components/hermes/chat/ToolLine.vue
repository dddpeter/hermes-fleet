<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useMessage } from "naive-ui";
import type { Message } from "@/stores/hermes/chat";
import { copyTextToClipboard, handleCodeBlockCopyClick } from "./highlight";
import { formatToolPayload, renderToolPayload, type TranslateFn } from "@/utils/toolPayload";
import { formatDuration } from "@/utils/chat-timestamp";

const props = defineProps<{ message: Message }>();

const { t } = useI18n();
const toast = useMessage();
const toolExpanded = ref(false);

const toolArgsPayload = computed(() =>
  formatToolPayload(props.message.toolArgs, false, t as unknown as TranslateFn),
);
const toolResultPayload = computed(() =>
  formatToolPayload(props.message.toolResult, true, t as unknown as TranslateFn),
);
const hasToolDetails = computed(
  () => !!(toolArgsPayload.value.full || toolResultPayload.value.full),
);
const formattedToolArgs = computed(() => toolArgsPayload.value.display);
const formattedToolResult = computed(() => toolResultPayload.value.display);
const fullToolArgs = computed(() => toolArgsPayload.value.full);
const fullToolResult = computed(() => toolResultPayload.value.full);

const renderedToolArgs = computed(() => {
  if (!formattedToolArgs.value) return "";
  return renderToolPayload(formattedToolArgs.value, toolArgsPayload.value.language, {
    t: t as unknown as TranslateFn,
  });
});

const renderedToolResult = computed(() => {
  if (!formattedToolResult.value) return "";
  return renderToolPayload(formattedToolResult.value, toolResultPayload.value.language, {
    t: t as unknown as TranslateFn,
  });
});

async function handleDetailClick(event: MouseEvent): Promise<void> {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  const button = target.closest<HTMLElement>('[data-copy-code="true"]');
  if (!button) return;

  event.preventDefault();

  const source = button.closest<HTMLElement>("[data-copy-source]")?.dataset.copySource;
  const full = source === "tool-args"
    ? fullToolArgs.value
    : source === "tool-result"
      ? fullToolResult.value
      : "";
  if (full) {
    const ok = await copyTextToClipboard(full);
    if (ok) toast.success(t("common.copied"));
    else toast.error(t("chat.copyFailed"));
    return;
  }

  const copyResult = await handleCodeBlockCopyClick(event);
  if (copyResult) toast.success(t("common.copied"));
  else if (copyResult === false) toast.error(t("chat.copyFailed"));
}
</script>

<template>
  <div
    class="tool-line"
    :class="{ expandable: hasToolDetails }"
    @click="hasToolDetails && (toolExpanded = !toolExpanded)"
  >
    <svg
      v-if="hasToolDetails"
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      class="tool-chevron"
      :class="{ rotated: toolExpanded }"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
    <svg
      v-else
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      class="tool-icon"
    >
      <path
        d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
      />
    </svg>
    <span class="tool-name">{{ message.toolName }}</span>
    <span
      v-if="message.toolPreview && !toolExpanded"
      class="tool-preview"
      >{{ message.toolPreview }}</span
    >
    <span
      v-if="message.toolStatus === 'running'"
      class="tool-spinner"
    ></span>
    <svg
      v-else-if="message.toolStatus === 'done'"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="tool-done-icon"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
    <span
      v-if="
        (message.toolStatus === 'done' || message.toolStatus === 'error') &&
        message.toolDuration
      "
      class="tool-duration"
      >{{ formatDuration(message.toolDuration * 1000) }}</span
    >
    <span v-if="message.toolStatus === 'error'" class="tool-error-badge">{{
      t("chat.error")
    }}</span>
  </div>
  <div v-if="toolExpanded && hasToolDetails" class="tool-details" @click="handleDetailClick">
    <div v-if="formattedToolArgs" class="tool-detail-section" data-copy-source="tool-args">
      <div class="tool-detail-label">{{ t("chat.arguments") }}</div>
      <div class="tool-detail-code-block" v-html="renderedToolArgs"></div>
    </div>
    <div v-if="formattedToolResult" class="tool-detail-section" data-copy-source="tool-result">
      <div class="tool-detail-label">{{ t("chat.result") }}</div>
      <div class="tool-detail-code-block" v-html="renderedToolResult"></div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "@/styles/variables" as *;

.tool-line {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: $text-secondary;
  padding: 7px 12px;
  background-color: $msg-assistant-bg;
  border: 1px solid $border-light;
  border-radius: 10px;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;

  &.expandable {
    cursor: pointer;

    &:hover {
      border-color: rgba(var(--accent-primary-rgb), 0.3);
    }
  }

  .tool-name {
    font-family: $font-code;
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tool-preview {
    display: block;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: min(400px, 100%);
  }
}

.tool-chevron {
  flex-shrink: 0;
  transition: transform 0.15s ease;

  &.rotated {
    transform: rotate(90deg);
  }
}

.tool-spinner {
  width: 10px;
  height: 10px;
  border: 1.5px solid $text-muted;
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
  flex-shrink: 0;
}

.tool-done-icon {
  color: $success;
  flex-shrink: 0;
}

.tool-duration {
  color: $text-muted;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.tool-error-badge {
  font-size: 9px;
  color: $error;
  background: rgba(var(--error-rgb), 0.08);
  padding: 0 4px;
  border-radius: 3px;
  line-height: 14px;
  margin-left: 4px;
}

.tool-details {
  margin-top: 2px;
  border-left: 2px solid $border-light;
  padding-left: 10px;
}

.tool-detail-section {
  margin-bottom: 6px;
}

.tool-detail-label {
  font-size: 10px;
  font-weight: 600;
  color: $text-muted;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  margin-bottom: 2px;
}

.tool-detail-code-block {
  :deep(.hljs-code-block) {
    margin: 0;
  }

  :deep(.code-header) {
    background: rgba(0, 0, 0, 0.02);
  }

  :deep(code.hljs) {
    font-size: 11px;
    max-height: 300px;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  :deep(.hljs-unified-diff code.hljs) {
    max-height: none;
    overflow-y: visible;
    white-space: pre;
    word-break: normal;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
