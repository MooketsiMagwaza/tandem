# Contributing

Public issues are open to bug reports and feature requests. For vulnerabilities, follow the [security policy](SECURITY.md).

By submitting a contribution, you agree to license it under the [MIT License](LICENSE). Include the source and license for any third-party assets.

1. Open an issue first if the change is more than a fix.
2. Fork the repository and branch from `develop`. Use a short name such as `fix/resume-upload` or `docs/pairing`.
3. Run the checks in [docs/TESTING.md](docs/TESTING.md) for the parts you touched.
4. Open a pull request into `develop`, with a picture if anything looks different.

**Commits** follow [Conventional Commits](https://www.conventionalcommits.org): `fix(android): keep the hold when a list updates`.

**Branches.** `main` always works. It moves only for a release or a candidate, which is tagged there. `develop` is where finished branches come together, always with a merge commit.

**Words on screen** are short, plain and in sentence case. When something is missing, say why, and what to do.

**Data.** Never log or store commands, titles, conversations, notifications, messages or tokens. Made-up data belongs in the demo, which is always labelled.
Screenshots come from the demo.

**Protocol.** Add fields, don't change them, and describe them in [PROTOCOL.md](protocol/PROTOCOL.md) in the same pull request. Old clients ignore what they don't know.
