# Contributing

Public issues are open to bug reports and feature requests. For vulnerabilities, follow the [security policy](SECURITY.md).

By submitting a contribution, you agree to license it under the [MIT License](LICENSE). Include the source and license for any third-party assets.

1. Open an issue first if the change is more than a fix.
2. Fork the repository and branch from `develop`. Use a short name such as `fix/resume-upload` or `docs/pairing`.
3. Run the checks in [docs/TESTING.md](docs/TESTING.md) for the parts you touched.
4. Open a pull request into `develop`, with a picture if anything looks different.

## How a change moves

Every change takes the same road, whoever makes it.

1. **An issue or a [work order](docs/WORK_ORDERS.md)** says what is wrong and how to tell that it is done.
2. **A short branch from `develop`**: `feat/`, `fix/` or `docs/`, one subject each.
3. **One commit for each step** that stands by itself. The message says what is different for whoever uses it.
4. **The checks** in [Testing](docs/TESTING.md) for the parts you touched. Look at the pictures if anything looks different.
5. **The words that go with it**, on the same branch:

   | Changed | Write it in |
   |---|---|
   | What a user sees or can do | [Changelog](CHANGELOG.md), under the version that is not out yet |
   | Something learned the hard way | [Dev log](docs/DEVLOG.md), under its subject |
   | A message between the parts | [Protocol](protocol/PROTOCOL.md) |
   | What is kept, or who may do what | [Security](docs/SECURITY.md) |
   | A box that is now true | [Roadmap](ROADMAP.md) and [work orders](docs/WORK_ORDERS.md) |

6. **A merge commit into `develop`**: `git merge --no-ff fix/late-handshake -m "Merge fix/late-handshake into develop"`. Then push, and wait until GitHub is green.
7. **`develop` into `main`** happens by itself once every check is green, never straight from a branch. [Releasing](docs/RELEASING.md) has the rest.

A check that needs a real device is not done until somebody did it. Until then the work order says "pending", and names who or what it waits for.

## Rules

**Commits** follow [Conventional Commits](https://www.conventionalcommits.org): `fix(android): keep the hold when a list updates`.

**Branches.** `main` always works. It follows `develop` as soon as that is green, and releases are tagged there. `develop` is where finished branches come together, always with a merge commit.

**Words on screen** are short, plain and in sentence case. When something is missing, say why, and what to do.

**Data.** Never log or store commands, titles, conversations, notifications, messages or tokens. Made-up data belongs in the demo, which is always labelled.
Screenshots come from the demo.

**Protocol.** Add fields, don't change them, and describe them in [PROTOCOL.md](protocol/PROTOCOL.md) in the same pull request. Old clients ignore what they don't know.
