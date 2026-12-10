/**
 * Anthropic (Claude API) backend for self-healing. On its own subpath so that only repos that
 * use it need the optional peer dependency `@anthropic-ai/sdk`.
 *
 * @module @igs/mobile-core/healing/anthropic
 */
import Anthropic from "@anthropic-ai/sdk";

import type { HealerBackend, HealerReply, HealerRequest } from "./types";

/** Effort levels accepted by the Messages API's `output_config.effort`. */
export type AnthropicEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** Options for {@link createAnthropicHealer}. */
export interface AnthropicHealerOptions {
  /** Model id, e.g. `claude-opus-5`. Required — each repo chooses its own model. */
  model: string;
  /**
   * API key. Default: the SDK's own credential lookup (`ANTHROPIC_API_KEY`, then
   * `ANTHROPIC_AUTH_TOKEN`, then an `ant auth login` profile). Never log it.
   */
  apiKey?: string;
  /** Response token cap. Default 4096. */
  maxTokens?: number;
  /** `output_config.effort`. Default `low` (a locator is a small task). `null` omits it, for models without effort. */
  effort?: AnthropicEffort | null;
  /** Request timeout in ms. Default 30 000. */
  timeoutMs?: number;
  /** SDK retries for 408/409/429/5xx and connection errors. Default 1. */
  maxRetries?: number;
  /** A pre-built client — for tests, or a custom base URL / fetch. */
  client?: Anthropic;
}

/**
 * Creates a backend that asks Claude for one replacement locator, with the reply constrained to
 * the heal schema (structured outputs). A refusal or a truncated reply is an error — the caller
 * then fails the step with its original error.
 *
 * @example
 * ```typescript
 * import { configureSelfHealing } from '@igs/mobile-core/healing';
 * import { createAnthropicHealer } from '@igs/mobile-core/healing/anthropic';
 *
 * configureSelfHealing({ mode: 'suggest', backend: createAnthropicHealer({ model: 'claude-opus-5' }) });
 * ```
 */
export function createAnthropicHealer(options: AnthropicHealerOptions): HealerBackend {
  if (typeof options?.model !== "string" || options.model.trim() === "") {
    throw new Error("createAnthropicHealer: model is required");
  }
  const { model } = options;
  const effort = options.effort === undefined ? "low" : options.effort;
  let client = options.client;

  return {
    name: "anthropic",
    model,
    async complete(request: HealerRequest): Promise<HealerReply> {
      // Created on first use: configuring healing never needs a key, only a heal does.
      client ??= new Anthropic({
        ...(options.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
        timeout: options.timeoutMs ?? 30_000,
        maxRetries: options.maxRetries ?? 1,
      });
      const response = await client.messages.create({
        model,
        max_tokens: options.maxTokens ?? 4096,
        system: request.system,
        messages: [{ role: "user", content: request.user }],
        output_config: {
          format: { type: "json_schema", schema: request.schema },
          ...(effort ? { effort } : {}),
        },
      });
      if (response.stop_reason === "refusal") {
        throw new Error("the model declined the heal request (stop_reason: refusal)");
      }
      if (response.stop_reason === "max_tokens") {
        throw new Error("the heal reply was cut off at max_tokens");
      }
      const text = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      if (text.trim() === "") throw new Error("the heal reply had no text");
      return {
        text,
        usage: {
          input_units: response.usage.input_tokens,
          output_units: response.usage.output_tokens,
        },
      };
    },
  };
}
