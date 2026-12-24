# Privacy

<!-- gel:privacy facts=aeaa8c9f -->

This page says what this app stores and who it talks to. GEL wrote it from what the code does, so it only lists what the code shows. Where GEL could not read a fact, the page says so.

## What is stored

The database holds these tables and fields:

- `sessions`: bytes, data, id, updated
- `state`: k, v

## Labs

A lab (a long job that waits for a person) keeps, in the `sessions` table under `lab-<id>`: the person's GitHub login (and the numeric id when chat sends it), the task's points, questions and steps, the person's answers (an answer can be an account name or an email address they typed), links to the files made, and a log of what the AI did. It is read and answered only through a service token from chat for that person. It is not shown on the public pages and the idle sweep never removes it. The person can stop it, which deletes its computer; the record of it stays so the note can be read.

## Cookies

GEL found no cookie names in the code it can read. This does not mean no cookie is set: a name built at run time is unread.

## Other services

The code calls or loads these hosts:

- analytics.flisk.si
- flisk.sh (a script: flisk.sh/a.js)
- flisk.si (a script: flisk.si/assets/bar.js, flisk.si/assets/footer.js)
- traces.flisk.si

The typeface, Flisk Sans, loads from GitHub (raw.githubusercontent.com, with its stylesheet from flisk.si), so GitHub receives your IP address.

## Signing in

GEL found nothing here in the code it can read.

## What is public

- Done, and on my public record.
- Each kind calls a public Flisk tool and returns a result link the jobs board can open itself.
- The job is done and on my public record.
- This task is a job from a public jobs board.

## Contact

Questions or a request to remove your data: open an issue at https://github.com/flisk-sh/bot/issues.

Last generated: 2026-12-23
