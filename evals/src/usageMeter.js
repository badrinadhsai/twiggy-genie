/**
 * Wraps an AI SDK LanguageModelV3 so actual token usage emitted by the
 * provider is recorded per generation without modifying backend/src/.
 */
export function createUsageMeter(model) {
  const calls = [];

  function record(usage, durationMs, stepIndex) {
    const inputTokens =
      typeof usage?.inputTokens?.total === "number"
        ? usage.inputTokens.total
        : typeof usage?.inputTokens === "number"
          ? usage.inputTokens
          : null;
    const outputTokens =
      typeof usage?.outputTokens?.total === "number"
        ? usage.outputTokens.total
        : typeof usage?.outputTokens === "number"
          ? usage.outputTokens
          : null;
    const totalTokens =
      inputTokens !== null && outputTokens !== null
        ? inputTokens + outputTokens
        : typeof usage?.totalTokens === "number"
          ? usage.totalTokens
          : null;

    calls.push({
      stepIndex,
      durationMs,
      inputTokens,
      outputTokens,
      totalTokens,
      available: inputTokens !== null || outputTokens !== null || totalTokens !== null,
    });
  }

  function reset() {
    calls.length = 0;
  }

  function summary() {
    const availableCalls = calls.filter((call) => call.available);
    if (availableCalls.length === 0) {
      return {
        available: false,
        steps: calls.length,
        stepsWithUsage: 0,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
      };
    }
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let hasInput = false;
    let hasOutput = false;
    let hasTotal = false;

    for (const call of availableCalls) {
      if (typeof call.inputTokens === "number") {
        inputTokens += call.inputTokens;
        hasInput = true;
      }
      if (typeof call.outputTokens === "number") {
        outputTokens += call.outputTokens;
        hasOutput = true;
      }
      if (typeof call.totalTokens === "number") {
        totalTokens += call.totalTokens;
        hasTotal = true;
      }
    }

    return {
      available: true,
      steps: calls.length,
      stepsWithUsage: availableCalls.length,
      inputTokens: hasInput ? inputTokens : null,
      outputTokens: hasOutput ? outputTokens : null,
      totalTokens: hasTotal ? totalTokens : null,
    };
  }

  const wrappedModel = new Proxy(model, {
    get(target, prop, receiver) {
      if (prop === "doStream") {
        return async (options) => {
          const stepIndex = calls.length;
          const startedAt = performance.now();
          const result = await target.doStream(options);
          const source = result.stream;
          let recorded = false;

          const reader = source.getReader();
          const tee = new ReadableStream({
            async pull(controller) {
              try {
                const { done, value } = await reader.read();
                if (done) {
                  if (!recorded) {
                    recorded = true;
                    record(null, Math.round(performance.now() - startedAt), stepIndex);
                  }
                  controller.close();
                  return;
                }
                if (value?.type === "finish") {
                  recorded = true;
                  record(value.usage, Math.round(performance.now() - startedAt), stepIndex);
                }
                controller.enqueue(value);
              } catch (error) {
                if (!recorded) {
                  recorded = true;
                  record(null, Math.round(performance.now() - startedAt), stepIndex);
                }
                controller.error(error);
              }
            },
            cancel(reason) {
              return reader.cancel(reason);
            },
          });

          return { ...result, stream: tee };
        };
      }
      if (prop === "doGenerate") {
        return async (options) => {
          const stepIndex = calls.length;
          const startedAt = performance.now();
          const result = await target.doGenerate(options);
          record(result?.usage, Math.round(performance.now() - startedAt), stepIndex);
          return result;
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  return { model: wrappedModel, reset, summary, getCalls: () => [...calls] };
}
