# 0003. Mail agents use Flisk Inference

- Date: 2026-12-31
- Status: Accepted (the owner, 2026-12-31: "Everything should be through inference."). Replaces point 5 of [0001](0001-agents-with-a-mailbox.md) and its rejection of flisk-inference.

## In short

```
before:  mail -> bot -> openrouter.ai        (own key)
after:   mail -> bot -> inference.flisk.si   (INFERENCE_KEY, the bound Worker)
```

## Decision

The agents call Flisk Inference with `flisk-wolf-chat` and the bot's `INFERENCE_KEY`, through the `INFERENCE` service binding. The key stays a key, as in [connectors ADR 0135](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0135-inference-keeps-its-key.md). The bot no longer reads `AGENT_OPENROUTER_KEY`.

## Consequences

- The answers now come out of the shared free allowance of Inference, which chat's visitors use too. 0001 saw it run out before noon on 2026-12-25. The cap stays at 5 answers a day.
- `AGENT_ANSWERS_PER_DAY = "0"` gives the 5 back.
- Without `INFERENCE_KEY` every mail to an agent is refused, as before without its key.
