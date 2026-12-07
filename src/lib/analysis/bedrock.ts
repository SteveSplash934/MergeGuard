import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { buildAnalysisPrompt } from "@/lib/analysis/prompt";
import {
  containsRawCodeExcerpt,
  reportPayloadV1Schema,
  validateFindingsAgainstDiff,
  type ReportPayloadV1,
} from "@/lib/analysis/schema";
import { getServerEnv } from "@/lib/env";
import { executeWithCircuitBreaker } from "@/lib/resilience/circuit-breaker";

let bedrockClient: BedrockRuntimeClient | null = null;
function getBedrockClient(): BedrockRuntimeClient {
  if (!bedrockClient) {
    bedrockClient = new BedrockRuntimeClient({ region: getServerEnv().AWS_REGION });
  }
  return bedrockClient;
}

export interface BedrockAnalysisResult {
  payload: ReportPayloadV1;
  modelId: string;
  promptVersion: string;
  inputTokens: number;
  outputTokens: number;
}

function extractJsonText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    throw new Error("MODEL_OUTPUT_NOT_JSON");
  }
  return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
}

export function validateModelResponse(
  rawText: string,
  validDiffLocations: Map<string, Array<[number, number]>>
): ReportPayloadV1 {
  const json = extractJsonText(rawText);
  const parsed = reportPayloadV1Schema.safeParse(json);
  if (!parsed.success) {
    throw new Error("BEDROCK_SCHEMA_VALIDATION_FAILED");
  }
  if (containsRawCodeExcerpt(parsed.data)) {
    throw new Error("BEDROCK_CODE_EXCERPT_PROHIBITED");
  }
  if (!validateFindingsAgainstDiff(parsed.data, validDiffLocations)) {
    throw new Error("BEDROCK_INVALID_DIFF_REFERENCE");
  }
  return parsed.data;
}

export async function runBedrockAnalysis(input: {
  repoFullName: string;
  prNumber: number;
  prTitle: string;
  prBody: string;
  baseBranch: string;
  headBranch: string;
  filteredDiff: string;
  validDiffLocations: Map<string, Array<[number, number]>>;
  converseFn?: (modelId: string, systemPrompt: string, userPrompt: string) => Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
  }>;
}): Promise<BedrockAnalysisResult> {
  const env = getServerEnv();
  const { systemPrompt, userPrompt } = buildAnalysisPrompt({
    schemaVersion: env.PROMPT_SCHEMA_VERSION,
    repoFullName: input.repoFullName,
    prNumber: input.prNumber,
    prTitle: input.prTitle,
    prBody: input.prBody,
    baseBranch: input.baseBranch,
    headBranch: input.headBranch,
    filteredDiff: input.filteredDiff,
  });

  const invokeModel =
    input.converseFn ??
    (async (modelId: string, sys: string, usr: string) => {
      const resp = await getBedrockClient().send(
        new ConverseCommand({
          modelId,
          system: [{ text: sys }],
          messages: [{ role: "user", content: [{ text: usr }] }],
          inferenceConfig: { maxTokens: 2500, temperature: 0.1 },
        }),
        { abortSignal: AbortSignal.timeout(45_000) }
      );
      const text =
        resp.output?.message?.content
          ?.map((block) => ("text" in block ? block.text ?? "" : ""))
          .join("\n") ?? "";
      return {
        text,
        inputTokens: resp.usage?.inputTokens ?? 0,
        outputTokens: resp.usage?.outputTokens ?? 0,
      };
    });

  const modelsToTry = [env.BEDROCK_MODEL_ID];
  if (env.BEDROCK_FALLBACK_MODEL_ID) {
    modelsToTry.push(env.BEDROCK_FALLBACK_MODEL_ID);
  }

  let lastErr: unknown;
  for (const modelId of modelsToTry) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const res = await executeWithCircuitBreaker("bedrock", () =>
          invokeModel(modelId, systemPrompt, userPrompt)
        );
        const payload = validateModelResponse(res.text, input.validDiffLocations);
        return {
          payload,
          modelId,
          promptVersion: env.PROMPT_SCHEMA_VERSION,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
        };
      } catch (err) {
        lastErr = err;
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("BEDROCK_ANALYSIS_FAILED");
}
