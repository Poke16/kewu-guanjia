# Repository Guidance

## Project Overview
课务管家 (Kewu Guanjia) is an open-source WeChat Mini Program for individual teachers. It manages students, class scheduling, leave and make-up lessons, lesson-hour accounting, and income statistics. The current public release is a local-first build; multi-user cloud support is under development and is not yet available.

## Development Standards
- UI controls MUST be built with TDesign Mini Program components whenever an official component exists. Hand-written replacements for existing TDesign components are not permitted.
- Subject matter must remain generic. Do not hard-code any specific school subject, school, or individual into shared code, presets, or documentation.
- Cloud configuration fields (environment ID, template IDs) MUST be left blank in committed code. Cloud-related changes belong exclusively to the cloud-isolation milestone.

## Privacy and Data
- This is a public repository. Real personal data of any individual — including names of teachers or students, contact details, identifiers, or account information — MUST NOT be committed in code, tests, fixtures, documentation, or commit messages.
- Test fixtures must use clearly fictional data only.

## Testing and Submission
- The contributor MUST run `npm test` before every commit and MUST confirm that the entire suite passes. Code that fails any test MUST NOT be committed.
- Commit messages MUST state precisely what was changed.
- The `_intake/` directory MUST NOT be staged or committed.
