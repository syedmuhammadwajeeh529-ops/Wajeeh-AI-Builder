# Generation estimates

The Plan review and Auto generation progress show a heuristic estimate for planned file generation, not a provider invoice. The estimate assumes three files per batch, 1,200 input tokens per batch plus one token per four architecture characters, and 800 output tokens per file. Planning and all file batches share one usage session. The estimate is not a fixed charge: actual token counts are metered for every provider completion, including retries, and converted using the configured model's published standard rate card. This is a token-based estimate of provider cost, not a read of the provider's invoice.

## Message-credit conversion

The initial conversion is **1 message credit = USD $0.01 of modeled provider API cost**. Standard public paid-tier rates are used for internal metering even if the platform operator happens to have free-tier API quota; this keeps credit consumption consistent across accounts and prevents free-tier eligibility from changing user balances. The conversion is configurable with the server-only `MESSAGE_CREDIT_USD_VALUE` environment variable. Actual usage is rounded to the nearest tenth of a credit. For example, a provider cost of $0.0045 becomes 0.5 credits.

The Free plan remains 125 monthly message credits and 25 daily message credits. Both balances are measured in fractional credits. Integration credits are separate and are not affected by this conversion.

A task may start whenever both monthly and daily balances are above zero. Once started, the task and its internal file batches are allowed to finish. The complete actual cost is then recorded, even if it takes either balance below zero. New tasks are blocked while either balance is zero or negative, until its normal scheduled reset. There is no per-message credit cap.


## Pause, checkpoint, and resume

Generation writes completed file batches to the project as checkpoints. The user can pause while files are being generated; the server requests cancellation of active provider work, persists any completed batch, stops before the next batch, leaves the usage session intact, and marks the project as paused. Resuming creates a fresh job identifier and requests only planned files that are not already saved with nonempty content. The same usage session is reused, and the checkpoint remains available for up to seven days. The final save phase is not interruptible so project metadata, version history, and usage finalization are not left half-written.

## Provider token prices

For Gemini 3.8 Flash, the built-in standard-rate schedule is $0.75 input / $3.75 output per million tokens through December 31, 2026, then $1.50 input / $7.50 output per million tokens starting January 1, 2027. The schedule is stored in the server billing code. When the provider reports cached input tokens, those tokens use the separate cached-input rate. If the provider does not report a cached count, all input tokens use the standard input rate.

Other providers, or custom model pricing, use the server-only `AI_TOKEN_PRICING_JSON` environment variable. It accepts USD per million token rates keyed by provider and model. The optional `cachedInput` rate is used when the provider reports cached input tokens; if omitted, cached tokens use the normal input rate:

```json
{"openai":{"gpt-4.1-mini":{"input":1,"cachedInput":0.1,"output":2}}}
```

Configured rates override the built-in schedule for that provider/model. A request is rejected before contacting the provider if no valid pricing is configured, so a successful model call is never silently treated as free. Never put API keys in pricing configuration.

The provider must return input and output token counts. Those counts are priced at the configured standard rate card; they are not claimed to be an exact provider invoice amount. If token usage metadata is missing or invalid, the response is not delivered and the server reports a usage error rather than inventing a flat charge. Provider prices can change, so review the built-in schedule and configured overrides whenever provider rate cards change.
