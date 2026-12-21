# Deferred ledger items store a list of actions the ledger does not interpret

## Status

Accepted

## Context

`ledger defer` puts an item off until a day, and `ledger expire` deals with it then without an agent. It took one
action from a set each consumer wrote by hand, with no arguments, and kept the choice outside the ledger, as one Gmail
label per action. A wish like "label it and archive it after 7 days" needed a new action and a new label for every
combination.

The judgement of which mail gets which treatment is the agent's, made once, when it reads the mail.

## Options Considered

- **Option A — the ledger stores a list of `{ name, argument }`, and the handler of the item's source runs it.** The
  list is data: the ledger checks that the handler has each action and that its argument is there, nothing more.
  Trade-off: no conditions; anything that depends on the day's state is fixed in the handler's code.
- **Option B — rules with conditions, or an expression language.** Trade-off: a second place where mail is judged, with
  its own syntax to learn, validate and keep compatible, for decisions the agent has already made.
- **Option C — one label per action at the source, as before.** Nothing to store. Trade-off: the labels grow with every
  combination, an argument has nowhere to go, and a source without labels cannot take part.

## Decision

Option A. The only conditions are the protections every handler decides on the day (for Gmail: a star, a newer message,
the planned label taken off), and they only ever return the item to the agent.

The Gmail handler still puts one label on a thread with a plan. It says that a plan exists, not what it is: the list in
the ledger is the record, the label is how the person sees and cancels it. It can be renamed or turned off.

## Consequences

- A new action is one entry in a handler, and combinations need nothing. The history keeps what was planned.
- A stored list can outlive the handler that knew it, so it is checked again on the day, and what no longer passes goes
  back to the agent.
- A list may be run again after a failure, so every handler's actions must be safe to repeat.
- The plan is on the machine with the ledger: at the source the person sees only that there is one.
