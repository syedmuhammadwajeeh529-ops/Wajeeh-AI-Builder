# Generation estimates

The plan review shows a heuristic estimate for the planned file generation, not a provider invoice. The estimate assumes three files per batch, 1,200 input tokens per batch plus one token per four architecture characters, and 800 output tokens per file. Planning and file generation share one message credit. Actual usage, retries and provider charges may differ.

Pricing is optional. Set the server-only environment variable `AI_TOKEN_PRICING_JSON` to a JSON object keyed by provider and model, with numeric `input` and `output` rates in USD per million tokens. Example (illustrative rates, not actual provider prices):

```json
{"openai":{"gpt-4.1-mini":{"input":1,"output":2}}}
```

When pricing is absent or invalid, the cost is unavailable. Automatic routing uses the first configured provider for the estimate; failover may change actual costs. This is not a charge to the user or a billing guarantee. Never put API keys in pricing configuration.
