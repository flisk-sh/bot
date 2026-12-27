# 0002. One time-out of a job that runs every minute is not an error

- Date: 2026-12-27

## Status

Accepted.

## Context

The bot looks at Bluesky every minute. Bluesky gets 8 seconds to answer. In 13 days it was too slow 9 times, in about 19,000 looks. Each time [Flisk Traces](https://traces.flisk.si) got an error and Gel put it on its list of bugs. Nothing was broken: the next look, a minute later, goes on where the last one stopped.

There was one real gap. When Bluesky was slow while a reply was being posted, the reply could be there already, and the next look would post it again.

## Decision

1. **A time-out is reported once, when it is the third in a row.** Then Bluesky was away for some minutes, and that is worth knowing. The count is kept in D1, and only a time-out writes to it.
   The same goes for an answer 429 or 5xx, since 2026-12-27: Bluesky is busy or down for a moment, and one such answer reached the list of bugs an hour after this went live. They count together with the time-outs.
2. **Every other error is reported at once,** as before, a refusal such as 401 too.
3. **A reply that may have been posted is not posted again.** The mention counts as answered, and Traces gets a line about it.

## Considered options

- **Wait longer than 8 seconds.** Rejected: the minute is shared with X and the work loop.
- **Try again in the same minute.** Rejected: the next minute does that already.
- **Leave out time-outs altogether.** Rejected: nobody would see that Bluesky stopped answering for good.

## Consequences

- An outage of Bluesky is seen after three minutes.
- Once in a long while a mention gets no reply, because the post timed out and had not arrived.

## What keeps it so

`tests/bluesky.test.ts`: a time-out alone, three in a row, busy answers, and a reply that is not posted twice.
